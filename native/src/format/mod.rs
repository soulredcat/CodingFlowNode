// What a map file looks like. The packer writes this format, and the reader checks it.
mod audit;

pub use audit::audit;

use anyhow::{Result, ensure};
use rusqlite::Connection;
use serde_json::Value;

pub const TABLES: &str = "
CREATE TABLE meta(data TEXT NOT NULL) STRICT;
CREATE TABLE nodes(
 id TEXT PRIMARY KEY NOT NULL,
 label TEXT NOT NULL,
 kind TEXT NOT NULL,
 parent TEXT REFERENCES nodes(id),
 planned INTEGER NOT NULL,
 entry INTEGER NOT NULL,
 search TEXT NOT NULL,
 data TEXT NOT NULL
) STRICT;
CREATE TABLE edges(
 src TEXT NOT NULL REFERENCES nodes(id),
 dst TEXT NOT NULL REFERENCES nodes(id),
 kind TEXT NOT NULL,
 proof TEXT NOT NULL,
 label TEXT NOT NULL
) STRICT;";
pub const INDEXES: &str = "
CREATE INDEX children ON nodes(parent,label,id);
CREATE INDEX names ON nodes(search,id);
CREATE INDEX entries ON nodes(entry,label,id);
CREATE INDEX outgoing ON edges(src,kind,dst,proof);
CREATE INDEX incoming ON edges(dst,kind,src,proof);";

fn schema(db: &Connection) -> Result<Vec<String>> {
    let mut s = db.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name")?;
    Ok(s.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?)
}

pub fn verify(db: &Connection) -> Result<()> {
    let reference = Connection::open_in_memory()?;
    reference.execute_batch(TABLES)?;
    reference.execute_batch(INDEXES)?;
    ensure!(schema(db)? == schema(&reference)?, "Unsupported map schema");
    let meta = metadata(db)?;
    ensure!(
        meta["final"] == true
            && meta["version"] == 1
            && meta["project"].is_string()
            && meta["revision"].is_string()
            && meta["mapId"].is_string()
            && ["nodes", "edges", "planned", "droppedEdges", "missingParents"]
                .iter()
                .all(|key| meta[key].is_u64())
            && ["generated_at", "producer", "commit"]
                .iter()
                .all(|key| meta.get(key).is_none_or(Value::is_string))
            && meta["kinds"].as_array().is_some_and(|xs| xs.iter().all(Value::is_string))
            && meta["coverage"]
                .as_object()
                .is_some_and(|m| m.values().all(|v| v == "full" || v == "partial")),
        "Map is incomplete"
    );
    Ok(())
}

pub fn metadata(db: &Connection) -> Result<Value> {
    let text: String = db.query_row("SELECT data FROM meta", [], |r| r.get(0))?;
    ensure!(text.len() <= 65536, "Metadata is too large");
    Ok(serde_json::from_str(&text)?)
}
