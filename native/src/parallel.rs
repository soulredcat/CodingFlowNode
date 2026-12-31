use anyhow::{Error, Result};
use rusqlite::Connection;
use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

const STACK: usize = 1 << 20;
// Threads share the cache of the system, so their own ones stay small. In KiB, for all threads together.
const CACHE: usize = 64 << 10;

// Every core this process may use, within the limits of the system or a container.
pub fn cores() -> usize {
    std::thread::available_parallelism().map_or(1, usize::from)
}

// Work through independent tasks. Each thread first prepares what it needs. The first error stops the rest, and
// the results keep the order of the tasks.
fn run<T: Sync, S, R: Send>(
    threads: usize,
    tasks: &[T],
    prepare: impl Fn() -> Result<S> + Sync,
    work: impl Fn(&S, &T) -> Result<R> + Sync,
) -> Result<Vec<R>> {
    let next = AtomicUsize::new(0);
    let done = Mutex::new(Vec::with_capacity(tasks.len()));
    let failed: Mutex<Option<Error>> = Mutex::new(None);
    let turn = || {
        let attempt = || -> Result<()> {
            let state = prepare()?;
            loop {
                let at = next.fetch_add(1, Ordering::Relaxed);
                let Some(task) = tasks.get(at) else { return Ok(()) };
                let result = work(&state, task)?;
                done.lock().unwrap().push((at, result));
            }
        };
        if let Err(error) = attempt() {
            next.store(tasks.len(), Ordering::Relaxed);
            failed.lock().unwrap().get_or_insert(error);
        }
    };
    std::thread::scope(|scope| {
        for _ in 1..threads.min(tasks.len()) {
            // The work also gets done with fewer threads, in case the system refuses to start one.
            let thread = std::thread::Builder::new().stack_size(STACK);
            if thread.spawn_scoped(scope, turn).is_err() {
                break;
            }
        }
        turn();
    });
    if let Some(error) = failed.into_inner().unwrap() {
        return Err(error);
    }
    let mut done = done.into_inner().unwrap();
    done.sort_unstable_by_key(|(at, _)| *at);
    Ok(done.into_iter().map(|(_, result)| result).collect())
}

pub fn map<T: Sync, R: Send>(tasks: &[T], work: impl Fn(&T) -> R + Sync) -> Vec<R> {
    run(cores(), tasks, || Ok(()), |(), task| Ok(work(task))).unwrap_or_default()
}

// Tasks that read a map, with one read-only connection for each thread.
pub fn each<T: Sync, R: Send>(
    path: &Path,
    threads: usize,
    tasks: &[T],
    work: impl Fn(&Connection, &T) -> Result<R> + Sync,
) -> Result<Vec<R>> {
    let prepare = || {
        let db = crate::open(path)?;
        db.pragma_update(None, "cache_size", -((CACHE / threads.max(1)).clamp(256, 4096) as i64))?;
        Ok(db)
    };
    run(threads, tasks, prepare, work)
}

// The same for a part of a query. A single task does not need another connection.
pub fn spread<T: Sync, R: Send>(
    db: &Connection,
    tasks: &[T],
    work: impl Fn(&Connection, &T) -> Result<R> + Sync,
) -> Result<Vec<R>> {
    match db.path() {
        Some(path) if tasks.len() > 1 && cores() > 1 => each(Path::new(path), cores(), tasks, work),
        _ => tasks.iter().map(|task| work(db, task)).collect(),
    }
}

// Split a table into ranges of row numbers.
pub fn ranges(db: &Connection, table: &str, parts: usize) -> Result<Vec<(i64, i64)>> {
    let ends: (Option<i64>, Option<i64>) =
        db.query_row(&format!("SELECT min(rowid),max(rowid) FROM {table}"), [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?;
    let (Some(low), Some(high)) = ends else { return Ok(vec![]) };
    let size = i128::from(high) - i128::from(low) + 1;
    let at = |part: usize| (i128::from(low) + size * part as i128 / parts as i128) as i64;
    let last = |part: usize| if part == parts { high } else { at(part) - 1 };
    Ok((0..parts).map(|part| (at(part), last(part + 1))).filter(|(from, to)| from <= to).collect())
}

// More parts than threads keep all of them busy until the end. A small amount of work is not split.
pub fn parts(amount: usize, threads: usize) -> usize {
    (amount / 20_000).clamp(1, threads * 2)
}
