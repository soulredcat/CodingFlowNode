use super::links::{Clock, PROOFS, bundle, proof, rank, wanted};
use super::query::{Answer, Query, enclosing, get, linked};
use super::tree::{self, NONE, Tree};
use crate::parallel::{cores, parts, spread};
use anyhow::Result;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const SYMBOLS: usize = 50_000;
// More links than an overview can ever draw. The largest ones are kept.
const LINKS: usize = 100_000;
// Stop well before the reader gives up on a query, so a huge map still gets an answer.
const BUDGET: Duration = Duration::from_millis(2800);

type Ends = (String, String, String);
type Counts = [usize; 3];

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

// The links of a part, seen from its direct children. Links that leave the part move up to the widest symbol that
// does not hold the part as well.
fn outward(
    db: &Connection,
    q: &Query,
    clock: &Clock,
    tree: &Tree,
    tops: &[u32],
) -> Result<(Vec<(Ends, Counts)>, bool)> {
    let own = tree.ids.len() as u32;
    let mut above = HashSet::new();
    let mut at = Some(q.id.clone());
    while let Some(id) = at {
        at = db
            .query_row("SELECT parent FROM nodes WHERE id=?1", [&id], |row| row.get(0))
            .optional()?
            .flatten();
        above.insert(id);
    }
    let top = |id: &str| if id == q.id { Some(own) } else { Some(tops[tree.known.get(id)? as usize]) };
    let name = |top: u32| if top == own { q.id.as_str() } else { tree.ids[top as usize] };
    let partial = AtomicBool::new(false);
    let sources: Vec<&str> =
        std::iter::once(q.id.as_str()).chain(tree.order.iter().map(|&at| tree.ids[at as usize])).collect();
    let size = sources.len().div_ceil(parts(sources.len() * 8, cores())).max(1);
    let tasks: Vec<_> = sources.chunks(size).collect();
    let results = spread(db, &tasks, |db, ids| {
        let mut parents = db.prepare("SELECT parent FROM nodes WHERE id=?1")?;
        let mut parent = |id: &str| -> Result<Option<String>> {
            Ok(parents.query_row([id], |row| row.get(0)).optional()?.flatten())
        };
        let mut bundles: HashMap<Ends, Counts> = HashMap::new();
        let mut lifted: HashMap<String, String> = HashMap::new();
        for (here, there, index) in [("src", "dst", "outgoing"), ("dst", "src", "incoming")] {
            let leaving = here == "src";
            if !leaving && q.direction == "out" {
                break;
            }
            let mut links = db.prepare(&format!(
                "SELECT e.kind, e.proof, n.id, n.parent FROM edges e INDEXED BY {index}
                CROSS JOIN nodes n ON n.id=e.{there} WHERE e.{here}=?2 AND n.planned<=?1"
            ))?;
            let mut scanned = 0;
            for id in *ids {
                let own = top(id).unwrap_or(NONE);
                let mut rows = links.query(params![q.planned, id])?;
                while let Some(row) = rows.next()? {
                    scanned += 1;
                    if scanned % 1024 == 0 && clock.late()? {
                        partial.store(true, Ordering::Relaxed);
                        return Ok(bundles);
                    }
                    let (kind, evidence) = (row.get_ref(0)?.as_str()?, row.get_ref(1)?.as_str()?);
                    if !wanted(q, kind, evidence) {
                        continue;
                    }
                    let other = row.get_ref(2)?.as_str()?;
                    let end = if let Some(end) = top(other) {
                        // The first pass already counted links between two symbols of this part.
                        if !leaving || end == own {
                            continue;
                        }
                        name(end).to_owned()
                    } else if leaving && q.direction == "in" {
                        continue;
                    } else if let Some(known) = lifted.get(other) {
                        known.clone()
                    } else {
                        let mut widest = other.to_owned();
                        let mut next: Option<String> = row.get(3)?;
                        while let Some(id) = next.filter(|id| !above.contains(id)) {
                            next = parent(&id)?;
                            widest = id;
                        }
                        lifted.insert(other.to_owned(), widest.clone());
                        widest
                    };
                    let own = name(own).to_owned();
                    let (from, to) = if leaving { (own, end) } else { (end, own) };
                    bundles.entry((from, to, kind.to_owned())).or_default()[rank(evidence)] += 1;
                }
            }
        }
        Ok(bundles)
    })?;
    let mut total: HashMap<Ends, Counts> = HashMap::new();
    for (ends, counts) in results.into_iter().flatten() {
        let sum = total.entry(ends).or_default();
        sum.iter_mut().zip(counts).for_each(|(sum, count)| *sum += count);
    }
    Ok((total.into_iter().collect(), partial.into_inner()))
}

// Show what a project, folder, file or class holds. Links of everything inside move up to its direct
// children.
pub fn overview(db: &Connection, q: &Query) -> Result<Answer> {
    let clock = Clock(Instant::now() + BUDGET);
    let symbols = tree::load(db, &q.id, q.planned)?;
    let tree = Tree::new(&symbols);
    let mut tops = vec![NONE; tree.ids.len()];
    for &at in &tree.order {
        let parent = tree.parents[at as usize];
        tops[at as usize] = if parent == NONE { at } else { tops[parent as usize] };
    }
    let (mut order, mut partial) = if q.id.is_empty() {
        let found = bundle(db, q, &clock, (&tree.known, &tops), None, LINKS)?;
        let name = |at: u32| tree.ids[at as usize].to_owned();
        let list = found.list.iter();
        let ends = list.map(|b| ((name(b.from), name(b.to), found.kinds[b.kind as usize].clone()), b.counts));
        (ends.collect(), found.partial)
    } else {
        outward(db, q, &clock, &tree, &tops)?
    };
    partial |= symbols.missing > 0;

    let count = |counts: &Counts| counts.iter().sum::<usize>();
    order.sort_by(|(a, x), (b, y)| count(y).cmp(&count(x)).then_with(|| a.cmp(b)));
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
        a.distances.insert(id.into(), usize::from(id != q.id && tree.known.get(id).is_none()));
        a.nodes.push(item);
        Ok(true)
    };
    for ((from, to, kind), counts) in order {
        if a.edges.len() >= 240 || !add(&mut a, &from)? || !add(&mut a, &to)? {
            partial = true;
            break;
        }
        let evidence = PROOFS[proof(&counts)];
        a.edges.push(json!({"id":json!([from, to, kind]).to_string(),"from":from,"to":to,"type":kind,
            "evidence":evidence,"label":"","count":count(&counts)}));
    }

    // Children without links still count. They are only listed when there is nothing else to draw.
    let outer = tree.order.iter().filter(|&&at| tree.depths[at as usize] == 0);
    let mut quiet: Vec<&str> =
        outer.map(|&at| tree.ids[at as usize]).filter(|&id| !a.distances.contains_key(id)).collect();
    quiet.sort();
    a.idle = quiet.len();
    if a.edges.is_empty() {
        for id in quiet {
            if a.nodes.len() == 40 || !add(&mut a, id)? {
                break;
            }
        }
    }
    a.partial = partial;
    a.areas = enclosing(db, &a.nodes, q.planned)?;
    Ok(a)
}
