//! `omni service` with made-up system tools, so no test ever reaches the real service of this computer.

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::time::{Duration, Instant};

const OMNI: &str = env!("CARGO_BIN_EXE_omni");

struct Computer(tempfile::TempDir);

impl Computer {
    fn new() -> Self {
        let computer = Self(tempfile::tempdir().unwrap());
        let tools = computer.path("tools");
        fs::create_dir(&tools).unwrap();
        // Notes each call, and whether the service's own copy was the new program at that moment.
        let tool = format!(
            "#!/bin/sh\n\
             if /usr/bin/cmp -s '{OMNI}' \"$HOME/omni home/bin/omni\"; then copy=new; else copy=old; fi\n\
             echo \"$copy $*\" >> \"$HOME/calls\"\n\
             [ \"$1\" != print ]\n"
        );
        for (name, text) in [
            ("launchctl", tool.as_str()),
            ("systemctl", tool.as_str()),
            ("id", "#!/bin/sh\necho 99999\n"),
        ] {
            fs::write(tools.join(name), text).unwrap();
            fs::set_permissions(tools.join(name), fs::Permissions::from_mode(0o755)).unwrap();
        }
        computer
    }

    fn path(&self, name: &str) -> PathBuf {
        self.0.path().join(name)
    }

    fn copy(&self) -> PathBuf {
        self.path("omni home/bin/omni")
    }

    fn unit(&self) -> PathBuf {
        self.path(if cfg!(target_os = "macos") {
            "Library/LaunchAgents/com.teamofsilicons.omni.plist"
        } else {
            ".config/systemd/user/omni.service"
        })
    }

    fn service(&self, program: &Path, home: &str, args: &[&str]) -> Output {
        Command::new(program)
            .arg("service")
            .args(args)
            .env_clear()
            .env("HOME", self.0.path())
            .env("OMNI_HOME", self.path(home))
            .env("OMNI_SKIP_SHELL_ENV", "1")
            .env("PATH", self.path("tools"))
            .output()
            .unwrap()
    }

    /// Stands in for the daemon: `busy` gets the number of earlier questions and says how many
    /// turns are running.
    fn answer(&self, busy: fn(usize) -> u8) {
        let socket = UnixListener::bind(self.path("omni home/omni.sock")).unwrap();
        std::thread::spawn(move || {
            for (asked, stream) in socket.incoming().enumerate() {
                let mut stream = stream.unwrap();
                for line in BufReader::new(stream.try_clone().unwrap()).lines() {
                    let id = if line.unwrap().contains("initialize") { 1 } else { 2 };
                    let answer = format!(
                        r#"{{"jsonrpc":"2.0","id":{id},"result":{{"busySessions":{}}}}}"#,
                        busy(asked)
                    );
                    writeln!(stream, "{answer}").unwrap();
                }
            }
        });
    }

    /// The calls to the system's tools since the last look.
    fn calls(&self) -> String {
        let calls = fs::read_to_string(self.path("calls")).unwrap_or_default();
        let _ = fs::remove_file(self.path("calls"));
        calls
    }
}

fn text(output: &Output) -> String {
    format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    )
}

#[test]
fn restart_starts_the_version_that_is_installed_now() {
    let computer = Computer::new();
    let installed = computer.service(
        Path::new(OMNI),
        "omni home",
        &["install", "--port", "4999", "--no-dashboard"],
    );
    assert!(installed.status.success(), "{}", text(&installed));
    let unit = fs::read_to_string(computer.unit()).unwrap();
    computer.calls();

    // The service's copy is from an older version. Another Omni home is set in this terminal.
    fs::write(computer.copy(), "an older version").unwrap();
    let restarted = computer.service(Path::new(OMNI), "another home", &["restart"]);
    assert!(restarted.status.success(), "{}", text(&restarted));
    assert!(text(&restarted).contains(env!("CARGO_PKG_VERSION")), "{}", text(&restarted));

    let calls = computer.calls();
    assert!(calls.starts_with("new "), "restarted before the new program was there: {calls}");
    assert_eq!(calls.lines().count(), 1, "{calls}");
    assert!(calls.contains("kickstart -k") || calls.contains("restart omni.service"), "{calls}");
    assert_eq!(fs::read(computer.copy()).unwrap(), fs::read(OMNI).unwrap());
    let mode = fs::metadata(computer.copy()).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o755);
    assert_eq!(fs::read_dir(computer.path("omni home/bin")).unwrap().count(), 1);
    assert_eq!(fs::read_to_string(computer.unit()).unwrap(), unit, "options changed");
    assert!(!computer.path("another home/bin/omni").exists());

    // The copy can restart itself.
    let again = computer.service(&computer.copy(), "omni home", &["restart"]);
    assert!(again.status.success(), "{}", text(&again));
    assert_eq!(fs::read(computer.copy()).unwrap(), fs::read(OMNI).unwrap());
}

#[test]
fn restart_never_overwrites_a_program_that_is_not_its_own_copy() {
    let computer = Computer::new();
    let installed = computer.service(Path::new(OMNI), "omni home", &["install"]);
    assert!(installed.status.success(), "{}", text(&installed));

    // Services from older versions start the program of a package manager directly.
    let theirs = computer.path("theirs");
    fs::write(&theirs, "a package manager's file").unwrap();
    let unit = fs::read_to_string(computer.unit()).unwrap();
    let copy = computer.copy().display().to_string();
    assert!(unit.contains(&copy), "{unit}");
    fs::write(computer.unit(), unit.replace(&copy, &theirs.display().to_string())).unwrap();
    computer.calls();

    let restarted = computer.service(Path::new(OMNI), "omni home", &["restart"]);
    assert!(restarted.status.success(), "{}", text(&restarted));
    assert!(text(&restarted).contains(&theirs.display().to_string()), "{}", text(&restarted));
    assert_eq!(fs::read_to_string(&theirs).unwrap(), "a package manager's file");
    assert_eq!(computer.calls().lines().count(), 1);
}

#[test]
fn restart_waits_for_running_turns_unless_told_not_to() {
    let computer = Computer::new();
    let installed = computer.service(Path::new(OMNI), "omni home", &["install"]);
    assert!(installed.status.success(), "{}", text(&installed));
    computer.calls();

    // The turn is over when the third question comes.
    computer.answer(|asked| u8::from(asked < 2));
    let now = computer.service(Path::new(OMNI), "another home", &["restart", "--now"]);
    assert!(now.status.success() && !text(&now).contains("Waiting"), "{}", text(&now));

    let began = Instant::now();
    let restarted = computer.service(Path::new(OMNI), "another home", &["restart"]);
    assert!(restarted.status.success(), "{}", text(&restarted));
    assert!(text(&restarted).contains("Waiting until no turn is running (1 now)"), "{}", text(&restarted));
    assert!(began.elapsed() >= Duration::from_millis(1000));
    assert_eq!(computer.calls().lines().count(), 2);
}

#[test]
fn an_agent_that_restarts_omni_does_not_wait_for_its_own_turn() {
    let computer = Computer::new();
    let installed = computer.service(Path::new(OMNI), "omni home", &["install"]);
    assert!(installed.status.success(), "{}", text(&installed));
    let ps = ["/bin/ps", "/usr/bin/ps"].into_iter().find(|ps| Path::new(ps).exists()).unwrap();
    std::os::unix::fs::symlink(ps, computer.path("tools/ps")).unwrap();
    // This test is the daemon that the command runs under.
    fs::write(computer.path("omni home/daemon.pid"), std::process::id().to_string()).unwrap();
    computer.answer(|_| 1);

    let restarted = computer.service(Path::new(OMNI), "omni home", &["restart"]);
    assert!(restarted.status.success(), "{}", text(&restarted));
    assert!(!text(&restarted).contains("Waiting"), "{}", text(&restarted));
}

#[test]
fn restart_without_a_service_says_what_to_do() {
    let computer = Computer::new();
    let restarted = computer.service(Path::new(OMNI), "omni home", &["restart"]);
    assert!(!restarted.status.success());
    assert!(text(&restarted).contains("omni service install"), "{}", text(&restarted));
    assert!(!computer.copy().exists());
    assert_eq!(computer.calls(), "");
}
