use super::query::{Answer, FIELDS, Query, get, node};
use anyhow::Result;
use rusqlite::{Connection, params};

// Folders come first, then files, then everything else.
const RANK: &str = "CASE WHEN n.kind IN ('folder','directory','package','app','module','workspace') THEN 0
    WHEN n.kind='file' THEN 1 ELSE 2 END";
const PAGE: usize = 50;

// What is directly inside one symbol, with the folders, files and other symbols that each part holds.
pub fn structure(db: &Connection, q: &Query) -> Result<Answer> {
    if !q.id.is_empty() {
        get(db, &q.id, q.planned)?;
    }
    let mut answer = Answer::default();
    let mut cursor =
        if q.after.is_empty() { (-1, String::new(), String::new()) } else { serde_json::from_str(&q.after)? };
    let sql = format!(
        "SELECT {FIELDS}, {RANK} AS rank FROM nodes n
        WHERE n.parent IS nullif(?2,'') AND n.planned<=?1 AND (rank,n.label,n.id)>(?3,?4,?5)
        ORDER BY rank,n.label,n.id LIMIT {}",
        PAGE + 1
    );
    let mut stmt = db.prepare_cached(&sql)?;
    let mut rows = stmt.query(params![q.planned, q.id, cursor.0, cursor.1, cursor.2])?;
    let mut size = 0;
    while let Some(row) = rows.next()? {
        if answer.nodes.len() == PAGE || size > q.space() {
            answer.more = serde_json::to_string(&cursor)?;
            break;
        }
        let mut item = node(row)?;
        item.as_object_mut().unwrap().remove("signature");
        size += item.to_string().len();
        cursor = (row.get("rank")?, row.get("label")?, row.get("id")?);
        answer.nodes.push(item);
    }
    let sql = format!(
        "WITH RECURSIVE inside(id) AS (
            SELECT id FROM nodes WHERE parent=?2 AND planned<=?1
            UNION
            SELECT c.id FROM inside i CROSS JOIN nodes c INDEXED BY children ON c.parent=i.id WHERE c.planned<=?1)
        SELECT {RANK} AS rank, count(*) FROM inside i CROSS JOIN nodes n ON n.id=i.id GROUP BY rank"
    );
    let mut stmt = db.prepare_cached(&sql)?;
    for item in answer.nodes.iter().filter(|item| item["children"] == true) {
        let id = item["id"].as_str().unwrap_or_default();
        let mut counts = [0; 3];
        let mut rows = stmt.query(params![q.planned, id])?;
        while let Some(row) = rows.next()? {
            let (rank, count): (i64, i64) = (row.get(0)?, row.get(1)?);
            counts[rank as usize] = count as usize;
        }
        answer.inside.insert(id.to_owned(), counts);
    }
    Ok(answer)
}
