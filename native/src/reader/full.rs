use super::query::{Answer, Query, get};
use anyhow::Result;
use rusqlite::{Connection, Row, params};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

const READ: usize = 200_000;
const SYMBOLS: usize = 3000;
const LINKS: usize = 8000;
// Together with the links this stays below the limit of one response.
const BYTES: usize = 280_000;
const KINDS: usize = 8000;
const BUDGET: Duration = Duration::from_millis(1800);

// Every symbol below the start, from the outside in. Outer levels come first when a map is too large.
fn everything(db: &Connection, q: &Query) -> Result<Vec<(String, Option<String>)>> {
    let mut query = db.prepare_cached(
        "WITH RECURSIVE inside(id, parent, depth) AS (
            SELECT id, NULL, 0 FROM nodes WHERE parent IS nullif(?2,'') AND planned<=?1
            UNION ALL
            SELECT n.id, i.id, i.depth+1 FROM inside i CROSS JOIN nodes n INDEXED BY children ON n.parent=i.id
            WHERE n.planned<=?1 ORDER BY 3, 1)
        SELECT id, parent FROM inside LIMIT ?3",
    )?;
    let rows =
        query.query_map(params![q.planned, q.id, READ as i64 + 1], |row| Ok((row.get(0)?, row.get(1)?)))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn tile(item: &Value, parent: &Option<String>) -> Value {
    let mut slim = json!({"id":item["id"],"label":item["label"],"type":item["type"],"parent":parent});
    if !item["group"].is_null() {
        slim["group"] = item["group"].clone();
    }
    if item["planned"] == true {
        slim["planned"] = json!(true);
    }
    slim
}

// Links between the same two shown symbols, counted by how certain they are.
#[derive(Default)]
struct Bundles {
    found: HashMap<(usize, usize, usize), [usize; 3]>,
    kinds: HashMap<String, usize>,
    bytes: usize,
    dropped: bool,
}

impl Bundles {
    // The first columns of the row are the kind, the target and the evidence.
    fn add(&mut self, q: &Query, place: &HashMap<&str, usize>, from: usize, row: &Row) -> Result<()> {
        let (kind, proof) = (row.get_ref(0)?.as_str()?, row.get_ref(2)?.as_str()?);
        if (!q.kinds.is_empty() && !q.kinds.iter().any(|k| k == kind)) || (q.exact && proof != "exact") {
            return Ok(());
        }
        let Some(&to) = place.get(row.get_ref(1)?.as_str()?).filter(|&&to| to != from) else {
            return Ok(());
        };
        if !self.kinds.contains_key(kind) {
            if self.bytes + kind.len() > KINDS {
                self.dropped = true;
                return Ok(());
            }
            self.bytes += kind.len();
            self.kinds.insert(kind.to_owned(), self.kinds.len());
        }
        let bundle = self.found.entry((from, to, self.kinds[kind])).or_default();
        bundle[match proof {
            "exact" => 0,
            "inferred" => 1,
            _ => 2,
        }] += 1;
        Ok(())
    }
}

// Symbols below the start, without loading them. Only needed for projects beyond the read limit.
fn size(db: &Connection, q: &Query) -> Result<usize> {
    let count: i64 = if q.id.is_empty() {
        db.query_row("SELECT count(*) FROM nodes WHERE planned<=?1", [q.planned], |row| row.get(0))?
    } else {
        db.query_row(
            "WITH RECURSIVE inside(id) AS (
                SELECT id FROM nodes WHERE parent=?2 AND planned<=?1
                UNION ALL
                SELECT n.id FROM inside i CROSS JOIN nodes n INDEXED BY children ON n.parent=i.id
                WHERE n.planned<=?1)
            SELECT count(*) FROM inside",
            params![q.planned, q.id],
            |row| row.get(0),
        )?
    };
    Ok(count as usize)
}

// The whole project, or everything inside one symbol, with every link between the shown symbols. Symbols that
// do not fit are counted on the symbol around them, which also takes over their links.
pub fn full(db: &Connection, q: &Query) -> Result<Answer> {
    let start = Instant::now();
    if !q.id.is_empty() {
        get(db, &q.id, q.planned)?;
    }
    let mut all = everything(db, q)?;
    let mut a = Answer { partial: all.len() > READ, ..Answer::default() };
    all.truncate(READ);
    let holders: HashSet<&str> = all.iter().filter_map(|(_, parent)| parent.as_deref()).collect();
    let mut place: HashMap<&str, usize> = HashMap::new();
    let mut shown = vec![];
    let mut bytes = 0;
    for holds in [true, false] {
        for (id, parent) in all.iter().filter(|(id, _)| holders.contains(id.as_str()) == holds) {
            if shown.len() == SYMBOLS || bytes > BYTES {
                break;
            }
            if parent.as_deref().is_some_and(|parent| !place.contains_key(parent)) {
                continue;
            }
            let item = tile(&get(db, id, q.planned)?, parent);
            bytes += item.to_string().len();
            place.insert(id, shown.len());
            shown.push(item);
        }
        if holds {
            a.holders = Some(shown.len());
        }
    }
    // Parents come before their contents, so each hidden symbol can use the place of its parent.
    for (id, parent) in &all {
        if place.contains_key(id.as_str()) {
            continue;
        }
        let around = parent.as_deref().and_then(|parent| place.get(parent).copied());
        *a.hidden.entry(around.map_or(String::new(), |at| at.to_string())).or_default() += 1;
        if let Some(at) = around {
            place.insert(id, at);
        }
    }

    if a.partial {
        *a.hidden.entry(String::new()).or_default() += size(db, q)?.saturating_sub(READ);
    }

    let mut bundles = Bundles::default();
    let late = || start.elapsed() > BUDGET;
    if q.id.is_empty() {
        // One pass over all links is much faster than asking for the links of every symbol.
        let mut links = db.prepare_cached("SELECT kind, dst, proof, src FROM edges")?;
        let mut rows = links.query([])?;
        let mut i = 0;
        while let Some(row) = rows.next()? {
            if i % 4096 == 0 && late() {
                a.partial = true;
                break;
            }
            i += 1;
            if let Some(&from) = place.get(row.get_ref(3)?.as_str()?) {
                bundles.add(q, &place, from, row)?;
            }
        }
    } else {
        let mut links =
            db.prepare_cached("SELECT kind, dst, proof FROM edges INDEXED BY outgoing WHERE src=?1")?;
        for (i, (id, _)) in all.iter().enumerate() {
            if i % 256 == 0 && late() {
                a.partial = true;
                break;
            }
            let Some(&from) = place.get(id.as_str()) else { continue };
            let mut rows = links.query([id])?;
            while let Some(row) = rows.next()? {
                bundles.add(q, &place, from, row)?;
            }
        }
    }
    let Bundles { found, kinds, dropped, .. } = bundles;
    a.partial |= dropped;
    let mut order: Vec<_> = found.into_iter().collect();
    order.sort_by_key(|(ends, count)| (std::cmp::Reverse(count.iter().sum::<usize>()), *ends));
    a.partial |= order.len() > LINKS;
    order.truncate(LINKS);
    // Numbers stand for the shown symbols and the kinds, because full IDs would not fit into one response.
    a.links = order
        .into_iter()
        .map(|((from, to, kind), [exact, inferred, other])| {
            let proof = if inferred > 0 {
                1
            } else if other > 0 {
                2
            } else {
                0
            };
            [from, to, kind, proof, exact + inferred + other]
        })
        .collect();
    let mut names: Vec<_> = kinds.into_iter().collect();
    names.sort_by_key(|(_, at)| *at);
    a.kinds = names.into_iter().map(|(name, _)| name).collect();
    a.nodes = shown;
    Ok(a)
}
