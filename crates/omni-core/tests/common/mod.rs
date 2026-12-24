//! Helpers shared by the integration tests that drive the real `omni-plugin-mock` binary.

use std::fs;
use std::path::PathBuf;

fn mock_plugin_binary() -> PathBuf {
    // Workspace target/debug/omni-plugin-mock built alongside integration tests.
    let exe = std::env::current_exe().unwrap();
    let mut candidates = Vec::new();
    for ancestor in exe.ancestors().skip(1) {
        candidates.push(ancestor.join("omni-plugin-mock"));
        if ancestor.file_name().and_then(|n| n.to_str()) == Some("target") {
            candidates.push(ancestor.join("debug").join("omni-plugin-mock"));
            break;
        }
    }
    if let Ok(target_dir) = std::env::var("CARGO_TARGET_DIR") {
        candidates.push(PathBuf::from(target_dir).join("debug").join("omni-plugin-mock"));
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../target/debug/omni-plugin-mock"),
    );
    if let Some(bin) = candidates.iter().find(|p| p.is_file()) {
        return bin.clone();
    }
    panic!(
        "expected compiled mock plugin binary (checked {:?}); run `cargo build --bin omni-plugin-mock` first",
        candidates
    );
}

pub fn stage_mock_plugin_dir(root: &std::path::Path) -> PathBuf {
    let dir = root.join("mock-plugin-pkg");
    fs::create_dir_all(&dir).unwrap();
    let bin = mock_plugin_binary();
    let dest_bin = dir.join("omni-plugin-mock");
    fs::copy(&bin, &dest_bin).unwrap();
    let manifest = r#"
id = "mock"
name = "Mock ACP Harness"
version = "0.1.0"
protocol_version = 1
entrypoint = "./omni-plugin-mock"
isolation = "account_dir"

[capabilities]
multi_account = true
multi_auth_slots = false
system_prompt_override = true
mid_turn_steer = false
native_seed = true
custom_block_transform = true
limits = true
"#;
    fs::write(dir.join("plugin.toml"), manifest).unwrap();
    dir
}
