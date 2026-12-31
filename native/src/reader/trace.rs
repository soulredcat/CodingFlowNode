use super::links::wanted;
use super::query::{Answer, Query, enclosing, get, linked};
use super::search::{INCOMING, Id, OUTGOING, SYMBOLS, Search, Side};
use anyhow::{Result, ensure};
use rusqlite::{Connection, params};
use serde_json::json;
use std::collections::HashSet;

const STEPS: usize = 200;
// Recorded links to list for each step.
const LINKS: usize = 50;

// The shortest route from one symbol to another. Searches from both ends at once and reads only IDs on the way, so
// it does not depend on how many symbols lie around the route. The browser preview has to choose the same route.
pub fn trace(db: &Connection, q: &Query) -> Result<Answer> {
    ensure!(!q.target.is_empty(), "Choose a destination");
    let search = Search::new(db, q)?;
    let mut a = Answer::default();
    let mut ends = vec![];
    for end in [&q.id, &q.target] {
        let (ids, more) = search.owned(end)?;
        a.partial |= more;
        ends.push(ids);
    }
    let (start, target) = (&ends[0], &ends[1]);
    let mut route = if q.id == q.target { vec![Id::from(q.id.as_str())] } else { vec![] };
    let mut near = Side::new(start.iter().cloned(), OUTGOING);
    let mut far = Side::new(target.difference(start).cloned(), INCOMING);
    for step in 0.. {
        if near.edge.is_empty() || far.edge.is_empty() {
            break;
        }
        // A chosen distance is a question of its own, and nothing within it is its answer.
        if q.depth > 0 && step >= q.depth {
            break;
        }
        if step == STEPS || near.before.len() + far.before.len() > SYMBOLS {
            a.partial = true;
            break;
        }
        let forward = near.edge.len() <= far.edge.len();
        let (side, other) = if forward { (&mut near, &far) } else { (&mut far, &near) };
        if side.grow(&search)? {
            a.partial = true;
            break;
        }
        let middle = side.edge.iter().find(|id| other.before.contains_key(*id)).cloned();
        if let Some(middle) = middle {
            route = near.back(&middle);
            route.reverse();
            route.extend(far.back(&middle).into_iter().skip(1));
            break;
        }
    }
    fill(db, q, &mut a, &route, (start, target))?;
    Ok(a)
}

// Read the symbols of the route and the recorded links of each step.
fn fill(
    db: &Connection,
    q: &Query,
    a: &mut Answer,
    route: &[Id],
    (start, target): (&HashSet<Id>, &HashSet<Id>),
) -> Result<()> {
    let last = route.len().saturating_sub(1);
    let name = |at: usize| match at {
        0 => q.id.as_str(),
        at if at == last => q.target.as_str(),
        at => &route[at],
    };
    let mut links = db.prepare_cached(
        "SELECT dst, kind, proof, rowid FROM edges INDEXED BY outgoing WHERE src=? ORDER BY kind, dst, proof, rowid",
    )?;
    let mut notes = db.prepare_cached("SELECT label FROM edges WHERE rowid=?")?;
    let mut size = 0;
    for at in 0..route.len() {
        let item = linked(get(db, name(at), q.planned)?);
        size += item.to_string().len();
        a.nodes.push(item);
        a.path.push(name(at).into());
        a.distances.insert(name(at).into(), at);
        if at == last {
            break;
        }
        let mut sources: Vec<&Id> = if at == 0 { start.iter().collect() } else { vec![&route[at]] };
        sources.sort();
        let mut count = 0;
        'step: for source in sources {
            let mut rows = links.query([&**source])?;
            while let Some(row) = rows.next()? {
                let to = row.get_ref(0)?.as_str()?;
                let (kind, proof) = (row.get_ref(1)?.as_str()?, row.get_ref(2)?.as_str()?);
                let arrives = if at + 1 == last {
                    target.contains(to) && !start.contains(to)
                } else {
                    *to == *route[at + 1]
                };
                if !arrives || !wanted(q, kind, proof) {
                    continue;
                }
                if count == LINKS {
                    a.partial = true;
                    break 'step;
                }
                count += 1;
                let number: i64 = row.get(3)?;
                let note: String = notes.query_row(params![number], |r| r.get(0))?;
                let edge = json!({"id":number.to_string(),"from":name(at),"to":name(at + 1),"type":kind,
                    "evidence":proof,"label":note});
                size += edge.to_string().len();
                a.edges.push(edge);
            }
        }
        if size > 330_000 {
            *a = Answer { partial: true, ..Answer::default() };
            return Ok(());
        }
    }
    a.areas = enclosing(db, &a.nodes, q.planned)?;
    Ok(())
}
