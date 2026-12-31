use anyhow::{Result, ensure};
use rusqlite::{Connection, params};
use serde::{
    Deserializer,
    de::{DeserializeSeed, Error, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Value, json};
use std::{fmt, fs::File, io::BufReader};

pub fn load(db: &Connection, file: File) -> Result<Value> {
    let mut stream = serde_json::Deserializer::from_reader(BufReader::new(file));
    let info = stream.deserialize_map(Map(db))?;
    stream.end()?;
    Ok(info)
}

struct Map<'a>(&'a Connection);
struct Rows<'a>(&'a Connection, bool);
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
                "nodes" | "edges" => map.next_value_seed(Rows(self.0, key == "nodes"))?,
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
impl<'de> DeserializeSeed<'de> for Rows<'_> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<(), D::Error> {
        de.deserialize_seq(self)
    }
}
impl<'de> Visitor<'de> for Rows<'_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("an array of map entries")
    }
    fn visit_seq<S: SeqAccess<'de>>(self, mut rows: S) -> Result<(), S::Error> {
        while let Some(row) = rows.next_element::<Value>()? {
            if self.1 { node(self.0, row) } else { edge(self.0, row) }.map_err(S::Error::custom)?;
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
pub(super) fn node(db: &Connection, row: Value) -> Result<()> {
    let id = required(&row, "id")?;
    let label = required(&row, "label")?;
    let kind = required(&row, "type")?;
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
    let parent = row["parent"].as_str();
    let planned = row.get("status").is_some();
    let serialized = data.to_string();
    ensure!(serialized.len() <= 32768, "Node metadata exceeds 32 KiB");
    db.prepare_cached("INSERT INTO nodes VALUES(?,?,?,?,?,?,?,?)")?.execute(params![
        id,
        label,
        kind,
        parent,
        planned,
        entry,
        label.to_lowercase(),
        serialized
    ])?;
    Ok(())
}
pub(super) fn edge(db: &Connection, row: Value) -> Result<()> {
    let from = required(&row, "from")?;
    let to = required(&row, "to")?;
    let kind = required(&row, "type")?;
    let proof = match row["evidence"].as_str() {
        Some("exact") => "exact",
        Some("inferred") => "inferred",
        _ => "",
    };
    let label = row["label"].as_str().unwrap_or("");
    ensure!(label.len() <= 2048, "Relationship label too large");
    db.prepare_cached("INSERT INTO edges VALUES(?,?,?,?,?)")?.execute([from, to, kind, proof, label])?;
    Ok(())
}
