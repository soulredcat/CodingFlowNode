use super::links::{Clock, wanted};
use super::overview::members;
use super::query::{Query, container, get};
use crate::parallel::{Pool, cores};
use crate::storage::metadata;
use anyhow::Result;
use rusqlite::{Connection, OptionalExtension};
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

// Keeps the search within the memory of the reader.
pub const SYMBOLS: usize = 2_000_000;
// Fewer symbols are not worth another thread.
const SHARE: usize = 512;
const BUDGET: Duration = Duration::from_millis(2800);

pub const OUTGOING: &str = "SELECT dst, kind, proof, rowid FROM edges INDEXED BY outgoing WHERE src=?";
pub const INCOMING: &str = "SELECT src, kind, proof, rowid FROM edges INDEXED BY incoming WHERE dst=?";

pub type Id = Arc<str>;

pub struct Search<'a> {
    db: &'a Connection,
    q: &'a Query,
    pub clock: Clock,
    pool: Option<Pool>,
    // Whether symbols outside the current scope can turn up at all.
    hides: bool,
}
impl<'a> Search<'a> {
    pub fn new(db: &'a Connection, q: &'a Query) -> Result<Self> {
        Ok(Self {
            db,
            q,
            clock: Clock(Instant::now() + BUDGET),
            pool: db.path().filter(|_| cores() > 1).map(|path| Pool::new(Path::new(path), cores())),
            hides: !q.planned && metadata(db)?["planned"] != 0,
        })
    }

    // Folders, files and classes act as one symbol that owns every link of their contents. Also tells whether some
    // of the contents are left out.
    pub fn owned(&self, id: &str) -> Result<(HashSet<Id>, bool)> {
        let mut ids = HashSet::from([Id::from(id)]);
        if !container(&get(self.db, id, self.q.planned)?) {
            return Ok((ids, false));
        }
        let (inside, more) = members(self.db, id, self.q.planned)?;
        ids.extend(inside.into_iter().map(|(id, _)| Id::from(id)));
        Ok((ids, more))
    }
}

// The symbols that a search has reached from one end. Knows the previous symbol of everything it has reached.
pub struct Side {
    pub before: HashMap<Id, Option<Id>>,
    pub edge: Vec<Id>,
    sql: &'static str,
}
impl Side {
    pub fn new(ids: impl Iterator<Item = Id>, sql: &'static str) -> Self {
        let mut edge: Vec<Id> = ids.collect();
        edge.sort();
        Self { before: edge.iter().map(|id| (id.clone(), None)).collect(), edge, sql }
    }

    // Take one step from every symbol at the edge. The order of the IDs decides between equal routes.
    pub fn grow(&mut self, search: &Search) -> Result<bool> {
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

    pub fn back(&self, from: &Id) -> Vec<Id> {
        std::iter::successors(Some(from.clone()), |id| self.before[id].clone()).collect()
    }
}
