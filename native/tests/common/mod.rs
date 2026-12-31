// Not every test file uses all of these.
#![allow(dead_code)]
use serde_json::{Value, json};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

pub fn tool() -> Command {
    Command::new(env!("CARGO_BIN_EXE_cfn-pack"))
}
pub fn build(dir: &Path, data: Value) -> PathBuf {
    let input = dir.join("input.json");
    fs::write(&input, data.to_string()).unwrap();
    let output = dir.join("portable.cfn");
    let result = tool().arg(input).arg(&output).output().unwrap();
    assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
    output
}

#[cfg(target_os = "linux")]
pub fn read(path: &Path, query: Value) -> Value {
    ask(path, query)["result"].clone()
}
#[cfg(target_os = "linux")]
pub fn ask(path: &Path, query: Value) -> Value {
    let mut p = tool().arg("read").arg(path).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    writeln!(p.stdin.take().unwrap(), "{}", json!({"seq":1,"query":query})).unwrap();
    let result = p.wait_with_output().unwrap();
    assert!(result.status.success());
    String::from_utf8(result.stdout)
        .unwrap()
        .lines()
        .map(|l| serde_json::from_str::<Value>(l).unwrap())
        .find(|v| v["seq"] == 1)
        .unwrap()
}
