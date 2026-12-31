use super::full::full;
use super::overview::{members, overview};
use anyhow::{Result, bail, ensure};
use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::collections::VecDeque;

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Query {
    op: String,
    pub id: String,
    text: String,
    pub planned: bool,
    pub exact: bool,
    pub direction: String,
    pub kinds: Vec<String>,
    depth: u8,
    target: String,
    after: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    pub nodes: Vec<Value>,
    pub edges: Vec<Value>,
    pub more: String,
    pub partial: bool,
    pub distances: HashMap<String, usize>,
    pub path: Vec<String>,
    pub areas: Vec<Value>,
    pub overview: bool,
    pub idle: usize,
    // A full map lists the symbols that hold others first. Its links and hidden symbols refer to that list.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub links: Vec<[usize; 5]>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub kinds: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub holders: Option<usize>,
    #[serde(skip_serializing_if = "HashMap::is_empty")]
    pub hidden: HashMap<String, usize>,
}

fn node(row: &Row) -> rusqlite::Result<Value> {
    let text: String = row.get("data")?;
    let mut item: Value = serde_json::from_str(&text).map_err(|_| rusqlite::Error::InvalidQuery)?;
    if !item.is_object()
        || text.len() > 32768
        || ["file", "summary", "signature"].iter().any(|key| item.get(*key).is_some_and(|v| !v.is_string()))
        || item.get("line").is_some_and(|v| !v.is_u64())
    {
        return Err(rusqlite::Error::InvalidQuery);
    }
    item["id"] = json!(row.get::<_, String>("id")?);
    item["label"] = json!(row.get::<_, String>("label")?);
    item["type"] = json!(row.get::<_, String>("kind")?);
    item["parent"] = json!(row.get::<_, Option<String>>("parent")?);
    item["planned"] = json!(row.get::<_, bool>("planned")?);
    item["children"] = json!(row.get::<_, bool>("has_child")?);
    Ok(item)
}

const FIELDS: &str = "n.*, EXISTS(SELECT 1 FROM nodes c WHERE c.parent=n.id AND c.planned<=?1) AS has_child";

pub fn get(db: &Connection, id: &str, planned: bool) -> Result<Value> {
    Ok(db
        .prepare_cached(&format!("SELECT {FIELDS} FROM nodes n WHERE n.id=?2 AND n.planned<=?1"))?
        .query_row(params![planned, id], node)?)
}

// Keep what a card needs. Summaries and signatures load with the details.
pub fn linked(mut item: Value) -> Value {
    item.as_object_mut().unwrap().retain(|k, _| {
        matches!(
            k.as_str(),
            "id" | "label" | "parent" | "file" | "line" | "type" | "group" | "planned" | "children"
        )
    });
    item
}

// Folders, files and classes stand for what they hold. A function with inner functions is still a function.
fn container(item: &Value) -> bool {
    item["children"] == true && !matches!(item["type"].as_str(), Some("function" | "method"))
}

fn listing(db: &Connection, q: &Query) -> Result<Answer> {
    let mut answer = Answer::default();
    let mut cursor = if q.after.is_empty() {
        (0, String::new(), String::new())
    } else {
        serde_json::from_str::<(i32, String, String)>(&q.after)?
    };
    let term = q.text.trim().to_lowercase();
    let end = format!("{term}\u{10ffff}");
    loop {
        let (filter, order) = match q.op.as_str() {
            "children" => ("n.parent IS nullif(?2,'')", "n.label"),
            "entry"=>("n.entry=1","n.label"),
            "search" if term.is_empty()=>("1","n.search"),
            "search" if cursor.0==0=>("n.search>=?2 AND n.search<?5","n.search"),
            "search"=>("(n.search<?2 OR n.search>=?5) AND (instr(n.search,?2) OR instr(lower(n.id),?2)
                OR instr(lower(json_extract(n.data,'$.file')),?2) OR instr(lower(json_extract(n.data,'$.tags')),?2))","n.search"),
            _=>bail!("Unknown operation"),
        };
        let sql = format!(
            "SELECT {FIELDS}, {order} AS sort_key FROM nodes n
            WHERE {filter} AND ({order},n.id)>(?3,?4) AND n.planned<=?1 AND ?5 IS NOT NULL
            ORDER BY {order},n.id LIMIT 51"
        );
        let mut stmt = db.prepare_cached(&sql)?;
        let arg = if q.op == "children" { &q.id } else { &term };
        let mut rows = stmt.query(params![q.planned, arg, cursor.1, cursor.2, end])?;
        let mut size = 0;
        while let Some(row) = rows.next()? {
            if answer.nodes.len() >= 50 || size >= 320000 {
                answer.more = serde_json::to_string(&cursor)?;
                return Ok(answer);
            }
            let mut item = node(row)?;
            item.as_object_mut().unwrap().remove("summary");
            item.as_object_mut().unwrap().remove("signature");
            size += item.to_string().len();
            cursor.1 = row.get("sort_key")?;
            cursor.2 = row.get("id")?;
            answer.nodes.push(item);
        }
        if q.op != "search" || term.is_empty() || cursor.0 != 0 {
            break;
        }
        if !answer.nodes.is_empty() {
            answer.more = serde_json::to_string(&(1, "", ""))?;
            break;
        }
        cursor = (1, String::new(), String::new());
    }
    Ok(answer)
}

fn adjacent(db: &Connection, q: &Query, id: &str, inbound: bool, after: &str) -> Result<Answer> {
    let (here, there) = if inbound { ("dst", "src") } else { ("src", "dst") };
    let sql = format!(
        "SELECT {FIELDS},e.kind AS relation,e.proof,e.label AS note,e.rowid AS number
        FROM edges e INDEXED BY {} CROSS JOIN nodes n ON n.id=e.{there}
        WHERE e.{here}=?2 AND n.planned<=?1 AND (e.kind,e.{there},e.proof,e.rowid)>(?3,?4,?5,?6)
        AND (?7='[]' OR e.kind IN (SELECT value FROM json_each(?7))) AND (NOT ?8 OR e.proof='exact')
        ORDER BY e.kind,e.{there},e.proof,e.rowid LIMIT 51",
        if inbound { "incoming" } else { "outgoing" }
    );
    let mut stmt = db.prepare_cached(&sql)?;
    let mut key = if after.is_empty() {
        (String::new(), String::new(), String::new(), 0_i64)
    } else {
        serde_json::from_str(after)?
    };
    let mut rows = stmt.query(params![
        q.planned,
        id,
        key.0,
        key.1,
        key.2,
        key.3,
        serde_json::to_string(&q.kinds)?,
        q.exact
    ])?;
    let mut result = Answer::default();
    let mut size = 0;
    while let Some(row) = rows.next()? {
        if result.edges.len() == 50 || size > 320000 {
            result.more = serde_json::to_string(&key)?;
            break;
        }
        let item = linked(node(row)?);
        let other: String = row.get("id")?;
        key = (row.get("relation")?, other.clone(), row.get("proof")?, row.get("number")?);
        let (from, to) = if inbound { (other.as_str(), id) } else { (id, other.as_str()) };
        let edge = json!({"id":key.3.to_string(),"from":from,"to":to,"type":key.0,"evidence":key.2,"label":row.get::<_,String>("note")?});
        size += item.to_string().len() + edge.to_string().len();
        result.nodes.push(item);
        result.edges.push(edge);
    }
    Ok(result)
}

// Collect every enclosing symbol, nearest levels first, within the space left in one response.
pub fn enclosing(db: &Connection, nodes: &[Value], planned: bool) -> Result<Vec<Value>> {
    let mut seen = std::collections::HashSet::new();
    let mut queue: VecDeque<String> =
        nodes.iter().filter_map(|n| n["parent"].as_str()).map(String::from).collect();
    let mut areas = vec![];
    let mut bytes = 0;
    while let Some(id) = queue.pop_front() {
        if !seen.insert(id.clone()) {
            continue;
        }
        let item = get(db, &id, planned)?;
        let area = json!({"id":item["id"],"parent":item["parent"],"label":item["label"],
            "type":item["type"],"group":item["group"]});
        bytes += area.to_string().len();
        if bytes > 120000 {
            break;
        }
        queue.extend(item["parent"].as_str().map(String::from));
        areas.push(area);
    }
    Ok(areas)
}

fn walk(db: &Connection, q: &Query) -> Result<Answer> {
    let mut a = Answer::default();
    a.nodes.push(get(db, &q.id, q.planned)?);
    // A container acts as one symbol that owns every link of its contents.
    let mut holders: HashMap<String, String> = HashMap::new();
    let mut content = vec![];
    for end in [&q.id, &q.target] {
        if end.is_empty() || !container(&get(db, end, q.planned)?) {
            continue;
        }
        let (found, more) = members(db, end, q.planned)?;
        a.partial |= more;
        for (id, _) in found {
            if id != q.id && !holders.contains_key(&id) {
                holders.insert(id.clone(), end.clone());
                if *end == q.id {
                    content.push(id);
                }
            }
        }
    }
    let holder = |id: &str| holders.get(id).map_or(id, String::as_str).to_owned();
    let mut queue = VecDeque::from([q.id.clone()]);
    a.distances.insert(q.id.clone(), 0);
    let mut prev = HashMap::new();
    let mut seen = std::collections::HashSet::new();
    let mut bytes = 0;
    'walk: while let Some(id) = queue.pop_front() {
        if id == q.target {
            break;
        }
        let depth = a.distances[&id];
        if depth >= usize::from(q.depth.clamp(1, 3)) {
            continue;
        }
        let sources = if id == q.id { content.as_slice() } else { &[] };
        for source in std::iter::once(&id).chain(sources) {
            for inbound in [false, true] {
                if (inbound && q.direction == "out") || (!inbound && q.direction == "in") {
                    continue;
                }
                let mut cursor = String::new();
                loop {
                    let page = adjacent(db, q, source, inbound, &cursor)?;
                    for (mut n, mut e) in page.nodes.into_iter().zip(page.edges) {
                        if !seen.insert(e["id"].clone().to_string()) {
                            continue;
                        }
                        let other = n["id"].as_str().unwrap().to_owned();
                        let next = holder(&other);
                        if next == id && (other != id || *source != id) {
                            continue;
                        }
                        if next != other {
                            n = linked(get(db, &next, q.planned)?);
                        }
                        for end in ["from", "to"] {
                            e[end] = json!(holder(e[end].as_str().unwrap()));
                        }
                        bytes += n.to_string().len() + e.to_string().len();
                        if bytes > 330000 || a.nodes.len() >= 120 || a.edges.len() >= 240 {
                            a.partial = true;
                            break 'walk;
                        }
                        if !a.distances.contains_key(&next) {
                            a.distances.insert(next.clone(), depth + 1);
                            prev.insert(next.clone(), id.clone());
                            queue.push_back(next);
                            a.nodes.push(n);
                        }
                        a.edges.push(e);
                        if a.distances.contains_key(&q.target) {
                            break 'walk;
                        }
                    }
                    if page.more.is_empty() {
                        break;
                    }
                    cursor = page.more;
                }
            }
        }
    }
    if a.distances.contains_key(&q.target) {
        let mut current = q.target.clone();
        a.path.push(current.clone());
        while let Some(p) = prev.get(&current) {
            current = p.clone();
            a.path.push(current.clone());
        }
        if q.direction != "in" {
            a.path.reverse()
        }
    }
    a.areas = enclosing(db, &a.nodes, q.planned)?;
    Ok(a)
}

pub fn run(db: &Connection, q: Query) -> Result<Answer> {
    ensure!(q.kinds.len() <= 128 && q.text.len() <= 2048, "Request is too large");
    match q.op.as_str() {
        "entry" | "search" | "children" => listing(db, &q),
        "detail" => Ok(Answer { nodes: vec![get(db, &q.id, q.planned)?], ..Answer::default() }),
        "parents" => {
            let mut a = Answer::default();
            let mut id = if q.after.is_empty() { q.id } else { q.after };
            while !id.is_empty() {
                let item = get(db, &id, q.planned)?;
                id = item["parent"].as_str().unwrap_or_default().into();
                a.nodes.push(json!({"id":item["id"],"parent":item["parent"],"label":item["label"]}));
                if a.nodes.len() >= 50 {
                    a.more = id;
                    break;
                }
            }
            Ok(a)
        }
        "neighbors" => {
            get(db, &q.id, q.planned)?;
            adjacent(db, &q, &q.id, q.direction == "in", &q.after)
        }
        "focus" if q.id.is_empty() || container(&get(db, &q.id, q.planned)?) => overview(db, &q),
        "focus" => walk(db, &q),
        "full" => full(db, &q),
        "walk" => {
            ensure!(
                q.target.is_empty() || matches!(q.direction.as_str(), "in" | "out"),
                "Choose one direction"
            );
            walk(db, &q)
        }
        _ => bail!("Unknown operation"),
    }
}
