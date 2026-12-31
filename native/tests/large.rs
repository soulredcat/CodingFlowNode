#![cfg(target_os = "linux")]
mod common;
use common::{build, read};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use tempfile::tempdir;

const FOLDERS: usize = 10;
const FILES: usize = 300;
const FUNCTIONS: usize = 90_000;

fn file_of(function: usize) -> usize {
    function % FILES
}
// Links stay few enough between files to be listed completely.
fn links() -> impl Iterator<Item = (usize, usize)> {
    (0..70_000).map(|i| {
        let from = i * 31 % FUNCTIONS;
        (from, (file_of(from) * 7 + i % 5) % FILES + FILES * (i * 17 % 300))
    })
}

// Threads share the work on a project of this size, and the counts must still be exact.
#[test]
fn a_large_project_is_counted_exactly() {
    let dir = tempdir().unwrap();
    let mut nodes = vec![];
    // Contents come before the parts that hold them, so their order in the file does not matter.
    for i in 0..FUNCTIONS {
        let parent = format!("file{}", file_of(i));
        nodes.push(json!({"id":format!("f{i}"),"label":format!("f{i}"),"type":"function","parent":parent}));
    }
    for i in 0..FILES {
        let parent = format!("dir{}", i % FOLDERS);
        nodes.push(json!({"id":format!("file{i}"),"label":"file","type":"file","parent":parent}));
    }
    for i in 0..FOLDERS {
        nodes.push(json!({"id":format!("dir{i}"),"label":"dir","type":"folder"}));
    }
    let edges: Vec<_> = links()
        .map(|(from, to)| {
            json!({"from":format!("f{from}"),"to":format!("f{to}"),"type":"calls","evidence":"exact"})
        })
        .collect();
    let map = build(dir.path(), json!({"version":1,"project":"wide","nodes":nodes,"edges":edges}));

    let all = read(&map, json!({"op":"full"}));
    let shown: Vec<&str> =
        all["nodes"].as_array().unwrap().iter().map(|n| n["id"].as_str().unwrap()).collect();
    assert_eq!((shown.len(), &all["holders"], &all["partial"]), (3000, &json!(310), &json!(false)));
    let known: HashSet<&str> = shown.iter().copied().collect();
    let place = |function: usize| {
        let id = format!("f{function}");
        if known.contains(id.as_str()) { id } else { format!("file{}", file_of(function)) }
    };
    let mut expected: HashMap<(String, String), u64> = HashMap::new();
    for (from, to) in links() {
        if place(from) != place(to) {
            *expected.entry((place(from), place(to))).or_default() += 1;
        }
    }
    let number = |link: &Value, at: usize| link[at].as_u64().unwrap();
    let name = |link: &Value, at: usize| shown[number(link, at) as usize].to_owned();
    let found: HashMap<_, _> = all["links"]
        .as_array()
        .unwrap()
        .iter()
        .map(|link| ((name(link, 0), name(link, 1)), number(link, 4)))
        .collect();
    assert!(expected.len() > 1500);
    assert_eq!(found, expected);
    let hidden: u64 = all["hidden"].as_object().unwrap().values().map(|n| n.as_u64().unwrap()).sum();
    assert_eq!(hidden, (FUNCTIONS + 310 - 3000) as u64);

    let mut expected: HashMap<(String, String), u64> = HashMap::new();
    for (from, to) in links() {
        let [from, to] = [from, to].map(|function| format!("dir{}", file_of(function) % FOLDERS));
        if from != to {
            *expected.entry((from, to)).or_default() += 1;
        }
    }
    let overview = read(&map, json!({"op":"focus","id":"","direction":"both"}));
    let text = |edge: &Value, key: &str| edge[key].as_str().unwrap().to_owned();
    let edges = overview["edges"].as_array().unwrap().iter();
    let found: HashMap<_, _> =
        edges.map(|e| ((text(e, "from"), text(e, "to")), e["count"].as_u64().unwrap())).collect();
    assert_eq!((found, &overview["partial"]), (expected, &json!(false)));

    // One folder on its own counts its links to the others.
    let part = read(&map, json!({"op":"focus","id":"dir3","direction":"out"}));
    let leaving = links().filter(|(from, _)| file_of(*from) % FOLDERS == 3);
    let inside = |file: usize| file % FOLDERS == 3;
    let expected =
        leaving.filter(|(from, to)| !(inside(file_of(*to)) && file_of(*from) == file_of(*to))).count() as u64;
    let found: u64 = part["edges"].as_array().unwrap().iter().map(|e| e["count"].as_u64().unwrap()).sum();
    assert_eq!((found, &part["partial"]), (expected, &json!(false)));
}
