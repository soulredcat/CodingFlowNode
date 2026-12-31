use crate::parallel::{amount, cores, map, parts, ranges, spread};
use crate::storage::metadata;
use anyhow::Result;
use rusqlite::{Connection, OptionalExtension, Rows, params, params_from_iter};
use std::collections::HashMap;

// Projects beyond this size only load their outermost symbols.
const WHOLE: usize = 2_000_000;
const OUTER: usize = 200_000;
pub const NONE: u32 = u32::MAX;

// IDs of symbols and of the ones around them. They share one text, because millions of small ones are slow.
#[derive(Default)]
struct Chunk {
    text: String,
    rows: Vec<(usize, usize, bool)>,
}
impl Chunk {
    fn read(mut rows: Rows) -> Result<Chunk> {
        let mut chunk = Chunk::default();
        while let Some(row) = rows.next()? {
            chunk.text.push_str(row.get_ref(0)?.as_str()?);
            let middle = chunk.text.len();
            let parent = row.get_ref(1)?.as_str_or_null()?;
            chunk.text.push_str(parent.unwrap_or_default());
            chunk.rows.push((middle, chunk.text.len(), parent.is_some()));
        }
        Ok(chunk)
    }
    fn entries(&self) -> impl Iterator<Item = (&str, Option<&str>)> {
        let mut start = 0;
        self.rows.iter().map(move |&(middle, end, parent)| {
            let entry = (&self.text[start..middle], parent.then(|| &self.text[middle..end]));
            start = end;
            entry
        })
    }
}
pub struct Symbols {
    chunks: Vec<Chunk>,
    // Symbols that were not loaded.
    pub missing: usize,
}

fn count(db: &Connection, planned: bool) -> Result<usize> {
    let count: i64 =
        db.query_row("SELECT count(*) FROM nodes WHERE planned<=?1", [planned], |row| row.get(0))?;
    Ok(count as usize)
}

// Symbols below the start, without loading them.
fn size(db: &Connection, id: &str, planned: bool) -> Result<usize> {
    if id.is_empty() {
        return count(db, planned);
    }
    let count: i64 = db.query_row(
        "WITH RECURSIVE inside(id) AS (
            SELECT id FROM nodes WHERE parent=?2 AND planned<=?1
            UNION ALL
            SELECT n.id FROM inside i CROSS JOIN nodes n INDEXED BY children ON n.parent=i.id
            WHERE n.planned<=?1)
        SELECT count(*) FROM inside",
        params![planned, id],
        |row| row.get(0),
    )?;
    Ok(count as usize)
}

// Read the whole hierarchy from its index, which is a fraction of the table. It does not tell what is planned.
fn hierarchy(db: &Connection, total: usize) -> Result<Vec<Chunk>> {
    // Rows from all over the table show where the parents lie.
    let mut limits = vec![];
    let mut sample = db.prepare("SELECT parent FROM nodes WHERE rowid>=?1 AND parent IS NOT NULL LIMIT 1")?;
    for (from, _) in ranges(db, "nodes", parts(total, cores()))?.into_iter().skip(1) {
        limits.extend(sample.query_row([from], |row| row.get::<_, String>(0)).optional()?);
    }
    limits.sort();
    limits.dedup();
    let sql = |range: &str| format!("SELECT id, parent FROM nodes INDEXED BY children WHERE parent {range}");
    let mut tasks = vec![(sql("IS NULL"), vec![])];
    match limits.last() {
        Some(last) => {
            tasks.push((sql("<?1"), vec![&limits[0]]));
            tasks.extend(limits.windows(2).map(|pair| (sql(">=?1 AND parent<?2"), pair.iter().collect())));
            tasks.push((sql(">=?1"), vec![last]));
        }
        None => tasks.push((sql("IS NOT NULL"), vec![])),
    }
    spread(db, &tasks, |db, (sql, range)| Chunk::read(db.prepare(sql)?.query(params_from_iter(range))?))
}

pub fn load(db: &Connection, id: &str, planned: bool) -> Result<Symbols> {
    let mut total = if id.is_empty() { amount(db, "nodes")? } else { usize::MAX };
    if id.is_empty() && total > WHOLE {
        total = count(db, planned)?;
    }
    if total <= WHOLE && (planned || metadata(db)?["planned"] == 0) {
        return Ok(Symbols { chunks: hierarchy(db, total)?, missing: 0 });
    }
    if total <= WHOLE {
        // Reading the whole table in parts is much faster than following the hierarchy.
        let spans = ranges(db, "nodes", parts(total, cores()))?;
        let chunks = spread(db, &spans, |db, (from, to)| {
            let sql =
                "SELECT id, parent FROM nodes NOT INDEXED WHERE rowid BETWEEN ?1 AND ?2 AND planned<=?3";
            Chunk::read(db.prepare(sql)?.query(params![from, to, planned])?)
        })?;
        return Ok(Symbols { chunks, missing: 0 });
    }
    // Outer levels come first when there are too many symbols.
    let mut query = db.prepare_cached(
        "WITH RECURSIVE inside(id, parent, depth) AS (
            SELECT id, NULL, 0 FROM nodes WHERE parent IS nullif(?2,'') AND planned<=?1
            UNION ALL
            SELECT n.id, i.id, i.depth+1 FROM inside i CROSS JOIN nodes n INDEXED BY children ON n.parent=i.id
            WHERE n.planned<=?1 ORDER BY 3, 1)
        SELECT id, parent FROM inside LIMIT ?3",
    )?;
    let mut chunk = Chunk::read(query.query(params![planned, id, OUTER as i64 + 1])?)?;
    let mut missing = 0;
    if chunk.rows.len() > OUTER {
        chunk.rows.truncate(OUTER);
        missing = size(db, id, planned)?.saturating_sub(OUTER);
    }
    Ok(Symbols { chunks: vec![chunk], missing })
}

// Finds the position of a symbol. Several small tables are filled at the same time.
pub struct Known<'a>(Vec<HashMap<&'a str, u32>>);
impl<'a> Known<'a> {
    fn shard(id: &str, shards: usize) -> usize {
        // The end of an ID varies the most.
        id.bytes().rev().take(4).fold(id.len(), |sum, byte| sum * 31 + usize::from(byte)) % shards
    }
    fn new(ids: &[&'a str]) -> Self {
        let shards: Vec<usize> = (0..parts(ids.len(), cores())).collect();
        Known(map(&shards, |&shard| {
            let mut known = HashMap::with_capacity(ids.len() / shards.len());
            for (i, id) in ids.iter().enumerate() {
                if Self::shard(id, shards.len()) == shard {
                    known.insert(*id, i as u32);
                }
            }
            known
        }))
    }
    pub fn get(&self, id: &str) -> Option<u32> {
        self.0[Self::shard(id, self.0.len())].get(id).copied()
    }
}

// The hierarchy of the loaded symbols. Positions in these lists stand for the symbols.
pub struct Tree<'a> {
    pub ids: Vec<&'a str>,
    pub known: Known<'a>,
    pub parents: Vec<u32>,
    // From the outside in: every symbol comes after the one around it.
    pub order: Vec<u32>,
    pub depths: Vec<u32>,
    pub holds: Vec<bool>,
}

impl<'a> Tree<'a> {
    // Walk down from the outermost symbols. A damaged map can contain a cycle, which is never reached.
    pub fn new(symbols: &'a Symbols) -> Self {
        let ids: Vec<&str> = symbols.chunks.iter().flat_map(|c| c.entries().map(|(id, _)| id)).collect();
        let known = Known::new(&ids);
        let find = |chunk: &Chunk| -> Vec<(u32, bool)> {
            let above = chunk.entries().map(|(_, parent)| parent);
            above.map(|id| (id.and_then(|id| known.get(id)).unwrap_or(NONE), id.is_none())).collect()
        };
        let (parents, outer): (Vec<u32>, Vec<bool>) =
            map(&symbols.chunks, find).into_iter().flatten().unzip();
        // The children of each symbol lie next to each other in one list.
        let mut starts = vec![0usize; ids.len() + 1];
        for &parent in parents.iter().filter(|&&parent| parent != NONE) {
            starts[parent as usize + 1] += 1;
        }
        let holds = starts[1..].iter().map(|&count| count > 0).collect();
        for i in 0..ids.len() {
            starts[i + 1] += starts[i];
        }
        let mut free = starts.clone();
        let mut children = vec![0u32; starts[ids.len()]];
        for (i, &parent) in parents.iter().enumerate().filter(|(_, parent)| **parent != NONE) {
            children[free[parent as usize]] = i as u32;
            free[parent as usize] += 1;
        }
        let mut depths = vec![0; ids.len()];
        let mut order: Vec<u32> = (0..ids.len() as u32).filter(|&i| outer[i as usize]).collect();
        let mut next = 0;
        while let Some(&at) = order.get(next) {
            for &child in &children[starts[at as usize]..starts[at as usize + 1]] {
                depths[child as usize] = depths[at as usize] + 1;
                order.push(child);
            }
            next += 1;
        }
        Tree { ids, known, parents, order, depths, holds }
    }
}
