use super::cancelled;
use super::query::Query;
use super::tree::{Known, NONE};
use crate::parallel::{cores, map, parts, ranges, spread};
use anyhow::{Result, ensure};
use rusqlite::{Connection, Row};
use std::cmp::Reverse;
use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

// Kinds are sent by name once, so their names may not fill the response.
const KINDS: usize = 8000;

// Limits the time of one query. Whoever stops early has to say that the answer is partial.
pub struct Clock(pub Instant);
impl Clock {
    pub fn late(&self) -> Result<bool> {
        ensure!(!cancelled(), "Cancelled");
        Ok(Instant::now() > self.0)
    }
}

pub fn wanted(q: &Query, kind: &str, proof: &str) -> bool {
    (q.kinds.is_empty() || q.kinds.iter().any(|k| k == kind)) && (!q.exact || proof == "exact")
}

// How certain a link is. Links are counted in this order.
pub const PROOFS: [&str; 3] = ["exact", "inferred", ""];
pub fn rank(proof: &str) -> usize {
    PROOFS.iter().position(|name| *name == proof).unwrap_or(2)
}
// One inferred link makes a bundle inferred. Otherwise one unspecified link decides.
pub fn proof(counts: &[usize; 3]) -> usize {
    [1, 2].into_iter().find(|&at| counts[at] > 0).unwrap_or(0)
}

// All links of one kind between the same two places.
pub struct Bundle {
    pub from: u32,
    pub to: u32,
    pub kind: u32,
    pub counts: [usize; 3],
}
impl Bundle {
    pub fn count(&self) -> usize {
        self.counts.iter().sum()
    }
}
// The largest bundles come first.
#[derive(Default)]
pub struct Bundles {
    pub list: Vec<Bundle>,
    pub kinds: Vec<String>,
    pub partial: bool,
}

// Numbers for the kinds of links, shared by all threads.
#[derive(Default)]
struct Kinds {
    known: HashMap<String, Option<u32>>,
    bytes: usize,
}
impl Kinds {
    fn number(&mut self, kind: &str) -> Option<u32> {
        if let Some(&number) = self.known.get(kind) {
            return number;
        }
        self.bytes += kind.len();
        let number = (self.bytes <= KINDS).then_some(self.known.len() as u32);
        self.known.insert(kind.to_owned(), number);
        number
    }
}

// A link in one number: 24 bits for each end, 14 for the kind and 2 for the evidence.
const ENDS: u32 = 1 << 24;
const fn pack(from: u32, to: u32, kind: u32, proof: u32) -> u64 {
    (from as u64) << 40 | (to as u64) << 16 | (kind as u64) << 2 | proof as u64
}

fn combine(mut links: Vec<u64>) -> Vec<Bundle> {
    links.sort_unstable();
    let same = links.chunk_by(|a, b| a >> 2 == b >> 2);
    same.map(|same| {
        let mut counts = [0; 3];
        same.iter().for_each(|link| counts[(link & 3) as usize] += 1);
        let link = same[0];
        Bundle {
            from: (link >> 40) as u32,
            to: (link >> 16) as u32 % ENDS,
            kind: (link >> 2) as u32 % (1 << 14),
            counts,
        }
    })
    .collect()
}

// Combine the links between symbols that share a place. Reads every link of the project once, or only the links
// that leave the given symbols. Keeps the largest bundles.
pub fn bundle(
    db: &Connection,
    q: &Query,
    clock: &Clock,
    (known, places): (&Known, &[u32]),
    sources: Option<&[&str]>,
    most: usize,
) -> Result<Bundles> {
    let shared = Mutex::new(Kinds::default());
    let partial = AtomicBool::new(false);
    let place = |id: &str| -> Option<u32> {
        let place = places[known.get(id)? as usize];
        // More places than a link can hold never happen below the limit for loading symbols.
        (place != NONE && place < ENDS).then_some(place)
    };
    // Links that start in the same place end up in the same list, so the lists can be combined independently.
    let amount = match sources {
        Some(sources) => sources.len() * 4,
        None => db.query_row("SELECT count(*) FROM edges", [], |row| row.get::<_, i64>(0))? as usize,
    };
    let lists = parts(amount, cores());
    type Lists = (Vec<Vec<u64>>, HashMap<String, Option<u32>>);
    let start = || -> Lists { (vec![vec![]; lists], HashMap::new()) };
    let read = |(links, numbers): &mut Lists, row: &Row, from: u32| -> Result<()> {
        let (kind, proof) = (row.get_ref(1)?.as_str()?, row.get_ref(2)?.as_str()?);
        if !wanted(q, kind, proof) {
            return Ok(());
        }
        let Some(to) = place(row.get_ref(0)?.as_str()?).filter(|&to| to != from) else { return Ok(()) };
        if !numbers.contains_key(kind) {
            numbers.insert(kind.to_owned(), shared.lock().unwrap().number(kind));
        }
        let Some(kind) = numbers[kind] else {
            partial.store(true, Ordering::Relaxed);
            return Ok(());
        };
        links[from as usize % lists].push(pack(from, to, kind, rank(proof) as u32));
        Ok(())
    };
    let late = |i: usize, step: usize| -> Result<bool> {
        let late = i.is_multiple_of(step) && clock.late()?;
        if late {
            partial.store(true, Ordering::Relaxed);
        }
        Ok(late)
    };
    let found = if let Some(sources) = sources {
        let size = sources.len().div_ceil(lists).max(1);
        let tasks: Vec<_> = sources.chunks(size).collect();
        spread(db, &tasks, |db, ids| {
            let mut found = start();
            let mut query =
                db.prepare("SELECT dst, kind, proof FROM edges INDEXED BY outgoing WHERE src=?1")?;
            for (i, id) in ids.iter().enumerate() {
                if late(i, 256)? {
                    break;
                }
                let Some(from) = place(id) else { continue };
                let mut rows = query.query([id])?;
                while let Some(row) = rows.next()? {
                    read(&mut found, row, from)?;
                }
            }
            Ok(found.0)
        })?
    } else {
        let tasks = ranges(db, "edges", lists)?;
        spread(db, &tasks, |db, (from, to)| {
            let mut found = start();
            let mut query = db
                .prepare("SELECT dst, kind, proof, src FROM edges NOT INDEXED WHERE rowid BETWEEN ? AND ?")?;
            let mut rows = query.query([from, to])?;
            let mut i = 0;
            while let Some(row) = rows.next()? {
                if late(i, 4096)? {
                    break;
                }
                i += 1;
                if let Some(from) = place(row.get_ref(3)?.as_str()?) {
                    read(&mut found, row, from)?;
                }
            }
            Ok(found.0)
        })?
    };

    // Threads finish in any order, so number the kinds by name.
    let known = shared.into_inner().unwrap().known;
    let mut kinds: Vec<_> = known.into_iter().filter_map(|(name, number)| Some((name, number?))).collect();
    kinds.sort();
    let ranks: HashMap<u32, u32> =
        kinds.iter().enumerate().map(|(i, (_, number))| (*number, i as u32)).collect();
    let largest = |list: &mut Vec<Bundle>| {
        let key = |b: &Bundle| (Reverse(b.count()), b.from, b.to, b.kind);
        if list.len() > most {
            partial.store(true, Ordering::Relaxed);
            list.select_nth_unstable_by_key(most, key);
            list.truncate(most);
        }
        list.sort_unstable_by_key(key);
    };
    let numbers: Vec<usize> = (0..lists).collect();
    let combined = map(&numbers, |&at| {
        let mut list = combine(found.iter().flat_map(|links| &links[at]).copied().collect());
        list.iter_mut().for_each(|bundle| bundle.kind = ranks[&bundle.kind]);
        largest(&mut list);
        list
    });
    let mut list: Vec<_> = combined.into_iter().flatten().collect();
    largest(&mut list);
    let kinds = kinds.into_iter().map(|(name, _)| name).collect();
    Ok(Bundles { list, kinds, partial: partial.into_inner() })
}
