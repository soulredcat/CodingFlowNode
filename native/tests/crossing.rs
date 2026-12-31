#![cfg(target_os = "linux")]
mod common;
use common::{ask, build, read};
use serde_json::{Value, json};
use tempfile::tempdir;

fn project() -> Value {
    let mut nodes = vec![];
    for app in ["db", "shop"] {
        nodes.push(json!({"id":app,"label":app,"type":"folder"}));
        nodes.push(json!({"id":format!("{app}/a.ts"),"label":"a.ts","type":"file","parent":app}));
        for i in 0..80 {
            nodes.push(json!({"id":format!("{app}/a.ts::f{i:02}"),"label":"f","type":"function","parent":format!("{app}/a.ts")}));
        }
    }
    let mut edges: Vec<Value> = (0..80)
        .map(
            |i| json!({"from":format!("shop/a.ts::f{i:02}"),"to":format!("db/a.ts::f{i:02}"),"type":"calls"}),
        )
        .collect();
    edges.extend([
        json!({"from":"shop/a.ts","to":"db","type":"imports","evidence":"exact"}),
        json!({"from":"shop/a.ts::f00","to":"db/a.ts::f00","type":"calls"}),
        json!({"from":"shop/a.ts::f00","to":"shop/a.ts::f01","type":"calls"}),
    ]);
    json!({"version":1,"project":"shop","nodes":nodes,"edges":edges})
}

#[test]
fn every_link_across_a_boundary_is_listed_once() {
    let dir = tempdir().unwrap();
    let map = build(dir.path(), project());
    let cross = |query: Value| read(&map, query);
    let all = cross(json!({"op":"crossing","id":"shop","target":"db"}));
    let links = all["edges"].as_array().unwrap();
    // More than a route lists, and what the file itself imports counts as well.
    assert_eq!((links.len(), &all["partial"]), (81, &json!(false)));
    assert_eq!(links[0], json!({"from":"shop/a.ts","to":"db","type":"imports","evidence":"exact"}));
    assert_eq!((&links[1]["from"], &links[1]["to"]), (&json!("shop/a.ts::f00"), &json!("db/a.ts::f00")));
    // Nothing leads back, and a part has no boundary with what it holds.
    assert_eq!(cross(json!({"op":"crossing","id":"db","target":"shop"}))["edges"], json!([]));
    assert_eq!(cross(json!({"op":"crossing","id":"shop","target":"shop/a.ts"}))["edges"], json!([]));
    assert_eq!(
        cross(json!({"op":"crossing","id":"shop/a.ts::f07","target":"db"}))["edges"][0]["to"],
        "db/a.ts::f07"
    );
    assert_eq!(
        cross(json!({"op":"crossing","id":"shop","target":"db","exact":true}))["edges"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    // A list that does not fit says so.
    let some = cross(json!({"op":"crossing","id":"shop","target":"db","room":500}));
    assert_eq!(some["partial"], true);
    assert!((1..81).contains(&some["edges"].as_array().unwrap().len()));
    let lost = ask(&map, json!({"seq":1,"op":"crossing","id":"shop","target":"gone"}));
    assert_eq!(lost["error"], "Query unavailable. Check the scope or narrow the search.");
    let lost = ask(&map, json!({"op":"crossing","id":"shop","target":"gone"}));
    assert_eq!(lost["error"], "Symbol unavailable in this scope.");
}
