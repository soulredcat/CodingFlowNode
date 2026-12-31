mod crossing;
mod full;
mod impact;
mod links;
mod overview;
mod query;
mod search;
mod structure;
mod trace;
mod tree;

use crate::{companions, open, parallel::cores, sandbox, stamp, storage};
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::{
    io::{self, BufRead, Read},
    path::Path,
    time::{Duration, Instant},
};

// The query in progress and the last one the app no longer needs. Threads that share a query check both.
static CURRENT: AtomicU64 = AtomicU64::new(0);
static CANCELLED: AtomicU64 = AtomicU64::new(0);
fn cancelled() -> bool {
    let seq = CURRENT.load(Ordering::Acquire);
    seq > 0 && CANCELLED.load(Ordering::Acquire) == seq
}

// The check of the whole file takes every core. Just after a map was opened it steps aside while someone waits
// for an answer, and a moment longer because questions often follow each other.
static ASKED: Mutex<Option<Instant>> = Mutex::new(None);
static ASKING: AtomicBool = AtomicBool::new(false);
const QUIET: Duration = Duration::from_millis(150);
const PATIENCE: Duration = Duration::from_secs(3);
fn asking(now: bool) {
    *ASKED.lock().unwrap() = Some(Instant::now());
    ASKING.store(now, Ordering::Release);
}
fn step_aside(opened: Instant) {
    let recent = || ASKED.lock().unwrap().is_some_and(|at| at.elapsed() < QUIET);
    while opened.elapsed() < PATIENCE && (ASKING.load(Ordering::Acquire) || recent()) {
        std::thread::sleep(Duration::from_millis(10));
    }
}

pub fn serve(path: &Path) -> Result<()> {
    let initial = stamp(path)?;
    sandbox::reader(path)?;
    let mut db = open(path)?;
    let meta = storage::metadata(&db)?;
    ensure!(initial == stamp(path)?, "Map changed");
    // The first question comes right after this line.
    asking(false);
    println!("{}", json!({"meta":meta}));
    let file = path.to_owned();
    let opened = Instant::now();
    // Check the file in the background on every core. Queries go first.
    std::thread::spawn(move || {
        #[cfg(target_os = "linux")]
        // SAFETY: nice only lowers the priority of this thread and of those it starts.
        unsafe {
            libc::nice(15)
        };
        let passed = storage::audit(&file, cores(), || step_aside(opened)).is_ok()
            && stamp(&file).is_ok_and(|s| s == initial);
        println!("{}", json!({"audit":passed}));
        if !passed {
            std::process::exit(2)
        }
    });
    let (send, recv) = std::sync::mpsc::sync_channel(32);
    std::thread::spawn(move || {
        let mut input = io::stdin().lock();
        loop {
            let mut line = String::new();
            let result = input.by_ref().take(32769).read_line(&mut line);
            if !matches!(result, Ok(1..=32768)) {
                break;
            }
            let Ok(request) = serde_json::from_str::<Value>(&line) else { break };
            if let Some(seq) = request["cancel"].as_u64() {
                CANCELLED.store(seq, Ordering::Release);
            } else if send.try_send(request).is_err() {
                break;
            }
        }
    });
    let active = stamp(path)?;
    for request in recv {
        let seq = request["seq"].as_u64().unwrap_or(0);
        CURRENT.store(seq, Ordering::Release);
        asking(true);
        let start = Instant::now();
        db.progress_handler(2000, Some(move || start.elapsed() > Duration::from_secs(4) || cancelled()))?;
        ensure!(active == stamp(path)?, "Map changed");
        companions(path)?;
        let result = serde_json::from_value(request["query"].clone())
            .map_err(anyhow::Error::from)
            .and_then(|q| query::run(&db, q));
        ensure!(active == stamp(path)?, "Map changed");
        let response = match result {
            Ok(value) => json!({"seq":seq,"result":value}).to_string(),
            Err(err) => {
                if let Some(e) = err.downcast_ref::<rusqlite::Error>()
                    && let Some(code) = e.sqlite_error_code()
                    && !matches!(code, rusqlite::ErrorCode::OperationInterrupted)
                {
                    anyhow::bail!("Map storage unavailable")
                }
                let reason = match err.downcast_ref() {
                    Some(rusqlite::Error::QueryReturnedNoRows) => "Symbol unavailable in this scope.",
                    _ => "Query unavailable. Check the scope or narrow the search.",
                };
                json!({"seq":seq,"error":reason}).to_string()
            }
        };
        ensure!(response.len() <= 524288, "Response exceeds limit");
        println!("{response}");
        asking(false);
    }
    Ok(())
}
