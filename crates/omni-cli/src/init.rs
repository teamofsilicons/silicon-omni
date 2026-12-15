//! Generate a standalone, editable plugin without touching Omni's home.
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::Path;

use anyhow::{Context, Result, ensure};
use omni_core::plugin_store::{is_valid_plugin_id, store_url};

const RESERVED: &[&str] = &["mock", "constructor"];
const FILES: &[(&str, &str)] = &[
    ("integration.py", include_str!("starter/integration.py")),
    ("omni-plugin", include_str!("starter/omni-plugin")),
    ("plugin.toml", include_str!("starter/plugin.toml")),
];

fn available_id(id: &str) -> bool {
    is_valid_plugin_id(id) && !RESERVED.contains(&id)
}

pub fn init(name: Option<String>, json: bool) -> Result<()> {
    let cwd = std::env::current_dir()?;
    let basename = cwd.file_name().and_then(|s| s.to_str()).unwrap_or_default();
    let here = name.is_none() && available_id(basename) && fs::read_dir(&cwd)?.next().is_none();
    if name.is_none() {
        ensure!(
            !cwd.join("plugin.toml").try_exists()?,
            "This folder already has a plugin.toml. Run omni init <name> in its parent."
        );
    }
    let id = name
        .as_deref()
        .unwrap_or(if here { basename } else { "my-plugin" });
    ensure!(
        available_id(id),
        "Choose a non-reserved plugin id of 2–30 lowercase letters, digits, hyphens or underscores, starting with a letter or digit."
    );
    let dir = if here {
        cwd.clone()
    } else {
        let dir = cwd.join(id);
        fs::create_dir(&dir).with_context(|| {
            format!(
                "Cannot create ./{id}. Choose a new name or run omni init inside an empty folder."
            )
        })?;
        dir
    };
    if let Err(err) = write_starter(&dir, id) {
        if !here {
            let _ = fs::remove_dir(&dir);
        }
        return Err(err);
    }
    let path = if here { "." } else { id };
    if json {
        println!(
            "{}",
            serde_json::json!({
                "id": id, "path": dir, "files": FILES.iter().map(|(file, _)| file).collect::<Vec<_>>(),
                "runtime": "Python 3.9+"
            })
        );
    } else {
        println!(
            "Created {id} in {} (Python 3.9+, no build needed).",
            dir.display()
        );
        println!("\nTry the offline reply");
        if !here {
            println!("  cd {path}");
        }
        println!("  ./omni-plugin --test \"Hello\"");
        println!(
            "\nReplace respond() in integration.py. Edit the name and description in plugin.toml."
        );
        println!("Test in an isolated Omni home");
        println!(
            "  (export OMNI_HOME=\"$(mktemp -d)\" && omni plugin install . && omni plugin list)"
        );
        println!("\nWhen ready, sign in and publish");
        println!("  silicon-accounts login --app omni -q | omni login --slt-stdin");
        println!("  omni publish .");
        println!("\nGuide  {}/docs/plugins", store_url());
    }
    Ok(())
}

fn write_starter(dir: &Path, id: &str) -> Result<()> {
    let mut created = Vec::new();
    let result = FILES
        .iter()
        .try_for_each(|&(name, template)| -> Result<()> {
            let path = dir.join(name);
            let mut file = OpenOptions::new()
                .create_new(true)
                .write(true)
                .mode(0o600)
                .open(&path)
                .with_context(|| format!("Could not create {name}"))?;
            created.push(path);
            file.write_all(template.replace("__ID__", id).as_bytes())?;
            if name == "omni-plugin" {
                file.set_permissions(fs::Permissions::from_mode(0o755))?;
            }
            Ok(())
        });
    if result.is_err() {
        for path in created {
            let _ = fs::remove_file(path);
        }
    }
    result
}
