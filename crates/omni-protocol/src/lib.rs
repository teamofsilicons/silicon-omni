//! Core wire types and canonical schemas shared across Omni, plugins, and clients.
//!
//! This crate intentionally contains only pure data types and protocol definitions
//! (no async runtime or I/O) so it can be embedded in plugins, SDKs, or WASM clients.

pub mod acp;
pub mod auth;
pub mod event;
pub mod jsonrpc;
pub mod limits;
pub mod plugin;
pub mod routing;
pub mod session;
pub mod storage;

pub use acp::*;
pub use auth::*;
pub use event::*;
pub use jsonrpc::*;
pub use limits::*;
pub use plugin::*;
pub use routing::*;
pub use session::*;
pub use storage::*;
