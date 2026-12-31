use super::links::{Clock, wanted};
use super::query::{Answer, Query, container, get};
use super::search::SYMBOLS;
use anyhow::Result;
use rusqlite::{Connection, params};
use serde_json::json;
use std::collections::HashSet;
use std::time::{Duration, Instant};

const BUDGET: Duration = Duration::from_millis(2800);

// A part of the map with everything inside it.
fn inside(
    db: &Connection,
    q: &Query,
    id: &str,
    clock: &Clock,
    partial: &mut bool,
) -> Result<HashSet<String>> {
    let mut found = HashSet::from([id.to_owned()]);
    if !container(&get(db, id, q.planned)?) {
        return Ok(found);
    }
    let mut query = db.prepare_cached(
        "WITH RECURSIVE inside(id) AS (
            SELECT id FROM nodes WHERE parent=?2 AND planned<=?1
            UNION ALL
            SELECT n.id FROM inside i CROSS JOIN nodes n INDEXED BY children ON n.parent=i.id WHERE n.planned<=?1)
        SELECT id FROM inside",
    )?;
    let mut rows = query.query(params![q.planned, id])?;
    while let Some(row) = rows.next()? {
        if found.len() == SYMBOLS || (found.len() % 4096 == 0 && clock.late()?) {
            *partial = true;
            break;
        }
        found.insert(row.get(0)?);
    }
    Ok(found)
}

// Every link that leads from one part of the map into another one. The tools for agents check boundaries with it and
// tell new links from old ones, so the list is either complete or says that it is not.
pub fn crossing(db: &Connection, q: &Query) -> Result<Answer> {
    let clock = Clock(Instant::now() + BUDGET);
    let mut a = Answer::default();
    let start = inside(db, q, &q.id, &clock, &mut a.partial)?;
    let target = inside(db, q, &q.target, &clock, &mut a.partial)?;
    let mut sources: Vec<&String> = start.iter().collect();
    sources.sort();
    let mut links = db.prepare_cached(
        "SELECT DISTINCT dst, kind, proof FROM edges INDEXED BY outgoing WHERE src=? ORDER BY dst, kind, proof",
    )?;
    let mut size = 0;
    for (at, source) in sources.into_iter().enumerate() {
        if at % 1024 == 0 && clock.late()? {
            a.partial = true;
            break;
        }
        let mut rows = links.query([source])?;
        while let Some(row) = rows.next()? {
            let to = row.get_ref(0)?.as_str()?;
            let (kind, proof) = (row.get_ref(1)?.as_str()?, row.get_ref(2)?.as_str()?);
            if !target.contains(to) || start.contains(to) || !wanted(q, kind, proof) {
                continue;
            }
            let edge = json!({"from":source,"to":to,"type":kind,"evidence":proof});
            size += edge.to_string().len() + 1;
            if size > q.space() {
                a.partial = true;
                return Ok(a);
            }
            a.edges.push(edge);
        }
    }
    Ok(a)
}
