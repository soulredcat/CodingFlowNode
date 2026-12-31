mod common;
use common::{build, tool};
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::{fs, path::Path};
#[cfg(target_os = "linux")]
use std::{
    io::{BufRead, BufReader, Write},
    process::Stdio,
    time::{Duration, Instant},
};
use tempfile::tempdir;

// Large enough to be split between threads.
fn large() -> Value {
    let nodes: Vec<_> = (0..21_000)
        .map(|i| {
            let mut node = json!({"id":format!("s{i:05}"),"label":format!("N{i:05}"),"type":"function"});
            if i % 100 > 0 {
                node["parent"] = json!(format!("s{:05}", i / 100 * 100));
            }
            node
        })
        .collect();
    let edges: Vec<_> = (0..60_000)
        .map(|i| {
            let (from, to) = (i * 7 % 21_000, i * 13 % 20_999);
            json!({"from":format!("s{from:05}"),"to":format!("s{to:05}"),"type":"calls","evidence":"exact"})
        })
        .collect();
    json!({"version":1,"project":"large","nodes":nodes,"edges":edges})
}
fn check(map: &Path) -> Result<(), String> {
    let result = tool().arg("check").arg(map).output().unwrap();
    if result.status.success() { Ok(()) } else { Err(String::from_utf8(result.stderr).unwrap()) }
}

// Change a table while one of its indexes is hidden, so that index keeps the old value.
fn stale(map: &Path, index: &str, change: &str) {
    let hidden: (String, i64, String) = {
        let db = Connection::open(map).unwrap();
        let sql = "SELECT tbl_name, rootpage, sql FROM sqlite_schema WHERE name=?";
        let hidden = db.query_row(sql, [index], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap();
        db.execute_batch("PRAGMA writable_schema=ON").unwrap();
        db.execute("DELETE FROM sqlite_schema WHERE name=?", [index]).unwrap();
        hidden
    };
    assert_eq!(Connection::open(map).unwrap().execute(change, []).unwrap(), 1);
    let db = Connection::open(map).unwrap();
    db.execute_batch("PRAGMA writable_schema=ON").unwrap();
    let sql = "INSERT INTO sqlite_schema VALUES('index',?,?,?,?)";
    db.execute(sql, params![index, hidden.0, hidden.1, hidden.2]).unwrap();
}

#[test]
fn every_damaged_index_is_found() {
    let dir = tempdir().unwrap();
    let map = build(dir.path(), large());
    assert_eq!(check(&map), Ok(()));
    let copy = dir.path().join("copy.cfn");
    let sound = |path: &Path| -> bool {
        let db = Connection::open(path).unwrap();
        db.query_row("PRAGMA integrity_check(1)", [], |r| r.get::<_, String>(0)).unwrap() == "ok"
    };
    for (index, change) in [
        ("incoming", "UPDATE edges SET dst='s00001' WHERE rowid=59999"),
        ("outgoing", "UPDATE edges SET src='s00001' WHERE rowid=30000"),
        ("names", "UPDATE nodes SET search='other' WHERE rowid=20999"),
        ("entries", "UPDATE nodes SET entry=1 WHERE rowid=1"),
        ("children", "UPDATE nodes SET parent='s00000' WHERE rowid=10050"),
        ("incoming", "DELETE FROM edges WHERE rowid=12345"),
    ] {
        fs::copy(&map, &copy).unwrap();
        stale(&copy, index, change);
        if change.starts_with("DELETE") {
            let db = Connection::open(&copy).unwrap();
            db.execute("UPDATE meta SET data=json_set(data,'$.edges',59999)", []).unwrap();
        }
        assert!(!sound(&copy), "{index} should be damaged");
        let error = check(&copy).unwrap_err();
        let expected = ["Index integrity check failed", "Count mismatch"];
        assert!(expected.iter().any(|message| error.contains(message)), "{index}, {change}: {error}");
    }

    // Change one letter inside an index. The table still holds the right name.
    let mut bytes = fs::read(&map).unwrap();
    let entry = b"n00777s00777";
    let at = bytes.windows(entry.len()).position(|part| part == entry).unwrap();
    bytes[at] = b'z';
    fs::write(&copy, bytes).unwrap();
    assert!(!sound(&copy));
    assert!(check(&copy).unwrap_err().contains("Index integrity check failed"));
}

#[test]
fn references_to_missing_symbols_are_found() {
    let dir = tempdir().unwrap();
    let map = build(dir.path(), large());
    let copy = dir.path().join("copy.cfn");
    for (change, message) in [
        ("UPDATE edges SET dst='ghost' WHERE rowid=45000", "Broken references"),
        ("UPDATE edges SET src='ghost' WHERE rowid=100", "Broken references"),
        ("UPDATE nodes SET data='[]' WHERE rowid=20000", "Invalid node data"),
        ("UPDATE edges SET proof='maybe' WHERE rowid=59000", "Invalid edge data"),
    ] {
        fs::copy(&map, &copy).unwrap();
        let db = Connection::open(&copy).unwrap();
        db.execute_batch("PRAGMA foreign_keys=OFF").unwrap();
        assert_eq!(db.execute(change, []).unwrap(), 1);
        drop(db);
        let error = check(&copy).unwrap_err();
        assert!(error.contains(message), "{change}: {error}");
    }
}

#[test]
fn entries_keep_their_order_and_errors_name_the_entry() {
    let dir = tempdir().unwrap();
    let map = build(dir.path(), large());
    let db = Connection::open(&map).unwrap();
    let wrong = |sql: &str| db.query_row(sql, [], |r| r.get::<_, i64>(0)).unwrap();
    assert_eq!(wrong("SELECT count(*) FROM nodes WHERE id<>printf('s%05d',rowid-1)"), 0);
    assert_eq!(wrong("SELECT count(*) FROM edges WHERE src<>printf('s%05d',(rowid-1)*7%21000)"), 0);

    let output = dir.path().join("never.cfn");
    let fails = |change: &dyn Fn(&mut Value), cut: usize| -> String {
        let mut input = large();
        change(&mut input);
        let mut text = input.to_string();
        text.truncate(text.len() - cut);
        let path = dir.path().join("wrong.json");
        fs::write(&path, text).unwrap();
        let result = tool().arg(path).arg(&output).output().unwrap();
        assert!(!result.status.success() && !output.exists());
        String::from_utf8(result.stderr).unwrap()
    };
    let group = |input: &mut Value| input["nodes"][15_000]["group"] = json!("engine//cache");
    assert!(fails(&group, 0).contains("Entry 15001 of nodes: Invalid group"));
    let end = |input: &mut Value| input["edges"][59_999]["to"] = json!("");
    assert!(fails(&end, 0).contains("Entry 60000 of edges: Invalid to"));
    let twice = |input: &mut Value| input["nodes"][20_000]["id"] = json!("s00003");
    assert!(fails(&twice, 0).contains("Duplicate symbol ID s00003"));
    assert!(fails(&|_| (), 40).contains("EOF"));
    // Nothing stays behind after a failure.
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 3);
}

// How long the check of the file waits while questions never stop.
#[cfg(target_os = "linux")]
fn checked_after(map: &Path) -> Duration {
    let mut reader =
        tool().arg("read").arg(map).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    let mut input = reader.stdin.take();
    let lines = BufReader::new(reader.stdout.take().unwrap()).lines().map(|line| line.unwrap());
    let start = Instant::now();
    let mut waited = None;
    // Every line, first the one about the map and then every answer, brings the next question. The reader ends when
    // there are no more.
    for (seq, line) in lines.enumerate() {
        if line == "{\"audit\":true}" {
            waited = Some(start.elapsed());
        }
        if waited.is_some() || start.elapsed() > Duration::from_secs(30) {
            input = None;
        }
        if let Some(input) = &mut input {
            std::thread::sleep(Duration::from_millis(5));
            writeln!(input, "{}", json!({"seq":seq + 1,"query":{"op":"children"}})).unwrap();
        }
    }
    assert!(reader.wait().unwrap().success());
    waited.expect("The check never got its turn")
}

#[cfg(target_os = "linux")]
#[test]
fn the_check_waits_for_questions_but_not_forever() {
    let dir = tempdir().unwrap();
    let map = build(dir.path(), large());
    // A busy machine can pause this test long enough for the check to start early, but not every time.
    assert!((0..3).any(|_| checked_after(&map) > Duration::from_secs(2)));
}
