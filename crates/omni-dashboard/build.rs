//! Embeds static assets from `ui-dist` (bundled inside the crate for crates.io) or `../../ui/dist`
//! (workspace build) into the `omni-dashboard` crate at build time.
//! If neither exists yet, emits an empty asset map so Cargo still compiles cleanly.
//! Text assets are embedded gzip-compressed (the JS bundle shrinks ~3.5x); the server sends them as-is.

use std::env;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let bundled_dist = manifest_dir.join("ui-dist");
    let workspace_dist = manifest_dir.join("../../ui/dist");
    let dist_dir = if bundled_dist.is_dir() {
        bundled_dist
    } else {
        workspace_dist
    };
    println!("cargo:rerun-if-changed={}", dist_dir.display());

    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let out_file = out_dir.join("embedded_ui.rs");

    let mut files: Vec<(String, PathBuf)> = Vec::new();
    if dist_dir.is_dir() {
        collect_files(&dist_dir, &dist_dir, &mut files);
        files.sort_by(|a, b| a.0.cmp(&b.0));
    }

    let mut code = String::from(
        "/// `(mime, bytes, gzipped)`\npub fn get_asset(path: &str) -> Option<(&'static str, &'static [u8], bool)> {\n    match path {\n",
    );
    for (index, (rel, full)) in files.iter().enumerate() {
        println!("cargo:rerun-if-changed={}", full.display());
        let mime = content_type(rel);
        // Fonts and images are already compressed; gzip only helps text.
        let gzipped = !matches!(mime, "font/woff2" | "image/png" | "image/x-icon");
        let embed = if gzipped {
            let gz_path = out_dir.join(format!("asset-{index}.gz"));
            let mut encoder =
                flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
            encoder
                .write_all(&fs::read(full).expect("read ui asset"))
                .expect("gzip ui asset");
            fs::write(&gz_path, encoder.finish().expect("gzip ui asset")).expect("write gzipped ui asset");
            gz_path
        } else {
            fs::canonicalize(full).unwrap_or_else(|_| full.clone())
        };
        code.push_str(&format!(
            "        {:?} => Some(({:?}, include_bytes!({:?}), {gzipped})),\n",
            rel,
            mime,
            embed.display().to_string()
        ));
    }
    code.push_str("        _ => None,\n    }\n}\n");

    fs::write(&out_file, code).expect("write embedded_ui.rs");
}

fn collect_files(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_files(root, &path, out);
        } else if path.is_file()
            && let Ok(rel) = path.strip_prefix(root)
        {
            let key = rel.to_string_lossy().replace('\\', "/");
            out.push((key, path));
        }
    }
}

fn content_type(path: &str) -> &'static str {
    if path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if path.ends_with(".js") || path.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".png") {
        "image/png"
    } else if path.ends_with(".json") {
        "application/json"
    } else if path.ends_with(".woff2") {
        "font/woff2"
    } else if path.ends_with(".ico") {
        "image/x-icon"
    } else {
        "application/octet-stream"
    }
}
