//! Who may use the dashboard server. Any website open in a browser on this computer can send
//! requests to it, so each request must show that it comes from the dashboard's own page.

use std::net::IpAddr;
use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::uri::Authority;
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

/// WebSocket protocol name. Clients send it together with the key, because a browser cannot set
/// any other header on a WebSocket, and a key in the address would end up in logs.
pub const PROTOCOL: &str = "omni-acp";

#[derive(Clone)]
pub struct Access {
    key: Arc<str>,
    /// Extra host names from `OMNI_DASHBOARD_HOSTS`, for people who open the dashboard by name.
    hosts: Arc<[String]>,
}

impl Access {
    pub fn new() -> Self {
        let hosts = std::env::var("OMNI_DASHBOARD_HOSTS").unwrap_or_default();
        Self {
            key: uuid::Uuid::new_v4().simple().to_string().into(),
            hosts: hosts
                .split(',')
                .map(|h| h.trim().to_lowercase())
                .filter(|h| !h.is_empty())
                .collect(),
        }
    }

    pub fn key(&self) -> &str {
        &self.key
    }

    pub fn has_key(&self, headers: &HeaderMap) -> bool {
        headers
            .get_all(header::SEC_WEBSOCKET_PROTOCOL)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|v| v.split(','))
            .any(|v| v.trim() == &*self.key)
    }

    /// An attacker can point their own domain at 127.0.0.1, and the browser then treats Omni as
    /// their site. The name in `Host` is still theirs, so only names that cannot be are accepted.
    fn knows_host(&self, host: &str) -> bool {
        let Ok(authority) = host.parse::<Authority>() else {
            return false;
        };
        let name = authority.host().to_lowercase();
        name == "localhost"
            || name
                .trim_start_matches('[')
                .trim_end_matches(']')
                .parse::<IpAddr>()
                .is_ok()
            || self.hosts.contains(&name)
    }

    fn allows(&self, headers: &HeaderMap) -> bool {
        let text = |name: HeaderName| match headers.get(name) {
            None => Ok(None),
            Some(value) => value.to_str().map(Some).map_err(|_| ()),
        };
        let (Ok(Some(host)), Ok(origin)) = (text(header::HOST), text(header::ORIGIN)) else {
            return false;
        };
        if !self.knows_host(host) {
            return false;
        }
        // Browsers send `Origin` with every WebSocket. Programs such as the SDK send none.
        if let Some(origin) = origin {
            let own = origin
                .strip_prefix("http://")
                .or_else(|| origin.strip_prefix("https://"));
            return own.is_some_and(|own| own.eq_ignore_ascii_case(host));
        }
        // Images, scripts and frames of other sites carry no `Origin`, but browsers mark them.
        // Following a link to the dashboard is fine.
        let is = |name: &'static str, value: &str| {
            headers
                .get(name)
                .is_some_and(|v| v.as_bytes() == value.as_bytes())
        };
        !headers.contains_key("sec-fetch-site")
            || is("sec-fetch-site", "same-origin")
            || is("sec-fetch-site", "none")
            || (is("sec-fetch-mode", "navigate") && is("sec-fetch-dest", "document"))
    }
}

/// Runs before every request, so a new route cannot forget it.
pub async fn guard(State(access): State<Access>, request: Request, next: Next) -> Response {
    if !access.allows(request.headers()) {
        return (
            StatusCode::FORBIDDEN,
            "Open the Omni dashboard at its own address, such as http://127.0.0.1:4242. \
             To use another host name, set OMNI_DASHBOARD_HOSTS.",
        )
            .into_response();
    }
    let mut response = next.run(request).await;
    // Another site must not show the dashboard inside its own page and steer the clicks.
    for (name, value) in [
        ("x-frame-options", "DENY"),
        ("content-security-policy", "frame-ancestors 'none'"),
        ("cross-origin-resource-policy", "same-origin"),
        ("x-content-type-options", "nosniff"),
    ] {
        response
            .headers_mut()
            .insert(name, HeaderValue::from_static(value));
    }
    response
}
