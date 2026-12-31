mod full;
mod links;
mod overview;
mod query;
mod trace;
mod tree;

use crate::{companions, open, parallel::cores, stamp, storage};
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::sync::atomic::{AtomicU64, Ordering};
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

#[cfg(target_os = "linux")]
fn isolate(path: &Path) -> Result<()> {
    use landlock::{
        ABI, Access, AccessFs, AccessNet, PathBeneath, PathFd, Ruleset, RulesetAttr, RulesetCreatedAttr,
        RulesetStatus,
    };
    let access = Ruleset::default()
        .handle_access(AccessFs::from_all(ABI::V4))?
        .handle_access(AccessNet::from_all(ABI::V4))?
        .create()?
        .add_rule(PathBeneath::new(PathFd::new(path)?, AccessFs::ReadFile))?
        .restrict_self()?;
    ensure!(access.ruleset == RulesetStatus::FullyEnforced, "Reader requires Linux Landlock ABI 4");
    // Every thread would otherwise reserve its own large block of addresses.
    #[cfg(target_env = "gnu")]
    // SAFETY: mallopt only changes a setting of the allocator.
    unsafe {
        libc::mallopt(libc::M_ARENA_MAX, 4)
    };
    let limit = libc::rlimit { rlim_cur: 1024 * 1024 * 1024, rlim_max: 1024 * 1024 * 1024 };
    // SAFETY: setrlimit reads a valid, initialized limit for this child only.
    ensure!(unsafe { libc::setrlimit(libc::RLIMIT_AS, &limit) } == 0, "Reader memory limit unavailable");
    Ok(())
}

#[cfg(not(target_os = "linux"))]
fn isolate(_: &Path) -> Result<()> {
    anyhow::bail!("Reader isolation is currently supported on Linux only")
}

pub fn serve(path: &Path) -> Result<()> {
    let initial = stamp(path)?;
    isolate(path)?;
    let mut db = open(path)?;
    let meta = storage::metadata(&db)?;
    ensure!(initial == stamp(path)?, "Map changed");
    println!("{}", json!({"meta":meta}));
    let file = path.to_owned();
    // Check the file in the background on every core. Queries go first.
    std::thread::spawn(move || {
        #[cfg(target_os = "linux")]
        // SAFETY: nice only lowers the priority of this thread and of those it starts.
        unsafe {
            libc::nice(15)
        };
        let passed = storage::audit(&file, cores()).is_ok() && stamp(&file).is_ok_and(|s| s == initial);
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
                json!({"seq":seq,"error":"Query unavailable. Check the scope or narrow the search."})
                    .to_string()
            }
        };
        ensure!(response.len() <= 524288, "Response exceeds limit");
        println!("{response}");
    }
    Ok(())
}
