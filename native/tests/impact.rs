#![cfg(target_os = "linux")]
mod common;
use common::{build, read};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use tempfile::tempdir;

type Pairs = Vec<(usize, usize)>;
const SYMBOLS: usize = 1400;

// Many callers at many distances, with cycles, repeated links and symbols that call themselves.
fn links() -> Pairs {
    let mut links: Pairs = (1..SYMBOLS).map(|i| (i, i - 1 - (i * 7 % 13).min(i - 1))).collect();
    links.extend((0..900).map(|i| (i * 31 % SYMBOLS, i * 17 % SYMBOLS)));
    links.extend([(0, 5), (3, 3), (3, 3), (0, 0)]);
    links
}
fn project(symbols: usize, links: &Pairs) -> Value {
    let node = |i: usize| json!({"id":format!("f{i}"),"label":format!("f{i}()"),"type":"function"});
    let link = |&(from, to): &(usize, usize)| json!({"from":format!("f{from}"),"to":format!("f{to}"),"type":"calls"});
    json!({"version":1,"project":"calls","nodes":(0..symbols).map(node).collect::<Vec<_>>(),
        "edges":links.iter().map(link).collect::<Vec<_>>()})
}

// The callers in the expected order, found by a plain search.
fn upstream(links: &Pairs, limit: usize) -> Vec<(usize, String)> {
    let mut known = BTreeSet::from([0]);
    let mut found = vec![(0, "f0".to_owned())];
    let mut edge = known.clone();
    for step in 1..=limit {
        let next = links.iter().filter(|(_, to)| edge.contains(to)).map(|(from, _)| *from);
        edge = next.filter(|from| !known.contains(from)).collect();
        let mut names: Vec<_> = edge.iter().map(|i| format!("f{i}")).collect();
        names.sort();
        found.extend(names.into_iter().map(|name| (step, name)));
        known.extend(&edge);
    }
    found
}

fn pages(map: &Path, mut query: Value) -> Vec<Value> {
    let mut pages = vec![];
    loop {
        let page = read(map, query.clone());
        query["after"] = page["more"].clone();
        let last = page["more"] == "";
        pages.push(page);
        assert!(pages.len() <= SYMBOLS, "every page gets ahead");
        if last {
            return pages;
        }
    }
}
fn list<'a>(pages: &'a [Value], key: &str) -> Vec<&'a Value> {
    pages.iter().flat_map(|page| page[key].as_array().unwrap()).collect()
}

#[test]
fn an_impact_lists_every_caller_and_link_once() {
    let dir = tempdir().unwrap();
    let links = links();
    let map = build(dir.path(), project(SYMBOLS, &links));
    for (depth, room) in [(0, 0), (0, 9000), (4, 0), (1, 300)] {
        let limit = if depth == 0 { SYMBOLS } else { depth };
        let expected = upstream(&links, limit);
        let pages = pages(&map, json!({"op":"impact","id":"f0","depth":depth,"room":room}));
        assert!(pages.iter().all(|page| page["partial"] == false || room == 300));
        let found: Vec<(usize, String)> = pages
            .iter()
            .flat_map(|page| {
                let ids = page["nodes"].as_array().unwrap().iter().map(|n| n["id"].as_str().unwrap());
                ids.map(|id| (page["distances"][id].as_u64().unwrap() as usize, id.to_owned()))
            })
            .collect();
        assert_eq!(found, expected);

        let mut counts: BTreeMap<usize, u64> = BTreeMap::new();
        expected[1..].iter().for_each(|(step, _)| *counts.entry(*step).or_default() += 1);
        for page in &pages {
            assert_eq!(page["reach"]["total"], expected.len() - 1);
            assert_eq!(page["reach"]["furthest"], expected.last().unwrap().0);
            for (step, count) in page["reach"]["counts"].as_object().unwrap() {
                assert_eq!(*count, counts[&step.parse().unwrap()]);
            }
        }
        if room == 300 {
            continue;
        }
        let distance: BTreeMap<_, _> = expected.iter().map(|(step, id)| (id.clone(), *step)).collect();
        let name = |i: usize| format!("f{i}");
        let within = |to: usize| distance.get(&name(to)).is_some_and(|&step| step < limit);
        let mut between: Vec<_> = links
            .iter()
            .filter(|(from, to)| distance.contains_key(&name(*from)) && within(*to))
            .map(|&(from, to)| (name(from), name(to)))
            .collect();
        between.sort();
        let end = |link: &Value, key: &str| link[key].as_str().unwrap().to_owned();
        let shown = list(&pages, "edges");
        let mut ends: Vec<_> = shown.iter().map(|link| (end(link, "from"), end(link, "to"))).collect();
        ends.sort();
        assert_eq!(ends, between);
        let numbers: BTreeSet<_> = shown.iter().map(|link| end(link, "id")).collect();
        assert_eq!(numbers.len(), shown.len());
    }
    assert!(pages(&map, json!({"op":"impact","id":"f0"})).len() > 2);
}

#[test]
fn small_pages_stay_small_and_get_ahead() {
    let dir = tempdir().unwrap();
    // One caller has far more links than a small page can take.
    let mut links: Pairs = (1..200).map(|i| (i, i - 1)).collect();
    links.extend((0..600).map(|_| (199, 1)));
    links.push((199, 0));
    let mut data = project(200, &links);
    // Its only link to the start comes last in the order of the file and of the kinds.
    *data["edges"].as_array_mut().unwrap().last_mut().unwrap() =
        json!({"from":"f199","to":"f0","type":"uses"});
    let map = build(dir.path(), data);
    let pages = pages(&map, json!({"op":"impact","id":"f0","room":6000}));
    assert_eq!(list(&pages, "nodes").len(), 200);
    assert!(pages.iter().all(|page| page.to_string().len() < 9000));
    assert!(pages.iter().any(|page| page["partial"] == true));
    // The nearest links stay, so every caller still has a way to the start.
    for page in &pages {
        for node in page["nodes"].as_array().unwrap().iter().filter(|n| n["id"] != "f0") {
            let step =
                |id: &Value| pages.iter().find_map(|page| page["distances"][id.as_str().unwrap()].as_u64());
            let own = step(&node["id"]).unwrap();
            let mut links = page["edges"].as_array().unwrap().iter();
            assert!(links.any(|link| link["from"] == node["id"] && step(&link["to"]) == Some(own - 1)));
        }
    }
}

#[test]
fn a_very_long_chain_is_followed_to_its_end() {
    let dir = tempdir().unwrap();
    let links: Pairs = (1..30_000).map(|i| (i, i - 1)).collect();
    let map = build(dir.path(), project(30_000, &links));
    let page = read(&map, json!({"op":"impact","id":"f0"}));
    assert_eq!(page["reach"]["total"], 29_999);
    assert_eq!(page["reach"]["furthest"], 29_999);
    assert_eq!(page["nodes"].as_array().unwrap().len(), 500);
    assert_eq!(page["partial"], false);
}

#[test]
fn a_class_is_not_affected_by_calls_that_stay_inside_it() {
    let dir = tempdir().unwrap();
    let link = |from: &str, to: &str| json!({"from":from,"to":to,"type":"calls"});
    let map = build(
        dir.path(),
        json!({"version":1,"project":"class","nodes":[
            {"id":"shop","label":"Shop","type":"class"}, {"id":"add","label":"add()","type":"method","parent":"shop"},
            {"id":"tax","label":"tax()","type":"method","parent":"shop"}, {"id":"main","label":"main()","type":"function"}],
            "edges":[link("shop","add"), link("add","tax"), link("main","tax"), link("tax","main")]}),
    );
    let page = read(&map, json!({"op":"impact","id":"shop"}));
    assert_eq!(page["distances"], json!({"shop":0,"main":1}));
    let ends = |link: &Value| (link["from"].clone(), link["to"].clone());
    let links: Vec<_> = page["edges"].as_array().unwrap().iter().map(ends).collect();
    assert_eq!(links, [(json!("main"), json!("shop")), (json!("shop"), json!("main"))]);
}
