mod format;
mod parallel;
mod reader;
mod sandbox;
mod storage;

use anyhow::{Context, Result, bail, ensure};
use rusqlite::Connection;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

const HELP: &str = "CodingFlowNode — offline map tools

  cfn-pack <input.json|input.scip> <new-map.cfn>
  cfn-pack check <map.cfn>
  cfn-pack read <map.cfn>
  cfn-pack generate <nodes> <edges> <new-map.cfn>

Never overwrites existing output. The read command accepts newline-delimited JSON queries.";

fn main() -> std::process::ExitCode {
    match run() {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("Map error: {e:#}");
            std::process::ExitCode::FAILURE
        }
    }
}

fn run() -> Result<()> {
    // SQLite counts its memory behind one lock, which every thread would have to wait for.
    // SAFETY: nothing has used SQLite yet, and this option takes a single number.
    let set = unsafe { rusqlite::ffi::sqlite3_config(rusqlite::ffi::SQLITE_CONFIG_MEMSTATUS, 0) };
    ensure!(set == rusqlite::ffi::SQLITE_OK, "Storage is unavailable");
    parallel::cores();
    let args: Vec<_> = std::env::args_os().skip(1).map(PathBuf::from).collect();
    match args.as_slice() {
        [] => println!("{HELP}"),
        [one] if one == Path::new("--help") || one == Path::new("-h") => println!("{HELP}"),
        [cmd, path] if cmd == Path::new("read") => reader::serve(path)?,
        [cmd, path] if cmd == Path::new("check") => {
            format::audit(path, parallel::cores(), || ())?;
            println!("{}", format::metadata(&open(path)?)?);
        }
        [cmd, n, e, path] if cmd == Path::new("generate") => {
            let n = n.to_string_lossy().parse::<usize>()?;
            let e = e.to_string_lossy().parse::<usize>()?;
            ensure!(n > 0 && n <= 100_000_000 && e <= 1_000_000_000, "Invalid generator dimensions");
            storage::publish(path, |db| storage::generate(db, n, e))?;
        }
        [input, output] => {
            let meta = fs::symlink_metadata(input)?;
            ensure!(meta.is_file(), "Choose a regular input file");
            sandbox::packer(input, storage::folder(output))?;
            let file = fs::File::open(input)?;
            storage::publish(output, |db| {
                if input.extension().is_some_and(|x| x.eq_ignore_ascii_case("scip")) {
                    storage::scip::load(db, file)
                } else {
                    storage::import::load(db, file)
                }
            })?;
        }
        _ => bail!("{HELP}"),
    }
    Ok(())
}

fn companions(path: &Path) -> Result<()> {
    for suffix in ["-wal", "-shm", "-journal"] {
        let mut name = path.as_os_str().to_owned();
        name.push(suffix);
        match fs::symlink_metadata(name) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.into()),
            Ok(_) => bail!("Map has a database sidecar. Export a standalone copy."),
        }
    }
    Ok(())
}

#[derive(PartialEq, Eq)]
struct Stamp {
    len: u64,
    modified: std::time::SystemTime,
    #[cfg(unix)]
    inode: (u64, u64, i64, i64),
}

fn stamp(path: &Path) -> Result<Stamp> {
    let m = fs::symlink_metadata(path)?;
    ensure!(m.is_file(), "Expected a regular file");
    #[cfg(unix)]
    use std::os::unix::fs::MetadataExt;
    Ok(Stamp {
        len: m.len(),
        modified: m.modified()?,
        #[cfg(unix)]
        inode: (m.dev(), m.ino(), m.ctime(), m.ctime_nsec()),
    })
}

fn open(path: &Path) -> Result<Connection> {
    use rusqlite::{OpenFlags, config::DbConfig, limits::Limit};
    let identity = stamp(path)?;
    companions(path)?;
    let mut h = [0u8; 100];
    fs::File::open(path)?.read_exact(&mut h).context("File is too short for a map")?;
    ensure!(
        &h[..16] == b"SQLite format 3\0" && &h[68..72] == b"CFND",
        "Choose a CFN map produced by cfn-pack"
    );
    ensure!(
        h[60..64] == 1_u32.to_be_bytes() && h[18..20] == [1, 1],
        "Unsupported map version or journal mode"
    );
    let size = match u16::from_be_bytes([h[16], h[17]]) {
        1 => 65536,
        n => u64::from(n),
    };
    ensure!(
        size >= 512 && size.is_power_of_two() && identity.len.is_multiple_of(size),
        "Invalid database length"
    );
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_DEFENSIVE, true)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_TRIGGER, false)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_VIEW, false)?;
    db.set_limit(Limit::SQLITE_LIMIT_LENGTH, 1_048_576)?;
    db.set_limit(Limit::SQLITE_LIMIT_SQL_LENGTH, 65536)?;
    db.set_limit(Limit::SQLITE_LIMIT_ATTACHED, 0)?;
    db.execute_batch(
        "PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA mmap_size=0;
        PRAGMA cell_size_check=ON; PRAGMA cache_size=-32768; PRAGMA temp_store=MEMORY;",
    )?;
    format::verify(&db)?;
    ensure!(stamp(path)? == identity, "Map changed during open");
    Ok(db)
}
