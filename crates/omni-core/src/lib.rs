//! Omni core orchestration engine: session store, transformation pipeline,
//! out-of-process plugin host, southbound ACP client, session conductor,
//! canonical routing engine, and northbound ACP server.

pub mod acp_client;
pub mod acp_server;
pub mod conductor;
pub mod engine;
pub mod env;
pub mod paths;
pub mod plugin_client;
pub mod plugin_store;
pub mod registry;
pub mod routing;
pub mod storage;
pub mod store;
pub mod trace;
pub mod transform;
mod turn_file;

pub use engine::{
    AccountModelEntry, DashboardEvent, ModelsCatalogReport, OmniEngine, ProviderModelCapabilities,
};
pub use paths::OmniPaths;
pub use registry::{LoadedPlugin, Registry};
pub use routing::RoutingStore;
pub use store::SessionStore;
pub use trace::{RequestTrace, TraceStore};
