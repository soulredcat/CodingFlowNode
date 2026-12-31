use anyhow::{Result, ensure};
use std::path::Path;

// Limit this process to reading one file and, when given, to working inside one folder. No network.
#[cfg(target_os = "linux")]
fn confine(input: &Path, folder: Option<&Path>) -> Result<bool> {
    use landlock::{
        ABI, Access, AccessFs, AccessNet, PathBeneath, PathFd, Ruleset, RulesetAttr, RulesetCreatedAttr,
        RulesetStatus,
    };
    let mut rules = Ruleset::default()
        .handle_access(AccessFs::from_all(ABI::V4))?
        .handle_access(AccessNet::from_all(ABI::V4))?
        .create()?
        .add_rule(PathBeneath::new(PathFd::new(input)?, AccessFs::ReadFile))?;
    if let Some(folder) = folder {
        rules = rules.add_rule(PathBeneath::new(PathFd::new(folder)?, AccessFs::from_all(ABI::V4)))?;
    }
    Ok(rules.restrict_self()?.ruleset == RulesetStatus::FullyEnforced)
}

#[cfg(target_os = "linux")]
pub fn reader(map: &Path) -> Result<()> {
    ensure!(confine(map, None)?, "Reader requires Linux Landlock ABI 4");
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
pub fn reader(_: &Path) -> Result<()> {
    anyhow::bail!("Reader isolation is currently supported on Linux only")
}

// Older systems still pack a map, only without this extra protection.
pub fn packer(input: &Path, folder: &Path) -> Result<()> {
    // SQLite sorts large indexes in temporary files, which have to stay inside the folder as well.
    // SAFETY: no other thread runs yet.
    unsafe { std::env::set_var("SQLITE_TMPDIR", folder) };
    #[cfg(target_os = "linux")]
    confine(input, Some(folder))?;
    #[cfg(not(target_os = "linux"))]
    let _ = input;
    Ok(())
}
