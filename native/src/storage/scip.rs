use super::import::{edge, node};
use anyhow::{Result, ensure};
use protobuf::Message;
use rusqlite::Connection;
use scip::types::{Index, Occurrence};
use serde_json::{Value, json};
use std::{collections::HashSet, fs::File};

fn key(file: &str, symbol: &str) -> String {
    if symbol.starts_with("local ") { format!("local:{file}:{symbol}") } else { format!("symbol:{symbol}") }
}

#[allow(deprecated)]
fn line(o: &Occurrence) -> Option<u32> {
    let n = if o.has_single_line_range() {
        o.single_line_range().line
    } else if o.has_multi_line_range() {
        o.multi_line_range().start_line
    } else {
        *o.range.first()?
    };
    u32::try_from(n).ok()?.checked_add(1)
}

pub fn load(db: &Connection, mut file: File) -> Result<Value> {
    ensure!(file.metadata()?.len() <= 256 * 1024 * 1024, "SCIP input exceeds 256 MiB");
    let index = Index::parse_from_reader(&mut file)?;
    ensure!(!index.documents.is_empty(), "No indexed documents");
    let mut known = HashSet::new();
    for doc in &index.documents {
        let file = &doc.relative_path;
        let mut parent = None;
        let mut path = String::new();
        let mut parts = file.split('/').peekable();
        while let Some(part) = parts.next() {
            ensure!(!matches!(part, "" | "." | ".."), "Invalid document path");
            if !path.is_empty() {
                path.push('/')
            }
            path.push_str(part);
            let id = format!("path:{path}");
            if known.insert(id.clone()) {
                let kind = if parts.peek().is_some() { "folder" } else { "file" };
                let mut item = json!({"id":id,"label":part,"type":kind,"file":path});
                if let Some(p) = parent {
                    item["parent"] = Value::String(p);
                }
                node(db, item)?;
            }
            parent = Some(id);
        }
        let locations: std::collections::HashMap<_, _> = doc
            .occurrences
            .iter()
            .filter(|o| o.symbol_roles & 1 != 0)
            .filter_map(|o| line(o).map(|l| (&o.symbol, l)))
            .collect();
        for sym in &doc.symbols {
            if sym.symbol.is_empty() {
                continue;
            }
            let id = key(file, &sym.symbol);
            if !known.insert(id.clone()) {
                continue;
            }
            let label = if sym.display_name.is_empty() { &sym.symbol } else { &sym.display_name };
            let kind = match sym.kind.value() {
                17 | 26 | 66 | 68 | 69 | 76 => "function",
                7 | 21 | 49 => "class",
                _ => "symbol",
            };
            let mut item = json!({"id":id,"label":label,"type":kind,"file":file,"parent":parent});
            if let Some(l) = locations.get(&sym.symbol) {
                item["line"] = json!(l);
            }
            node(db, item)?;
        }
    }
    for doc in &index.documents {
        for o in &doc.occurrences {
            if o.symbol.is_empty() || o.symbol_roles & 1 != 0 {
                continue;
            }
            let id = key(&doc.relative_path, &o.symbol);
            if known.insert(id.clone()) {
                node(db, json!({"id":id,"type":"external","label":o.symbol}))?;
            }
            let kind = if o.symbol_roles & 2 != 0 { "imports" } else { "references" };
            edge(
                db,
                json!({"from":format!("path:{}",doc.relative_path),"to":id,"type":kind,"evidence":"exact"}),
            )?;
        }
    }
    Ok(json!({"project":"SCIP index","producer":"SCIP","version":1,
        "coverage":{"references":"partial","imports":"partial","calls":"partial"}}))
}
