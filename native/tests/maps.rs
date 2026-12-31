mod common;
#[cfg(target_os = "linux")]
use common::{ask, read};
use common::{build, tool};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::fs;
use tempfile::tempdir;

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
    let path = read(&map, json!({"op":"trace","id":"a","target":"c"}));
    assert_eq!(path["path"], json!(["a", "b", "c"]));
    let upstream = read(&map, json!({"op":"impact","id":"c","exact":true}));
    assert_eq!(upstream["distances"]["a"], 2);
    assert_eq!(upstream["edges"].as_array().unwrap().len(), 3);
    let reverse = read(&map, json!({"op":"trace","id":"c","target":"a"}));
    assert_eq!(reverse["path"], json!([]));
    let callers = read(&map, json!({"op":"neighbors","id":"b","direction":"in"}));
    assert_eq!(callers["edges"].as_array().unwrap().len(), 3)
}

#[cfg(target_os = "linux")]
#[test]
fn containers_show_and_follow_the_links_of_their_contents() {
    let dir = tempdir().unwrap();
    let node = |id: &str, kind: &str, parent: &str| {
        let mut item = json!({"id":id,"label":id,"type":kind});
        if !parent.is_empty() {
            item["parent"] = json!(parent);
        }
        item
    };
    let call = |from: &str, to: &str, evidence: &str| json!({"type":"calls","from":from,"to":to,"evidence":evidence});
    let map = build(
        dir.path(),
        json!({"version":1,"project":"nested","nodes":[
            node("src","folder",""), node("a.rs","file","src"), node("b.rs","file","src"), node("idle.rs","file","src"),
            node("a1","function","a.rs"), node("a2","function","a.rs"), node("inner","function","a2"),
            node("b1","function","b.rs"), node("tests","folder",""), node("check","function","tests")],
            "edges":[call("a1","a2","exact"), call("a1","b1","exact"), call("inner","b1","inferred"),
                call("check","a1","exact"), call("b1","b1","exact")]}),
    );
    let edges = |a: &Value| {
        let mut list: Vec<_> = a["edges"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| {
                format!(
                    "{}>{} {} {}",
                    e["from"].as_str().unwrap(),
                    e["to"].as_str().unwrap(),
                    e["count"],
                    e["evidence"].as_str().unwrap()
                )
            })
            .collect();
        list.sort();
        list
    };
    let show = |id: &str, direction: &str| read(&map, json!({"op":"focus","id":id,"direction":direction}));
    assert_eq!(edges(&show("", "both")), ["tests>src 1 exact"]);
    let folder = show("src", "both");
    assert_eq!(edges(&folder), ["a.rs>b.rs 2 inferred", "tests>a.rs 1 exact"]);
    assert_eq!(folder["idle"], 1);
    assert_eq!(folder["distances"], json!({"a.rs":0,"b.rs":0,"tests":1}));
    assert_eq!(edges(&show("src", "out")), ["a.rs>b.rs 2 inferred"]);
    let file = show("a.rs", "both");
    assert_eq!(edges(&file), ["a1>a2 1 exact", "a1>b.rs 1 exact", "a2>b.rs 1 inferred", "tests>a1 1 exact"]);
    assert_eq!(edges(&show("a.rs", "in")), ["a1>a2 1 exact", "tests>a1 1 exact"]);
    // A function with an inner function keeps its own links.
    assert_eq!(show("a2", "both")["overview"], false);

    let impact = read(&map, json!({"op":"impact","id":"b.rs"}));
    assert_eq!(impact["distances"], json!({"b.rs":0,"a1":1,"inner":1,"check":2}));
    // Links that stay inside a container do not turn it into its own caller.
    assert!(impact["edges"].as_array().unwrap().iter().all(|e| e["from"] != e["to"]));
    let trace = read(&map, json!({"op":"trace","id":"tests","target":"b.rs"}));
    assert_eq!(trace["path"], json!(["tests", "a1", "b.rs"]));
    // Every recorded link between two containers belongs to the step between them.
    let links = |exact: bool| {
        let step = read(&map, json!({"op":"trace","id":"a.rs","target":"b.rs","exact":exact}));
        let list = step["edges"].as_array().unwrap().clone();
        list.iter().map(|e| format!("{}>{} {}", e["from"], e["to"], e["evidence"])).collect::<Vec<_>>()
    };
    assert_eq!(links(false), [r#""a.rs">"b.rs" "exact""#, r#""a.rs">"b.rs" "inferred""#]);
    assert_eq!(links(true), [r#""a.rs">"b.rs" "exact""#]);
    // A route out of a container never ends inside it.
    assert_eq!(read(&map, json!({"op":"trace","id":"src","target":"b1"}))["path"], json!([]));
}

#[cfg(target_os = "linux")]
#[test]
fn a_full_map_shows_everything_that_fits_and_counts_the_rest() {
    let dir = tempdir().unwrap();
    let mut nodes = vec![json!({"id":"src","label":"src","type":"folder","group":"engine"})];
    for file in 0..10 {
        nodes.push(json!({"id":format!("f{file}"),"label":"file","type":"file","parent":"src"}));
        for i in 0..400 {
            let (id, parent) = (format!("f{file}s{i:03}"), format!("f{file}"));
            nodes.push(json!({"id":id,"label":"x".repeat(60),"type":"function","parent":parent}));
        }
    }
    nodes.push(json!({"id":"later","label":"later","type":"function","status":"planned"}));
    let call = |from: &str, to: &str, evidence: &str| json!({"type":"calls","from":from,"to":to,"evidence":evidence});
    let edges = vec![
        call("f0s000", "f0s001", "exact"),
        call("f0s000", "f0s001", "inferred"),
        call("f0s000", "f9s399", "exact"),
        call("f9s398", "f9s399", "exact"),
        call("f0s002", "f0s002", "exact"),
        call("later", "f0s000", "exact"),
    ];
    let map = build(dir.path(), json!({"version":1,"project":"wide","nodes":nodes,"edges":edges}));
    let all = read(&map, json!({"op":"full"}));
    let shown = all["nodes"].as_array().unwrap();
    assert_eq!(all["holders"], 11);
    assert_eq!(shown[0]["group"], "engine");
    let place = |id: &str| shown.iter().position(|n| n["id"] == id);
    let hidden: u64 = all["hidden"].as_object().unwrap().values().map(|n| n.as_u64().unwrap()).sum();
    assert!(shown.len() > 2000 && all.to_string().len() < 400_000);
    assert_eq!(shown.len() as u64 + hidden, 4011);
    assert_eq!((place("later"), place("f9s399")), (None, None));
    // The link to a hidden symbol ends at the file around it. Links inside that file are not drawn.
    let (from, file) = (place("f0s000").unwrap(), place("f9").unwrap());
    assert_eq!(all["links"], json!([[from, place("f0s001").unwrap(), 0, 1, 2], [from, file, 0, 0, 1]]));
    assert_eq!(all["kinds"], json!(["calls"]));

    let part = read(&map, json!({"op":"full","id":"f9"}));
    assert_eq!((part["nodes"].as_array().unwrap().len(), &part["holders"]), (400, &json!(0)));
    assert_eq!(part["nodes"][0]["parent"], Value::Null);
    assert_eq!(part["links"], json!([[398, 399, 0, 0, 1]]));
    assert_eq!(read(&map, json!({"op":"full","planned":true}))["links"].as_array().unwrap().len(), 3);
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
    let result = read(&map, json!({"op":"focus","id":"a","depth":1,"direction":"out"}));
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

#[test]
fn unreadable_input_is_explained() {
    let dir = tempdir().unwrap();
    let input = dir.path().join("input.json");
    let output = dir.path().join("map.cfn");
    for (text, reason) in [
        ("{\"version\":1,\"project\":\"p\",\"nodes\":[", "The file is not valid JSON"),
        ("damaged", "The file is not valid JSON"),
        ("{\"version\":1,\"project\":\"p\",\"nodes\":[],\"edges\":[]} more", "The file is not valid JSON"),
        (
            "{\"version\":1,\"project\":\"p\",\"nodes\":[{\"id\":\"a\",\"type\":\"function\"}],\"edges\":[]}",
            "Entry 1 of nodes",
        ),
    ] {
        fs::write(&input, text).unwrap();
        let result = tool().arg(&input).arg(&output).output().unwrap();
        let message = String::from_utf8_lossy(&result.stderr);
        assert!(!result.status.success());
        assert!(message.contains(reason), "{message}");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1, "nothing is left behind");
    }
}

#[cfg(target_os = "linux")]
#[test]
fn a_missing_symbol_differs_from_a_wrong_question() {
    let dir = tempdir().unwrap();
    let map = build(dir.path(), fixture());
    let missing = ask(&map, json!({"op":"detail","id":"gone"}));
    assert_eq!(missing["error"], "Symbol unavailable in this scope.");
    let wrong = ask(&map, json!({"op":"unknown"}));
    assert!(wrong["error"].as_str().unwrap().starts_with("Query unavailable."));
}

#[cfg(target_os = "linux")]
#[test]
fn the_structure_lists_folders_first_and_counts_everything_inside() {
    let dir = tempdir().unwrap();
    let mut nodes = vec![
        json!({"id":"root","type":"folder","label":"root"}),
        json!({"id":"z","type":"folder","label":"z","parent":"root"}),
        json!({"id":"a.rs","type":"file","label":"a.rs","parent":"root"}),
        json!({"id":"b","type":"function","label":"b","parent":"a.rs"}),
        json!({"id":"later","type":"function","label":"later","parent":"a.rs","status":"planned"}),
    ];
    for i in 0..120 {
        nodes.push(
            json!({"id":format!("z/{i:03}.rs"),"type":"file","label":format!("{i:03}.rs"),"parent":"z"}),
        );
    }
    let map = build(dir.path(), json!({"version":1,"project":"p","nodes":nodes,"edges":[]}));
    let ids = |answer: &Value| -> Vec<String> {
        answer["nodes"].as_array().unwrap().iter().map(|n| n["id"].as_str().unwrap().to_owned()).collect()
    };
    let top = read(&map, json!({"op":"structure","id":""}));
    assert_eq!(ids(&top), ["root"]);
    assert_eq!(top["inside"]["root"], json!([1, 121, 1]));
    let planned = read(&map, json!({"op":"structure","id":"","planned":true}));
    assert_eq!(planned["inside"]["root"], json!([1, 121, 2]));
    let root = read(&map, json!({"op":"structure","id":"root"}));
    assert_eq!(ids(&root), ["z", "a.rs"]);
    assert_eq!(root["inside"], json!({"z":[0, 120, 0],"a.rs":[0, 0, 1]}));
    let (mut found, mut after, mut pages) = (vec![], String::new(), 0);
    loop {
        let page = read(&map, json!({"op":"structure","id":"z","after":after}));
        found.extend(ids(&page));
        pages += 1;
        after = page["more"].as_str().unwrap_or_default().to_owned();
        if after.is_empty() {
            break;
        }
    }
    assert_eq!(pages, 3);
    assert_eq!(found, (0..120).map(|i| format!("z/{i:03}.rs")).collect::<Vec<_>>());
    assert!(ask(&map, json!({"op":"structure","id":"later"}))["error"].is_string());
}
