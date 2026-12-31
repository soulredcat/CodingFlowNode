use crate::parallel::cores;
use anyhow::{Context, Error, Result, anyhow, ensure};
use rusqlite::{Connection, params};
use serde::{
    Deserializer,
    de::{DeserializeSeed, Error as _, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Value, json, value::RawValue};
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::sync::{Arc, Mutex};
use std::{fmt, fs::File, io::BufReader, mem::take, thread};

// Entries that are converted together. Larger batches cost more memory but no longer save any time.
const BATCH: usize = 1024;

enum Rows {
    Nodes(Vec<Node>),
    Edges(Vec<Edge>),
}
// Entries of one list in the order of the file, starting at the given position.
struct Batch {
    nodes: bool,
    first: usize,
    entries: Vec<Box<RawValue>>,
    reply: SyncSender<Result<Rows>>,
}
// One thread splits the file into entries, the others check and convert them, and this one writes them in the
// order of the file. The channels are short, so a slow disk never fills the memory.
pub fn load(db: &Connection, file: File) -> Result<Value> {
    let threads = cores();
    let (work, queue) = sync_channel::<Batch>(threads);
    let (order, replies) = sync_channel::<Receiver<Result<Rows>>>(threads * 4);
    let queue = Arc::new(Mutex::new(queue));
    thread::scope(|scope| {
        let split = scope.spawn(move || -> Result<Value> {
            let mut stream = serde_json::Deserializer::from_reader(BufReader::with_capacity(1 << 20, file));
            let info = stream.deserialize_map(Map(&Output { work, order }));
            info.and_then(|info| stream.end().map(|()| info)).map_err(|error| {
                let broken = error.is_syntax() || error.is_eof();
                let error = Error::from(error);
                if broken { error.context("The file is not valid JSON") } else { error }
            })
        });
        for _ in 0..threads {
            let queue = queue.clone();
            scope.spawn(move || {
                loop {
                    let Ok(batch) = queue.lock().unwrap().recv() else { break };
                    let _ = batch.reply.send(convert(batch.nodes, batch.first, &batch.entries));
                }
            });
        }
        // Without this copy, the splitter notices when every other thread has stopped.
        drop(queue);
        let written = write(db, &replies);
        drop(replies);
        let info = split.join().map_err(|_| anyhow!("Map reader stopped"))?;
        // A failed write also stops the splitter, so its own error says more.
        written?;
        info
    })
}

fn convert(nodes: bool, first: usize, entries: &[Box<RawValue>]) -> Result<Rows> {
    fn all<T>(
        list: &str,
        first: usize,
        entries: &[Box<RawValue>],
        read: fn(&Value) -> Result<T>,
    ) -> Result<Vec<T>> {
        let rows = entries.iter().enumerate().map(|(i, entry)| {
            let row = serde_json::from_str(entry.get()).map_err(Error::from).and_then(|row| read(&row));
            row.with_context(|| format!("Entry {} of {list}", first + i + 1))
        });
        rows.collect()
    }
    Ok(if nodes {
        Rows::Nodes(all("nodes", first, entries, read_node)?)
    } else {
        Rows::Edges(all("edges", first, entries, read_edge)?)
    })
}

fn write(db: &Connection, replies: &Receiver<Receiver<Result<Rows>>>) -> Result<()> {
    for reply in replies {
        match reply.recv().context("Map reader stopped")?? {
            Rows::Nodes(rows) => rows.iter().try_for_each(|row| write_node(db, row))?,
            Rows::Edges(rows) => rows.iter().try_for_each(|row| write_edge(db, row))?,
        }
    }
    Ok(())
}

struct Output {
    work: SyncSender<Batch>,
    order: SyncSender<Receiver<Result<Rows>>>,
}
impl Output {
    // Fails once the writer has stopped.
    fn send(&self, nodes: bool, first: usize, entries: Vec<Box<RawValue>>) -> Result<()> {
        let (reply, result) = sync_channel(1);
        self.order.send(result).map_err(|_| anyhow!("Map writer stopped"))?;
        self.work.send(Batch { nodes, first, entries, reply }).map_err(|_| anyhow!("Map reader stopped"))
    }
}

struct Map<'a>(&'a Output);
struct List<'a>(&'a Output, bool);
impl<'de> Visitor<'de> for Map<'_> {
    type Value = Value;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a version 1 code map")
    }
    fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Value, M::Error> {
        let mut meta = json!({"coverage":{}});
        let mut seen = std::collections::HashSet::new();
        while let Some(key) = map.next_key::<String>()? {
            if !seen.insert(key.clone()) {
                return Err(M::Error::custom("Duplicate top-level key"));
            }
            match key.as_str() {
                "nodes" | "edges" => map.next_value_seed(List(self.0, key == "nodes"))?,
                "version" | "project" | "producer" | "commit" | "coverage" | "generated_at" => {
                    meta[&key] = map.next_value()?
                }
                _ => {
                    map.next_value::<IgnoredAny>()?;
                }
            }
        }
        if !seen.contains("nodes")
            || !seen.contains("edges")
            || meta["version"] != 1
            || !meta["project"].as_str().is_some_and(|s| !s.trim().is_empty())
            || !meta["coverage"].is_object()
        {
            return Err(M::Error::custom("Expected version 1, project, nodes, edges and optional coverage"));
        }
        for status in meta["coverage"].as_object_mut().unwrap().values_mut() {
            if *status != "full" {
                *status = json!("partial");
            }
        }
        Ok(meta)
    }
}
impl<'de> DeserializeSeed<'de> for List<'_> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<(), D::Error> {
        de.deserialize_seq(self)
    }
}
impl<'de> Visitor<'de> for List<'_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("an array of map entries")
    }
    fn visit_seq<S: SeqAccess<'de>>(self, mut rows: S) -> Result<(), S::Error> {
        let (mut first, mut entries) = (0, Vec::with_capacity(BATCH));
        while let Some(entry) = rows.next_element()? {
            entries.push(entry);
            if entries.len() == BATCH {
                self.0.send(self.1, first, take(&mut entries)).map_err(S::Error::custom)?;
                first += BATCH;
            }
        }
        if !entries.is_empty() {
            self.0.send(self.1, first, entries).map_err(S::Error::custom)?;
        }
        Ok(())
    }
}
fn required<'a>(row: &'a Value, key: &str) -> Result<&'a str> {
    let text = row[key].as_str().unwrap_or_default();
    ensure!(!text.trim().is_empty() && text.len() <= 2048 && !text.contains('\0'), "Invalid {key}");
    Ok(text)
}
// A group is a path such as engine/cache. Every part needs a name.
fn group(path: &str) -> bool {
    path.len() <= 2048 && !path.contains('\0') && path.split('/').all(|part| !part.trim().is_empty())
}
struct Node {
    id: String,
    label: String,
    kind: String,
    parent: Option<String>,
    planned: bool,
    entry: bool,
    data: String,
}
fn read_node(row: &Value) -> Result<Node> {
    let id = required(row, "id")?;
    let label = required(row, "label")?;
    let kind = required(row, "type")?;
    let mut data = json!({});
    for key in ["file", "summary", "signature", "tags", "line", "end_line", "status", "parent", "group"] {
        if let Some(val) = row.get(key) {
            let valid = match key {
                "tags" => val.as_array().is_some_and(|xs| xs.iter().all(Value::is_string)),
                "line" | "end_line" => val.as_u64().is_some_and(|n| n > 0),
                "group" => val.as_str().is_some_and(group),
                _ => val.is_string(),
            };
            ensure!(valid, "Invalid {key}");
            data[key] = val.clone();
        }
    }
    let tags = row["tags"].as_array();
    let entry = tags.is_some_and(|xs| xs.iter().any(|x| x == "entry"));
    let serialized = data.to_string();
    ensure!(serialized.len() <= 32768, "Node metadata exceeds 32 KiB");
    Ok(Node {
        id: id.into(),
        label: label.into(),
        kind: kind.into(),
        parent: row["parent"].as_str().map(String::from),
        planned: row.get("status").is_some(),
        entry,
        data: serialized,
    })
}
fn write_node(db: &Connection, row: &Node) -> Result<()> {
    let Node { id, label, kind, parent, planned, entry, data } = row;
    let search = label.to_lowercase();
    db.prepare_cached("INSERT INTO nodes VALUES(?,?,?,?,?,?,?,?)")?
        .execute(params![id, label, kind, parent, planned, entry, search, data])
        .map_err(|error| match error.sqlite_error_code() {
            Some(rusqlite::ErrorCode::ConstraintViolation) => anyhow!("Duplicate symbol ID {id}"),
            _ => error.into(),
        })?;
    Ok(())
}
pub(super) fn node(db: &Connection, row: Value) -> Result<()> {
    write_node(db, &read_node(&row)?)
}

struct Edge {
    from: String,
    to: String,
    kind: String,
    proof: &'static str,
    label: String,
}
fn read_edge(row: &Value) -> Result<Edge> {
    let from = required(row, "from")?;
    let to = required(row, "to")?;
    let kind = required(row, "type")?;
    let proof = match row["evidence"].as_str() {
        Some("exact") => "exact",
        Some("inferred") => "inferred",
        _ => "",
    };
    let label = row["label"].as_str().unwrap_or("");
    ensure!(label.len() <= 2048, "Relationship label too large");
    Ok(Edge { from: from.into(), to: to.into(), kind: kind.into(), proof, label: label.into() })
}
fn write_edge(db: &Connection, row: &Edge) -> Result<()> {
    let Edge { from, to, kind, proof, label } = row;
    db.prepare_cached("INSERT INTO edges VALUES(?,?,?,?,?)")?.execute([
        from.as_str(),
        to,
        kind,
        proof,
        label,
    ])?;
    Ok(())
}
pub(super) fn edge(db: &Connection, row: Value) -> Result<()> {
    write_edge(db, &read_edge(&row)?)
}
