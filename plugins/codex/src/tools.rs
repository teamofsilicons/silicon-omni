//! Map app-server tool items and approval requests to Omni's ACP stream.

use omni_protocol::{
    AcpContentBlock, AcpSessionUpdate, AcpToolCallContent, PermissionOutcome,
    RequestPermissionResult, ToolKind, ToolLocation, ToolStatus,
};
use serde_json::{Value, json};

pub fn update(item: &Value, completed: bool) -> Option<AcpSessionUpdate> {
    let tool_call_id = item["id"].as_str()?.to_owned();
    let mut locations = Vec::new();
    let field = |key: &str| item[key].as_str().unwrap_or_default();
    let (kind, title) = match field("type") {
        "commandExecution" => (ToolKind::Execute, field("command").to_owned()),
        "fileChange" => {
            for change in item["changes"].as_array().into_iter().flatten() {
                if let Some(path) = change["path"].as_str() {
                    locations.push(ToolLocation {
                        path: path.to_owned(),
                        line: None,
                    });
                }
            }
            let title = match locations.as_slice() {
                [] => "Edit files".into(),
                [file] => format!("Edit {}", file.path),
                many => format!("Edit {} files", many.len()),
            };
            (ToolKind::Edit, title)
        }
        "mcpToolCall" => (
            ToolKind::Mcp,
            format!("{} / {}", field("server"), field("tool")),
        ),
        "dynamicToolCall" => (ToolKind::Other, field("tool").to_owned()),
        "webSearch" => (
            ToolKind::Fetch,
            format!("Search the web for {}", field("query")),
        ),
        "imageView" => {
            let path = field("path").to_owned();
            locations.push(ToolLocation {
                path: path.clone(),
                line: None,
            });
            (ToolKind::Read, format!("View {path}"))
        }
        _ => return None,
    };
    if !completed {
        return Some(AcpSessionUpdate::ToolCall {
            tool_call_id,
            title,
            kind,
            status: ToolStatus::InProgress,
            raw_input: item.clone(),
            locations,
            content: vec![],
        });
    }
    let failed = matches!(field("status"), "failed" | "declined" | "cancelled")
        || item["exitCode"].as_i64().is_some_and(|v| v != 0)
        || !item["error"].is_null()
        || item["success"] == false;
    let text = |text: &str| AcpContentBlock::Text { text: text.to_owned() };
    let blocks = [item["aggregatedOutput"].as_str(), item["error"]["message"].as_str()]
        .into_iter()
        .flatten()
        .filter(|s| !s.is_empty())
        .map(text)
        .chain(item["result"]["content"].as_array().into_iter().flatten().filter_map(|part| {
            match (part["type"].as_str(), part["data"].as_str(), part["mimeType"].as_str()) {
                // Without this, only Codex itself would have the picture.
                (Some("image"), Some(data), Some(mime_type)) => {
                    Some(AcpContentBlock::Image { mime_type: mime_type.to_owned(), data: data.to_owned() })
                }
                _ => part["text"].as_str().filter(|s| !s.is_empty()).map(text),
            }
        }));
    let content: Vec<_> = blocks.map(|content| AcpToolCallContent::Content { content }).collect();
    Some(AcpSessionUpdate::ToolCallUpdate {
        tool_call_id,
        title: Some(title),
        kind: Some(kind),
        status: Some(if failed {
            ToolStatus::Failed
        } else {
            ToolStatus::Completed
        }),
        raw_input: None,
        raw_output: Some(item.clone()),
        locations: (!locations.is_empty()).then_some(locations),
        content: (!content.is_empty()).then_some(content),
    })
}

const PERMISSIONS: &str = "item/permissions/requestApproval";

pub fn approval_title(method: &str, params: &Value) -> Option<String> {
    let reason = params["reason"].as_str();
    match method {
        "item/commandExecution/requestApproval" => Some(
            params["command"]
                .as_str()
                .or(reason)
                .unwrap_or("Run a command")
                .to_owned(),
        ),
        "item/fileChange/requestApproval" => Some(reason.unwrap_or("Modify files").to_owned()),
        PERMISSIONS => Some(format!(
            "{} ({})",
            reason.unwrap_or("Additional permissions"),
            params["permissions"]
        )),
        _ => None,
    }
}

/// Unknown selections, timeouts, cancellations and client errors grant nothing.
pub fn approval_result(
    method: &str,
    params: &Value,
    result: Option<RequestPermissionResult>,
) -> Value {
    let option = match result.map(|v| v.outcome) {
        Some(PermissionOutcome::Selected { option_id }) => option_id,
        _ => String::new(),
    };
    let session = option == "allow_always";
    let allow = session || option == "allow_once";
    if method == PERMISSIONS {
        let mut permissions = json!({});
        if allow {
            for key in ["network", "fileSystem"] {
                if params["permissions"][key].is_object() {
                    permissions[key] = params["permissions"][key].clone();
                }
            }
        }
        json!({"permissions": permissions, "scope": if session { "session" } else { "turn" }})
    } else {
        json!({"decision": if session { "acceptForSession" } else if allow { "accept" } else { "decline" }})
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_exits_declines_and_tool_errors() {
        for item in [
            json!({"id":"shell","type":"commandExecution","exitCode":1,"aggregatedOutput":"no such file"}),
            json!({"id":"edit","type":"fileChange","status":"declined"}),
            json!({"id":"mcp","type":"mcpToolCall","error":{"message":"offline"}}),
        ] {
            assert!(matches!(
                update(&item, true),
                Some(AcpSessionUpdate::ToolCallUpdate {
                    status: Some(ToolStatus::Failed),
                    ..
                })
            ));
        }
        let item = json!({"id":"tool","type":"mcpToolCall","server":"local","tool":"read",
                          "result":{"content":[{"type":"text","text":"ok"}]}});
        assert!(matches!(
            update(&item, true),
            Some(AcpSessionUpdate::ToolCallUpdate {
                kind: Some(ToolKind::Mcp),
                status: Some(ToolStatus::Completed),
                content: Some(_),
                ..
            })
        ));
        assert!(update(&json!({"type":"agentMessage","id":"m"}), true).is_none());
        let item = json!({"id":"shot","type":"mcpToolCall","result":{"content":[
            {"type":"text","text":"the page"},
            {"type":"image","data":"aGk=","mimeType":"image/png"},
        ]}});
        let Some(AcpSessionUpdate::ToolCallUpdate { content: Some(content), .. }) = update(&item, true) else {
            panic!("no result");
        };
        assert!(matches!(&content[..], [
            AcpToolCallContent::Content { content: AcpContentBlock::Text { text } },
            AcpToolCallContent::Content { content: AcpContentBlock::Image { mime_type, data } },
        ] if text == "the page" && mime_type == "image/png" && data == "aGk="));
    }

    #[test]
    fn grants_only_requested_permissions_for_selected_duration() {
        let request = json!({"permissions":{"network":{"enabled":true},"unknown":true}});
        let select = |id: &str| {
            Some(RequestPermissionResult {
                outcome: PermissionOutcome::Selected {
                    option_id: id.to_owned(),
                },
            })
        };
        for response in [None, select("reject_once"), select("allow_unknown")] {
            assert_eq!(
                approval_result(PERMISSIONS, &request, response)["permissions"],
                json!({})
            );
        }
        for (option, scope) in [("allow_once", "turn"), ("allow_always", "session")] {
            assert_eq!(
                approval_result(PERMISSIONS, &request, select(option)),
                json!({"permissions":{"network":{"enabled":true}},"scope":scope})
            );
        }
        assert_eq!(
            approval_result("item/commandExecution/requestApproval", &request, None),
            json!({"decision":"decline"})
        );
    }
}
