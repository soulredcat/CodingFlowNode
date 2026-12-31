use super::links::{Clock, wanted};
use super::overview::members;
use super::query::{Answer, Query, container, enclosing, get, linked};
use crate::parallel::{Pool, cores};
use crate::storage::metadata;
use anyhow::{Result, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const STEPS: usize = 200;
// Recorded links to list for each step.
const LINKS: usize = 50;
// Keeps the search within the memory of the reader.
const SYMBOLS: usize = 2_000_000;
// Fewer symbols are not worth another thread.
const SHARE: usize = 512;
const BUDGET: Duration = Duration::from_millis(2800);

type Id = Arc<str>;

struct Search<'a> {
    db: &'a Connection,
    q: &'a Query,
    clock: Clock,
    pool: Option<Pool>,
    // Whether symbols outside the current scope can turn up at all.
    hides: bool,
}

// One end of the search. Knows the previous symbol of everything it has reached.
struct Side {
    before: HashMap<Id, Option<Id>>,
    edge: Vec<Id>,
    sql: &'static str,
}
impl Side {
    fn new(ids: impl Iterator<Item = Id>, sql: &'static str) -> Self {
        let mut edge: Vec<Id> = ids.collect();
        edge.sort();
        Self { before: edge.iter().map(|id| (id.clone(), None)).collect(), edge, sql }
    }

    // Take one step from every symbol at the edge. The order of the IDs decides between equal routes.
    fn grow(&mut self, search: &Search) -> Result<bool> {
        let Search { q, clock, hides, .. } = search;
        let late = AtomicBool::new(false);
        let before = &self.before;
        let edge = &self.edge;
        let step = |db: &Connection, ids: &Range<usize>| {
            let mut links = db.prepare_cached(self.sql)?;
            let mut scope = db.prepare_cached("SELECT planned FROM nodes WHERE id=?")?;
            let mut own = HashSet::new();
            let mut found: Vec<(Id, &Id)> = vec![];
            let mut work = 0;
            for id in &edge[ids.clone()] {
                let mut rows = links.query([&**id])?;
                loop {
                    work += 1;
                    if work % 1024 == 0 && clock.late()? {
                        late.store(true, Ordering::Relaxed);
                        return Ok(found);
                    }
                    let Some(row) = rows.next()? else { break };
                    let next = row.get_ref(0)?.as_str()?;
                    if !wanted(q, row.get_ref(1)?.as_str()?, row.get_ref(2)?.as_str()?)
                        || before.contains_key(next)
                        || own.contains(next)
                    {
                        continue;
                    }
                    let next = Id::from(next);
                    own.insert(next.clone());
                    if !hides || scope.query_row([&*next], |r| r.get(0)).optional()? == Some(false) {
                        found.push((next, id));
                    }
                }
            }
            Ok(found)
        };
        let size = self.edge.len().div_ceil(cores() * 2).max(SHARE);
        let tasks: Vec<_> =
            (0..edge.len()).step_by(size).map(|from| from..edge.len().min(from + size)).collect();
        let found = match &search.pool {
            Some(pool) if tasks.len() > 1 => pool.run(&tasks, step)?,
            _ => tasks.iter().map(|ids| step(search.db, ids)).collect::<Result<_>>()?,
        };
        let mut next_edge = vec![];
        let mut reached: HashMap<Id, Option<Id>> = HashMap::new();
        for (next, id) in found.into_iter().flatten() {
            if !reached.contains_key(&next) {
                reached.insert(next.clone(), Some(id.clone()));
                next_edge.push(next);
            }
        }
        next_edge.sort();
        self.before.extend(reached);
        self.edge = next_edge;
        Ok(late.into_inner())
    }

    fn back(&self, from: &Id) -> Vec<Id> {
        std::iter::successors(Some(from.clone()), |id| self.before[id].clone()).collect()
    }
}

// The shortest route from one symbol to another. Searches from both ends at once and reads only IDs on the way, so
// it does not depend on how many symbols lie around the route. The browser preview has to choose the same route.
pub fn trace(db: &Connection, q: &Query) -> Result<Answer> {
    ensure!(!q.target.is_empty(), "Choose a destination");
    let search = Search {
        db,
        q,
        clock: Clock(Instant::now() + BUDGET),
        pool: db.path().filter(|_| cores() > 1).map(|path| Pool::new(Path::new(path), cores())),
        hides: !q.planned && metadata(db)?["planned"] != 0,
    };
    let mut a = Answer::default();
    // A container acts as one symbol that owns every link of its contents.
    let mut ends = vec![];
    for end in [&q.id, &q.target] {
        let mut ids = HashSet::from([Id::from(end.as_str())]);
        if container(&get(db, end, q.planned)?) {
            let (inside, more) = members(db, end, q.planned)?;
            a.partial |= more;
            ids.extend(inside.into_iter().map(|(id, _)| Id::from(id)));
        }
        ends.push(ids);
    }
    let (start, target) = (&ends[0], &ends[1]);
    let mut route = if q.id == q.target { vec![Id::from(q.id.as_str())] } else { vec![] };
    let mut near = Side::new(
        start.iter().cloned(),
        "SELECT dst, kind, proof FROM edges INDEXED BY outgoing WHERE src=?",
    );
    let mut far = Side::new(
        target.difference(start).cloned(),
        "SELECT src, kind, proof FROM edges INDEXED BY incoming WHERE dst=?",
    );
    for step in 0.. {
        if near.edge.is_empty() || far.edge.is_empty() {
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
