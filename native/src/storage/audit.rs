use crate::parallel::{amount, each, parts, ranges};
use anyhow::{Result, ensure};
use rusqlite::types::ValueRef;
use rusqlite::{Connection, params, params_from_iter};
use std::cmp::Ordering;
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::path::Path;

struct Table {
    name: &'static str,
    columns: &'static [&'static str],
    // The columns of each index, in its own order.
    indexes: &'static [(&'static str, &'static [usize])],
}
const TABLES: [Table; 2] = [
    Table {
        name: "edges",
        columns: &["src", "dst", "kind", "proof"],
        indexes: &[("outgoing", &[0, 2, 1, 3]), ("incoming", &[1, 2, 0, 3])],
    },
    Table {
        name: "nodes",
        columns: &["id", "label", "parent", "entry", "search"],
        indexes: &[
            ("sqlite_autoindex_nodes_1", &[0]),
            ("children", &[2, 1, 0]),
            ("entries", &[3, 1, 0]),
            ("names", &[4, 0]),
        ],
    },
];
const INDEXES: usize = 6;

enum Task {
    Structure,
    Totals,
    Nodes(i64, i64),
    Edges(i64, i64),
    Rows(usize, i64, i64),
    // One index, limited to a range of its first column.
    Index(usize, usize, Option<String>, Option<String>),
}

// The number of rows and the sum of their hashes, which do not depend on the order of reading.
#[derive(Clone, Copy, Default, PartialEq)]
struct Print(u64, u64);
type Prints = [[Print; INDEXES]; 2];

fn key(value: ValueRef<'_>) -> (u8, i64, &[u8]) {
    match value {
        ValueRef::Null => (0, 0, &[]),
        ValueRef::Integer(number) => (1, number, &[]),
        ValueRef::Text(text) => (2, 0, text),
        ValueRef::Blob(bytes) => (3, 0, bytes),
        ValueRef::Real(number) => (4, number.to_bits() as i64, &[]),
    }
}

fn hash<'a>(seed: &RandomState, rowid: i64, values: impl Iterator<Item = ValueRef<'a>>) -> u64 {
    let mut hasher = seed.build_hasher();
    hasher.write_i64(rowid);
    for value in values {
        let (kind, number, bytes) = key(value);
        hasher.write_u8(kind);
        hasher.write_i64(number);
        hasher.write_usize(bytes.len());
        hasher.write(bytes);
    }
    hasher.finish()
}

fn list(columns: &[&str]) -> String {
    columns.join(",")
}

fn rows(db: &Connection, seed: &RandomState, table: usize, from: i64, to: i64) -> Result<Prints> {
    let Table { name, columns, indexes } = &TABLES[table];
    let mut found = Prints::default();
    let sql = format!("SELECT rowid,{} FROM {name} NOT INDEXED WHERE rowid BETWEEN ? AND ?", list(columns));
    let mut query = db.prepare(&sql)?;
    let mut rows = query.query([from, to])?;
    while let Some(row) = rows.next()? {
        let rowid = row.get(0)?;
        let mut last = None;
        for (i, (_, order)) in indexes.iter().enumerate() {
            // Both indexes of the links hold the same columns, so one hash serves both.
            let sum = match last {
                Some(sum) if columns.len() == order.len() => sum,
                _ => {
                    let used = (0..columns.len()).filter(|column| order.contains(column));
                    hash(seed, rowid, used.map(|column| row.get_ref_unwrap(column + 1)))
                }
            };
            last = Some(sum);
            let print = &mut found[0][print_of(table, i)];
            *print = Print(print.0 + 1, print.1.wrapping_add(sum));
        }
    }
    Ok(found)
}

fn print_of(table: usize, index: usize) -> usize {
    TABLES[..table].iter().map(|t| t.indexes.len()).sum::<usize>() + index
}

// Read an index in its own order. Every entry has to follow the one before, and symbols it refers to must exist.
fn index(
    db: &Connection,
    seed: &RandomState,
    (table, at): (usize, usize),
    from: &Option<String>,
    to: &Option<String>,
) -> Result<Prints> {
    let Table { name, columns, indexes } = &TABLES[table];
    let (index, order) = indexes[at];
    let names: Vec<_> = order.iter().map(|&column| columns[column]).collect();
    let mut limits = vec![];
    for (sign, limit) in [(">=", from), ("<", to)] {
        if limit.is_some() {
            limits.push(format!("{}{sign}?", names[0]));
        }
    }
    let range = if limits.is_empty() { String::new() } else { format!(" WHERE {}", limits.join(" AND ")) };
    let sql = format!("SELECT rowid,{} FROM {name} INDEXED BY {index}{range}", list(&names));
    let mut query = db.prepare(&sql)?;
    let mut rows = query.query(params_from_iter(from.iter().chain(to)))?;
    let mut exists = db.prepare("SELECT 1 FROM nodes WHERE id=?")?;
    let refers = ["src", "dst", "parent"].contains(&names[0]);
    // Hash the columns in the order of the table.
    let mut slots: Vec<_> = (0..order.len()).collect();
    slots.sort_by_key(|&slot| order[slot]);
    let mut before: Vec<(u8, i64, Vec<u8>)> = vec![(0, i64::MIN, vec![]); order.len()];
    let (mut last, mut first) = (i64::MIN, true);
    let mut print = Print::default();
    while let Some(row) = rows.next()? {
        let rowid: i64 = row.get(0)?;
        let mut side = Ordering::Equal;
        for (slot, old) in before.iter_mut().enumerate() {
            let (kind, number, bytes) = key(row.get_ref_unwrap(slot + 1));
            let order = (kind, number, bytes).cmp(&(old.0, old.1, &old.2));
            if order == Ordering::Equal {
                continue;
            }
            side = side.then(order);
            if slot == 0 && refers && kind != 0 {
                ensure!(exists.exists([row.get_ref_unwrap(1)])?, "Broken references");
            }
            (old.0, old.1) = (kind, number);
            old.2.clear();
            old.2.extend_from_slice(bytes);
        }
        ensure!(first || side.then(rowid.cmp(&last)) == Ordering::Greater, "Index integrity check failed");
        // The first index of the symbols keeps their IDs unique.
        ensure!(first || order.len() > 1 || side == Ordering::Greater, "Index integrity check failed");
        (last, first) = (rowid, false);
        let sum = hash(seed, rowid, slots.iter().map(|&slot| row.get_ref_unwrap(slot + 1)));
        print = Print(print.0 + 1, print.1.wrapping_add(sum));
    }
    let mut found = Prints::default();
    found[1][print_of(table, at)] = print;
    Ok(found)
}

fn totals(db: &Connection) -> Result<()> {
    let meta = super::metadata(db)?;
    let count = |sql: &str| -> Result<i64> { Ok(db.query_row(sql, [], |r| r.get(0))?) };
    ensure!(count("SELECT count(*) FROM meta")? == 1, "Duplicate metadata");
    ensure!(
        count("SELECT count(*) FROM nodes")? == meta["nodes"].as_i64().unwrap_or(i64::MAX)
            && count("SELECT count(*) FROM edges")? == meta["edges"].as_i64().unwrap_or(i64::MAX),
        "Count mismatch"
    );
    ensure!(
        count("SELECT count(*) FROM nodes WHERE planned=1")? == meta["planned"],
        "Planned count mismatch"
    );
    ensure!(
        count(
            "WITH RECURSIVE tree(id) AS (
        SELECT id FROM nodes WHERE parent IS NULL UNION ALL
        SELECT n.id FROM nodes n JOIN tree ON n.parent=tree.id)
        SELECT count(*) FROM tree"
        )? == meta["nodes"],
        "Cyclic hierarchy"
    );
    Ok(())
}

fn perform(db: &Connection, seed: &RandomState, task: &Task) -> Result<Prints> {
    let valid = |sql: &str, from: i64, to: i64| -> Result<bool> { Ok(!db.prepare(sql)?.exists([from, to])?) };
    match task {
        // The pages, the types of all values and the free space. The other tasks compare the indexes.
        Task::Structure => {
            let check: String = db.query_row("PRAGMA quick_check(1)", [], |r| r.get(0))?;
            ensure!(check == "ok", "Index integrity check failed");
        }
        Task::Totals => totals(db)?,
        &Task::Nodes(from, to) => ensure!(
            valid(
                "SELECT 1 FROM nodes n NOT INDEXED LEFT JOIN nodes p ON p.id=n.parent
                WHERE n.rowid BETWEEN ? AND ? AND (n.id='' OR n.label='' OR n.kind='' OR n.planned NOT IN (0,1)
                OR n.entry NOT IN (0,1) OR n.planned<p.planned OR NOT json_valid(n.data)
                OR json_type(n.data)!='object' OR length(n.data)>32768) LIMIT 1",
                from,
                to
            )?,
            "Invalid node data"
        ),
        &Task::Edges(from, to) => ensure!(
            valid(
                "SELECT 1 FROM edges NOT INDEXED WHERE rowid BETWEEN ? AND ?
                AND (kind='' OR proof NOT IN ('','exact','inferred')) LIMIT 1",
                from,
                to
            )?,
            "Invalid edge data"
        ),
        &Task::Rows(table, from, to) => return rows(db, seed, table, from, to),
        Task::Index(table, at, from, to) => return index(db, seed, (*table, *at), from, to),
    }
    Ok(Prints::default())
}

// Verify a finished map on several cores. Every step first waits for its turn.
pub fn audit(path: &Path, threads: usize, turn: impl Fn() + Sync) -> Result<()> {
    let db = crate::open(path)?;
    let mut tasks = vec![Task::Structure, Task::Totals];
    for (table, Table { name, columns, indexes }) in TABLES.iter().enumerate() {
        let spans = ranges(&db, name, parts(amount(&db, name)?, threads))?;
        for (at, (_, order)) in indexes.iter().enumerate() {
            let mut limits = vec![];
            if *name == "edges" {
                // Rows spread over the whole table show where the values of the first column lie.
                let sql = format!("SELECT {} FROM edges WHERE rowid>=? LIMIT 1", columns[order[0]]);
                for (from, _) in spans.iter().skip(1) {
                    limits.push(db.query_row(&sql, params![from], |r| r.get::<_, String>(0))?);
                }
                limits.sort();
                limits.dedup();
            }
            let mut from = None;
            for to in limits {
                tasks.push(Task::Index(table, at, from, Some(to.clone())));
                from = Some(to);
            }
            tasks.push(Task::Index(table, at, from, None));
        }
        for (from, to) in spans {
            tasks.push(Task::Rows(table, from, to));
            tasks.push(if *name == "edges" { Task::Edges(from, to) } else { Task::Nodes(from, to) });
        }
    }
    let seed = RandomState::new();
    let mut total = Prints::default();
    let work = |db: &Connection, task: &Task| {
        turn();
        perform(db, &seed, task)
    };
    for found in each(path, threads, &tasks, work)? {
        for (total, found) in total.as_flattened_mut().iter_mut().zip(found.as_flattened()) {
            *total = Print(total.0 + found.0, total.1.wrapping_add(found.1));
        }
    }
    ensure!(total[0] == total[1], "Index integrity check failed");
    Ok(())
}
