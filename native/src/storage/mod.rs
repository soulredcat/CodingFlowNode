pub mod import;
pub mod scip;

use crate::format::{INDEXES, TABLES, audit};
use crate::parallel::cores;
use anyhow::{Result, ensure};
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;

pub fn folder(path: &Path) -> &Path {
    path.parent().filter(|v| !v.as_os_str().is_empty()).unwrap_or(Path::new("."))
}

pub fn publish(path: &Path, load: impl FnOnce(&Connection) -> Result<Value>) -> Result<()> {
    ensure!(!path.try_exists()?, "Output already exists. Pick a new name.");
    crate::companions(path)?;
    let temp = tempfile::NamedTempFile::new_in(folder(path))?;
    let mut db = Connection::open(temp.path())?;
    db.execute_batch(
        "PRAGMA journal_mode=DELETE; PRAGMA foreign_keys=OFF;
        PRAGMA cache_size=-65536; PRAGMA application_id=1128681028; PRAGMA user_version=1;",
    )?;
    let tx = db.transaction()?;
    tx.execute_batch(TABLES)?;
    let mut info = load(&tx)?;
    // Sort the indexes on every core. SQLite itself uses eight at most.
    tx.execute_batch(&format!("PRAGMA threads={}", cores()))?;
    tx.execute_batch(INDEXES)?;
    let missing = tx.execute(
        "UPDATE nodes SET parent=NULL WHERE parent IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM nodes p WHERE p.id=nodes.parent)",
        [],
    )?;
    tx.execute_batch(
        "WITH RECURSIVE tree(id) AS (
        SELECT id FROM nodes WHERE planned=1 UNION
        SELECT n.id FROM nodes n JOIN tree ON n.parent=tree.id)
        UPDATE nodes SET planned=1 WHERE id IN tree;",
    )?;
    // Look up every symbol once instead of once for each link.
    tx.execute_batch("CREATE TEMP TABLE lost(id TEXT PRIMARY KEY) WITHOUT ROWID")?;
    let mut lost = 0;
    for (end, index) in [("src", "outgoing"), ("dst", "incoming")] {
        lost += tx.execute(
            &format!(
                "INSERT OR IGNORE INTO lost SELECT id FROM (SELECT DISTINCT {end} AS id FROM edges INDEXED BY {index}) e
                WHERE NOT EXISTS(SELECT 1 FROM nodes n WHERE n.id=e.id)"
            ),
            [],
        )?;
    }
    let mut dropped = 0;
    if lost > 0 {
        let broken = "(src IN (SELECT id FROM lost) OR dst IN (SELECT id FROM lost))";
        let mut kinds = tx.prepare(&format!("SELECT DISTINCT kind FROM edges WHERE {broken}"))?;
        for kind in kinds.query_map([], |r| r.get::<_, String>(0))? {
            info["coverage"][&kind?] = json!("partial");
        }
        dropped = tx.execute(&format!("DELETE FROM edges WHERE {broken}"), [])?;
    }
    for (key, sql) in [
        ("nodes", "SELECT count(*) FROM nodes"),
        ("edges", "SELECT count(*) FROM edges"),
        ("planned", "SELECT count(*) FROM nodes WHERE planned=1"),
    ] {
        info[key] = json!(tx.query_row(sql, [], |r| r.get::<_, i64>(0))?);
    }
    let kinds = tx
        .prepare("SELECT DISTINCT kind FROM edges ORDER BY kind LIMIT 128")?
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    info["kinds"] = json!(kinds);
    info["missingParents"] = json!(missing);
    info["droppedEdges"] = json!(dropped);
    info["mapId"] = json!(Uuid::new_v4().to_string());
    info["revision"] = json!(Uuid::new_v4().to_string());
    info["final"] = json!(true);
    tx.execute("INSERT INTO meta VALUES(?)", [info.to_string()])?;
    tx.commit()?;
    db.close().map_err(|(_, e)| e)?;
    audit(temp.path(), cores(), || ())?;
    temp.as_file().sync_all()?;
    crate::companions(path)?;
    temp.persist_noclobber(path)?;
    println!("{info}");
    Ok(())
}

pub fn generate(db: &Connection, n: usize, e: usize) -> Result<Value> {
    let mut node = db.prepare("INSERT INTO nodes VALUES(?,?,'function',NULL,0,?,?, '{}')")?;
    let mut edge = db.prepare("INSERT INTO edges VALUES(?,?,'calls','exact','')")?;
    for i in 0..n {
        let label = format!("function_{i}");
        node.execute(params![i.to_string(), label, i == 0, label])?;
    }
    for i in 0..e {
        let src = i % n;
        let dst = if i % 10 == 0 { 0 } else { (src + 1 + i / n) % n };
        edge.execute([src.to_string(), dst.to_string()])?;
    }
    Ok(json!({"project":"Synthetic map","version":1,"coverage":{"calls":"full"}}))
}
