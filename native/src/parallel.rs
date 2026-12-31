use anyhow::{Error, Result};
use rusqlite::Connection;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};

const STACK: usize = 1 << 20;
// Threads share the cache of the system, so their own ones stay small. In KiB, for all threads together.
const CACHE: usize = 64 << 10;

// Every core this process may use, within the limits of the system or a container. The first call reads them, so
// it has to come before the process gives up its access to other files.
pub fn cores() -> usize {
    static CORES: OnceLock<usize> = OnceLock::new();
    *CORES.get_or_init(|| std::thread::available_parallelism().map_or(1, usize::from))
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

// One read-only connection for each thread. They stay open, with a warm cache, for work in several rounds.
pub struct Pool {
    path: PathBuf,
    threads: usize,
    idle: Mutex<Vec<Connection>>,
}
struct Lease<'a>(&'a Pool, Option<Connection>);
impl Drop for Lease<'_> {
    fn drop(&mut self) {
        self.0.idle.lock().unwrap().extend(self.1.take());
    }
}
impl Pool {
    pub fn new(path: &Path, threads: usize) -> Self {
        Self { path: path.to_owned(), threads: threads.max(1), idle: Mutex::default() }
    }
    fn lease(&self) -> Result<Lease<'_>> {
        let idle = self.idle.lock().unwrap().pop();
        let db = if let Some(db) = idle { db } else { crate::open(&self.path)? };
        db.pragma_update(None, "cache_size", -((CACHE / self.threads).clamp(256, 512) as i64))?;
        Ok(Lease(self, Some(db)))
    }
    pub fn run<T: Sync, R: Send>(
        &self,
        tasks: &[T],
        work: impl Fn(&Connection, &T) -> Result<R> + Sync,
    ) -> Result<Vec<R>> {
        run(self.threads, tasks, || self.lease(), |lease, task| work(lease.1.as_ref().unwrap(), task))
    }
}

// Tasks that read a map.
pub fn each<T: Sync, R: Send>(
    path: &Path,
    threads: usize,
    tasks: &[T],
    work: impl Fn(&Connection, &T) -> Result<R> + Sync,
) -> Result<Vec<R>> {
    Pool::new(path, threads).run(tasks, work)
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

// The first and the last row number. SQLite only looks them up right away when it is asked for one at a time.
// Both in one query read the whole table.
fn ends(db: &Connection, table: &str) -> Result<Option<(i64, i64)>> {
    let sql = format!("SELECT (SELECT min(rowid) FROM {table}), (SELECT max(rowid) FROM {table})");
    let ends: (Option<i64>, Option<i64>) = db.query_row(&sql, [], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(ends.0.zip(ends.1))
}

// A table has at most this many rows. Counting them would read all of them.
pub fn amount(db: &Connection, table: &str) -> Result<usize> {
    let Some((low, high)) = ends(db, table)? else { return Ok(0) };
    Ok(usize::try_from(i128::from(high) - i128::from(low) + 1).unwrap_or(usize::MAX))
}

// Split a table into ranges of row numbers.
pub fn ranges(db: &Connection, table: &str, parts: usize) -> Result<Vec<(i64, i64)>> {
    let Some((low, high)) = ends(db, table)? else { return Ok(vec![]) };
    let size = i128::from(high) - i128::from(low) + 1;
    let at = |part: usize| (i128::from(low) + size * part as i128 / parts as i128) as i64;
    let last = |part: usize| if part == parts { high } else { at(part) - 1 };
    Ok((0..parts).map(|part| (at(part), last(part + 1))).filter(|(from, to)| from <= to).collect())
}

// More parts than threads keep all of them busy until the end. A small amount of work is not split.
pub fn parts(amount: usize, threads: usize) -> usize {
    (amount / 20_000).clamp(1, threads * 2)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn ranges_cover_every_row_without_reading_the_table() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE t(x); CREATE TABLE gaps(x); CREATE TABLE wide(x);
            INSERT INTO gaps(rowid) VALUES (-7),(3),(90);
            INSERT INTO wide(rowid) VALUES (-9223372036854775808),(9223372036854775807);",
        )
        .unwrap();
        assert_eq!((amount(&db, "t").unwrap(), ranges(&db, "t", 4).unwrap()), (0, vec![]));
        db.execute_batch(
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<50000) INSERT INTO t SELECT i FROM n",
        )
        .unwrap();
        for (table, low, high) in [("t", 1, 50_000), ("gaps", -7, 90), ("wide", i64::MIN, i64::MAX)] {
            let steps = Arc::new(AtomicUsize::new(0));
            let counter = steps.clone();
            let count = move || {
                counter.fetch_add(1, Ordering::Relaxed);
                false
            };
            db.progress_handler(100, Some(count)).unwrap();
            let size = usize::try_from(i128::from(high) - i128::from(low) + 1).unwrap_or(usize::MAX);
            assert_eq!(amount(&db, table).unwrap(), size);
            let spans = ranges(&db, table, 7).unwrap();
            assert!(steps.load(Ordering::Relaxed) < 5, "{table} was read");
            assert_eq!((spans[0].0, spans[spans.len() - 1].1), (low, high));
            assert!(spans.windows(2).all(|pair| pair[0].1 + 1 == pair[1].0));
        }
    }
}
