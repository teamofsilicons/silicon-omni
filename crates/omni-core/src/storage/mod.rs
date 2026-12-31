//! Keeps what Omni and the providers store small. See `docs/storage.md`.

pub mod copies;
pub mod janitor;
pub mod layout;
pub mod levels;
pub mod logs;
pub mod packed;
pub mod policy;
pub mod reads;
pub mod shrink;

/// Run work on the disk on a thread of its own that gives way to everything else. A turn must not
/// get slower because Omni cleans up.
pub async fn quietly<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> T {
    let (done, result) = tokio::sync::oneshot::channel();
    let thread = std::thread::Builder::new().name("omni-storage".into()).spawn(move || {
        give_way();
        let _ = done.send(work());
    });
    match thread {
        Ok(thread) => match result.await {
            Ok(value) => value,
            // The work has panicked. Pass that on, as `spawn_blocking` does.
            Err(_) => std::panic::resume_unwind(thread.join().err().unwrap_or_else(|| Box::new("no result"))),
        },
        Err(err) => panic!("could not start a thread: {err}"),
    }
}

#[cfg(target_os = "macos")]
fn give_way() {
    unsafe { libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_UTILITY, 0) };
}

/// On Linux this is the priority of one thread, not of the whole process.
#[cfg(target_os = "linux")]
fn give_way() {
    unsafe { libc::setpriority(libc::PRIO_PROCESS, 0, 10) };
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn give_way() {}
