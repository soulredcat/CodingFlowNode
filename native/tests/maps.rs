use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    fs,
    io::Write,
    path::Path,
    process::{Command, Stdio},
};
use tempfile::tempdir;

fn tool() -> Command {
    Command::new(env!("CARGO_BIN_EXE_cfn-pack"))
}
fn build(dir: &Path, data: Value) -> std::path::PathBuf {
    let input = dir.join("input.json");
    fs::write(&input, data.to_string()).unwrap();
    let output = dir.join("portable.cfn");
    let result = tool().arg(input).arg(&output).output().unwrap();
    assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
    output
}
fn fixture() -> Value {
    json!({"version":1,"project":"test","coverage":{"calls":"full"},
        "nodes":[{"id":"a","type":"function","label":"entry","tags":["entry"]},
        {"id":"b","type":"function","label":"work","parent":"file"},
        {"id":"c","type":"function","label":"work"},
        {"id":"file","type":"file","label":"module.rs"}],
        "edges":[{"type":"calls","from":"a","to":"b","evidence":"inferred"},
                 {"type":"calls","from":"a","to":"b","evidence":"exact"},
                 {"type":"calls","from":"b","to":"c","evidence":"exact"},
                 {"type":"calls","from":"c","to":"b","evidence":"exact"}]})
}
#[cfg(target_os = "linux")]
fn read(path: &Path, query: Value) -> Value {
    let mut p = tool().arg("read").arg(path).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    writeln!(p.stdin.take().unwrap(), "{}", json!({"seq":1,"query":query})).unwrap();
    let result = p.wait_with_output().unwrap();
    assert!(result.status.success());
    String::from_utf8(result.stdout)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str::<Value>(l).unwrap())
        .find(|v| v["seq"] == 1)
        .unwrap()["result"]
        .clone()
}

#[test]
fn portable_snapshot_survives_rename_and_refuses_overwrite() {
    let temp = tempdir().unwrap();
    let other = tempdir().unwrap();
    let p = build(temp.path(), fixture());
    let moved = other.path().join("Δ code map");
    fs::rename(&p, &moved).unwrap();
    let original = fs::read(&moved).unwrap();
    assert!(tool().arg("check").arg(&moved).status().unwrap().success());
    assert!(!tool().arg(temp.path().join("input.json")).arg(&moved).status().unwrap().success());
    assert_eq!(fs::read(moved).unwrap(), original);
    assert_eq!(fs::read_dir(other.path()).unwrap().count(), 1)
}

#[test]
fn invalid_hierarchy_never_publishes_output() {
    let dir = tempdir().unwrap();
    let output = dir.path().join("never.cfn");
    for (key, value) in [("parent", "a"), ("id", "b"), ("id", "")] {
        let mut input = fixture();
        input["nodes"][0][key] = json!(value);
        let path = dir.path().join("map.json");
        fs::write(&path, input.to_string()).unwrap();
        assert!(!tool().arg(&path).arg(&output).status().unwrap().success());
        assert!(!output.exists());
    }
}

#[test]
fn unbounded_hierarchy_propagates_planned_status() {
    let temp = tempdir().unwrap();
    let mut nodes = vec![json!({"type":"folder","id":"0","label":"root","status":"planned"})];
    for i in 1..5000 {
        nodes.push(json!({"type":"folder","label":"nested","id":i.to_string(),"parent":(i-1).to_string()}));
    }
    nodes.reverse();
    let path = build(temp.path(), json!({"version":1,"project":"deep","nodes":nodes,"edges":[]}));
    let db = Connection::open(path).unwrap();
    let total: i64 = db.query_row("SELECT sum(planned) FROM nodes", [], |r| r.get(0)).unwrap();
    assert_eq!(total, 5000)
}

#[test]
fn dangling_edges_reduce_coverage() {
    let temp = tempdir().unwrap();
    let mut data = fixture();
    data["edges"][0]["to"] = json!("missing");
    let map = build(temp.path(), data);
    let output = tool().arg("check").arg(map).output().unwrap();
    let info: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(info["coverage"]["calls"], "partial");
    assert_eq!(info["droppedEdges"], 1)
}

#[test]
fn foreign_schema_sidecars_and_modified_counts_are_rejected() {
    let temp = tempdir().unwrap();
    let map = build(temp.path(), fixture());
    for suffix in ["-shm", "-wal", "-journal"] {
        let path = temp.path().join(format!("portable.cfn{suffix}"));
        fs::write(&path, "test").unwrap();
        assert!(!tool().arg("check").arg(&map).status().unwrap().success());
        assert_eq!(fs::read_to_string(&path).unwrap(), "test");
        fs::remove_file(path).unwrap()
    }
    let db = Connection::open(&map).unwrap();
    db.execute_batch("DELETE FROM edges").unwrap();
    assert!(!tool().arg("check").arg(&map).status().unwrap().success());
    db.execute_batch("CREATE VIEW foreign_view AS SELECT 1").unwrap();
    assert!(!tool().arg("check").arg(&map).status().unwrap().success())
}

#[cfg(target_os = "linux")]
#[test]
fn typed_paths_preserve_direction_evidence_and_multiplicity() {
    let temp = tempdir().unwrap();
    let map = build(temp.path(), fixture());
    let path = read(&map, json!({"op":"walk","id":"a","target":"c","depth":3,"direction":"out"}));
    assert_eq!(path["path"], json!(["a", "b", "c"]));
    let upstream = read(&map, json!({"op":"walk","id":"c","depth":3,"direction":"in","exact":true}));
    assert_eq!(upstream["distances"]["a"], 2);
    assert_eq!(upstream["edges"].as_array().unwrap().len(), 3);
    let reverse = read(&map, json!({"op":"walk","id":"c","target":"a","depth":3,"direction":"out"}));
    assert_eq!(reverse["path"], json!([]));
    let callers = read(&map, json!({"op":"neighbors","id":"b","direction":"in"}));
    assert_eq!(callers["edges"].as_array().unwrap().len(), 3)
}

#[cfg(target_os = "linux")]
#[test]
fn walks_include_named_groups_and_every_enclosing_level() {
    let dir = tempdir().unwrap();
    let mut data = fixture();
    let nodes = data["nodes"].as_array_mut().unwrap();
    nodes[3]["parent"] = json!("level299");
    for i in 0..300 {
        let mut level = json!({"id":format!("level{i}"),"label":"nested","type":"folder"});
        if i > 0 {
            level["parent"] = json!(format!("level{}", i - 1));
        }
        nodes.push(level);
    }
    nodes[4]["group"] = json!("engine/cache/rows");
    nodes[1]["group"] = json!("db");
    let map = build(dir.path(), data.clone());
    let result = read(&map, json!({"op":"walk","id":"a","depth":1,"direction":"out"}));
    let areas = result["areas"].as_array().unwrap();
    assert_eq!(areas.len(), 301);
    assert_eq!(result["nodes"][1]["group"], "db");
    assert_eq!(areas[0]["id"], "file");
    assert_eq!(areas[300]["group"], "engine/cache/rows");
    for path in ["", "engine//cache", "/db", " "] {
        data["nodes"][0]["group"] = json!(path);
        let input = dir.path().join("bad.json");
        fs::write(&input, data.to_string()).unwrap();
        assert!(!tool().arg(input).arg(dir.path().join("bad.cfn")).status().unwrap().success());
    }
}

#[cfg(target_os = "linux")]
#[test]
fn pagination_keeps_duplicate_labels_distinct() {
    let dir = tempdir().unwrap();
    let nodes: Vec<_> =
        (0..101).map(|i| json!({"id":i.to_string(),"label":"same","type":"function"})).collect();
    let map = build(dir.path(), json!({"project":"paged","version":1,"nodes":nodes,"edges":[]}));
    let mut cursor = json!("");
    let mut seen = std::collections::HashSet::new();
    loop {
        let page = read(&map, json!({"op":"children","after":cursor}));
        for item in page["nodes"].as_array().unwrap() {
            assert!(seen.insert(item["id"].to_string()))
        }
        cursor = page["more"].clone();
        if cursor == "" {
            break;
        }
    }
    assert_eq!(seen.len(), 101)
}

#[test]
fn scip_references_do_not_create_calls() {
    use protobuf::Message;
    use scip::types::{Document, Index, Occurrence};
    let dir = tempdir().unwrap();
    let mut index = Index::new();
    let mut doc = Document::new();
    doc.relative_path = "src/lib.rs".into();
    let mut reference = Occurrence::new();
    reference.symbol = "test symbol".into();
    doc.occurrences.push(reference);
    index.documents.push(doc);
    let input = dir.path().join("symbols.scip");
    fs::write(&input, index.write_to_bytes().unwrap()).unwrap();
    let output = tool().arg(input).arg(dir.path().join("test.cfn")).output().unwrap();
    let meta: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(meta["kinds"], json!(["references"]));
    assert_eq!(meta["coverage"]["calls"], "partial")
}
