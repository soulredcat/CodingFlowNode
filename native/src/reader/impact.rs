use super::links::{Clock, wanted};
use super::query::{Answer, Query, enclosing, get, linked};
use super::search::{INCOMING, Id, OUTGOING, SYMBOLS, Search, Side};
use anyhow::Result;
use rusqlite::{Connection, params};
use serde::Serialize;
use serde_json::{Value, json};
use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

// Symbols and bytes on one page.
const PAGE: usize = 500;
const ROOM: usize = 330_000;
// Reading a page may take a little longer than the search before it.
const EXTRA: Duration = Duration::from_millis(700);

// How many callers there are altogether, how far the last one is, and how many share each distance of this page.
#[derive(Serialize)]
pub struct Reach {
    pub total: usize,
    pub furthest: usize,
    pub counts: BTreeMap<usize, usize>,
}

struct Upstream<'a> {
    db: &'a Connection,
    q: &'a Query,
    distance: HashMap<Id, usize>,
    clock: Clock,
}
type Key<'a> = (usize, &'a str);
impl Upstream<'_> {
    fn key<'a>(&self, id: &'a str) -> Option<Key<'a>> {
        self.distance.get(id).map(|&step| (step, id))
    }

    // The links between one caller and the symbols listed before it, those of the shortest routes first. Every link
    // belongs to the later of its two ends, so all pages together contain each of them once.
    fn links(&self, own: Key) -> Result<(Vec<Value>, bool)> {
        let (step, id) = own;
        let name = |(step, id): Key| if step == 0 { self.q.id.clone() } else { id.to_owned() };
        // Links into the last step lead beyond the chosen distance.
        let within = |step: usize| self.q.depth == 0 || step < self.q.depth;
        let mut late = false;
        let mut found = vec![];
        for (sql, back) in [(OUTGOING, false), (INCOMING, true)] {
            if back && (step == 0 || !within(step)) {
                continue;
            }
            let mut query = self.db.prepare_cached(sql)?;
            let mut rows = query.query([id])?;
            for work in 1.. {
                if work % 1024 == 0 && self.clock.late()? {
                    late = true;
                    break;
                }
                let Some(row) = rows.next()? else { break };
                let Some(other) = self.key(row.get_ref(0)?.as_str()?) else { continue };
                // What a folder holds may call each other. That does not affect anything around it.
                let listed = match other.cmp(&own) {
                    Ordering::Less => step > 0,
                    Ordering::Equal => !back,
                    Ordering::Greater => false,
                };
                let (kind, proof) = (row.get_ref(1)?.as_str()?, row.get_ref(2)?.as_str()?);
                if listed && (back || within(other.0)) && wanted(self.q, kind, proof) {
                    let number: i64 = row.get(3)?;
                    found.push((back, other.0, name(other), kind.to_owned(), proof.to_owned(), number));
                }
            }
        }
        found.sort();
        let mut notes = self.db.prepare_cached("SELECT label FROM edges WHERE rowid=?")?;
        let links = found.into_iter().map(|(back, _, other, kind, proof, number)| {
            let note: String = notes.query_row(params![number], |row| row.get(0))?;
            let (from, to) = if back { (other, name(own)) } else { (name(own), other) };
            Ok(json!({"id":number.to_string(),"from":from,"to":to,"type":kind,"evidence":proof,"label":note}))
        });
        Ok((links.collect::<Result<_>>()?, late))
    }
}

// Everything that can reach a symbol, the nearest first and then in the order of the IDs. The answer says how much
// there is altogether, and a cursor leads to the next page.
pub fn impact(db: &Connection, q: &Query) -> Result<Answer> {
    let search = Search::new(db, q)?;
    let mut a = Answer::default();
    let (own, more) = search.owned(&q.id)?;
    a.partial = more;
    let mut side = Side::new(own.iter().cloned(), INCOMING);
    let mut distance: HashMap<Id, usize> = own.iter().map(|id| (id.clone(), 0)).collect();
    let mut steps = vec![vec![Id::from(q.id.as_str())]];
    while q.depth == 0 || steps.len() <= q.depth {
        if side.before.len() > SYMBOLS || search.clock.late()? {
            a.partial = true;
            break;
        }
        let late = side.grow(&search)?;
        a.partial |= late;
        if !side.edge.is_empty() {
            distance.extend(side.edge.iter().map(|id| (id.clone(), steps.len())));
            steps.push(side.edge.clone());
        }
        if late || side.edge.is_empty() {
            break;
        }
    }
    let clock = Clock(search.clock.0 + EXTRA);
    let upstream = Upstream { db, q, distance, clock };

    let room = if q.room == 0 { ROOM } else { q.room.min(ROOM) };
    let (first, after): (usize, String) =
        if q.after.is_empty() { Default::default() } else { serde_json::from_str(&q.after)? };
    let rest = steps.iter().enumerate().skip(first).flat_map(|(step, ids)| {
        let seen = if step == first { ids.partition_point(|id| **id <= *after) } else { 0 };
        ids[seen..].iter().map(move |id| (step, &**id))
    });
    let mut counts = BTreeMap::new();
    let mut size = 0;
    let mut last = (0, "");
    for key @ (step, id) in rest {
        let item = linked(get(db, id, q.planned)?);
        let (mut links, late) = upstream.links(key)?;
        let mut bytes = item.to_string().len() + 2 * id.len();
        let fits = links.iter().take_while(|link| {
            bytes += link.to_string().len();
            size + bytes <= room
        });
        let fits = fits.count();
        if !a.nodes.is_empty() && (a.nodes.len() == PAGE || size + bytes > room) {
            a.more = serde_json::to_string(&last)?;
            break;
        }
        // A page always gets ahead, even when one symbol has more links than fit.
        a.partial |= late || fits < links.len();
        links.truncate(fits);
        size += bytes;
        last = key;
        a.distances.insert(id.into(), step);
        if step > 0 {
            counts.insert(step, steps[step].len());
        }
        a.nodes.push(item);
        a.edges.extend(links);
    }
    a.areas = enclosing(db, &a.nodes, q.planned)?;
    let total = steps[1..].iter().map(Vec::len).sum();
    a.reach = Some(Reach { total, furthest: steps.len() - 1, counts });
    Ok(a)
}
