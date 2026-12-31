use super::query::{Answer, Query, enclosing, get, linked};
use anyhow::Result;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

const SYMBOLS: usize = 50_000;
const LINKS: usize = 250_000;
// Stop well before the reader gives up on a query, so a huge map still gets an answer.
const BUDGET: Duration = Duration::from_millis(1500);

#[derive(Default)]
struct Bundle {
    count: usize,
    inferred: bool,
    unspecified: bool,
}

// Everything below a symbol, each with the direct child that holds it.
pub fn members(db: &Connection, id: &str, planned: bool) -> Result<(Vec<(String, String)>, bool)> {
    let mut query = db.prepare_cached(
        "WITH RECURSIVE inside(id, top) AS (
            SELECT id, id FROM nodes WHERE parent IS nullif(?2,'') AND planned<=?1
            UNION ALL
            SELECT n.id, i.top FROM inside i CROSS JOIN nodes n INDEXED BY children ON n.parent=i.id
            WHERE n.planned<=?1)
        SELECT id, top FROM inside LIMIT ?3",
    )?;
    let mut found = vec![];
    let mut rows = query.query(params![planned, id, SYMBOLS as i64 + 1])?;
    while let Some(row) = rows.next()? {
        if found.len() == SYMBOLS {
            return Ok((found, true));
        }
        found.push((row.get(0)?, row.get(1)?));
    }
    Ok((found, false))
}

// Show what a project, folder, file or class holds. Links of everything inside move up to its direct
// children. Links that leave it move up to the widest symbol that does not hold it as well.
pub fn overview(db: &Connection, q: &Query) -> Result<Answer> {
    let start = Instant::now();
    let (mut content, mut partial) = members(db, &q.id, q.planned)?;
    if !q.id.is_empty() {
        content.push((q.id.clone(), q.id.clone()));
    }
    let inside: HashMap<&str, &str> = content.iter().map(|(id, top)| (id.as_str(), top.as_str())).collect();
    let mut parents = db.prepare_cached("SELECT parent FROM nodes WHERE id=?1")?;
    let mut parent = |id: &str| -> Result<Option<String>> {
        Ok(parents.query_row([id], |row| row.get(0)).optional()?.flatten())
    };
    let mut above = HashSet::new();
    let mut at = Some(q.id.clone()).filter(|id| !id.is_empty());
    while let Some(id) = at {
        at = parent(&id)?;
        above.insert(id);
    }

    let mut bundles: HashMap<(String, String, String), Bundle> = HashMap::new();
    let mut lifted: HashMap<String, String> = HashMap::new();
    let mut scanned = 0;
    'scan: for (here, there, index) in [("src", "dst", "outgoing"), ("dst", "src", "incoming")] {
        let outward = here == "src";
        if !outward && q.direction == "out" {
            break;
        }
        let mut links = db.prepare_cached(&format!(
            "SELECT e.kind, e.proof, n.id, n.parent FROM edges e INDEXED BY {index}
            CROSS JOIN nodes n ON n.id=e.{there} WHERE e.{here}=?2 AND n.planned<=?1"
        ))?;
        for (id, top) in &content {
            let mut rows = links.query(params![q.planned, id])?;
            while let Some(row) = rows.next()? {
                scanned += 1;
                if scanned > LINKS || (scanned % 1024 == 0 && start.elapsed() > BUDGET) {
                    partial = true;
                    break 'scan;
                }
                let kind: String = row.get(0)?;
                let proof: String = row.get(1)?;
                let other: String = row.get(2)?;
                if (!q.kinds.is_empty() && !q.kinds.contains(&kind)) || (q.exact && proof != "exact") {
                    continue;
                }
                let end = if let Some(top) = inside.get(other.as_str()) {
                    // The outward pass already counted links between two members.
                    if !outward {
                        continue;
                    }
                    top.to_string()
                } else if outward && q.direction == "in" {
                    continue;
                } else if let Some(known) = lifted.get(&other) {
                    known.clone()
                } else {
                    let mut widest = other.clone();
                    let mut next: Option<String> = row.get(3)?;
                    while let Some(id) = next.filter(|id| !above.contains(id)) {
                        next = parent(&id)?;
                        widest = id;
                    }
                    lifted.insert(other, widest.clone());
                    widest
                };
                if end == *top {
                    continue;
                }
                let (from, to) = if outward { (top.clone(), end) } else { (end, top.clone()) };
                let bundle = bundles.entry((from, to, kind)).or_default();
                bundle.count += 1;
                bundle.inferred |= proof == "inferred";
                bundle.unspecified |= proof != "inferred" && proof != "exact";
            }
        }
    }

    let mut order: Vec<_> = bundles.into_iter().collect();
    order.sort_by(|(a, x), (b, y)| y.count.cmp(&x.count).then_with(|| a.cmp(b)));
    let mut a = Answer { overview: true, ..Answer::default() };
    let mut bytes = 0;
    let mut add = |a: &mut Answer, id: &str| -> Result<bool> {
        if a.distances.contains_key(id) {
            return Ok(true);
        }
        let item = linked(get(db, id, q.planned)?);
        bytes += item.to_string().len();
        if a.nodes.len() >= 120 || bytes > 250_000 {
            return Ok(false);
        }
        a.distances.insert(id.into(), usize::from(!inside.contains_key(id)));
        a.nodes.push(item);
        Ok(true)
    };
    for ((from, to, kind), bundle) in order {
        if a.edges.len() >= 240 || !add(&mut a, &from)? || !add(&mut a, &to)? {
            partial = true;
            break;
        }
        let evidence = if bundle.inferred {
            "inferred"
        } else if bundle.unspecified {
            ""
        } else {
            "exact"
        };
        a.edges.push(json!({"id":json!([from, to, kind]).to_string(),"from":from,"to":to,"type":kind,
            "evidence":evidence,"label":"","count":bundle.count}));
    }

    // Children without links still count. They are only listed when there is nothing else to draw.
    let mut quiet: Vec<_> = content
        .iter()
        .filter(|(id, top)| id == top && *id != q.id && !a.distances.contains_key(id))
        .collect();
    quiet.sort();
    a.idle = quiet.len();
    if a.edges.is_empty() {
        for (id, _) in quiet {
            if a.nodes.len() == 40 || !add(&mut a, id)? {
                break;
            }
        }
    }
    a.partial = partial;
    a.areas = enclosing(db, &a.nodes, q.planned)?;
    Ok(a)
}
