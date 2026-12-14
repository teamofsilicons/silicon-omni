use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::time::Duration;

use omni_protocol::{ModelDescriptor, build_effort_map, resolve_effort_entry};
use serde_json::{Value, json};

use super::CodexProbe;

pub async fn discover(account_dir: &str) -> Option<Vec<ModelDescriptor>> {
    tokio::time::timeout(Duration::from_secs(15), async {
        let mut probe = CodexProbe::start(account_dir).await?;
        let mut models = Vec::new();
        let mut ids = HashSet::new();
        let mut cursors = HashSet::new();
        let mut params = json!({"includeHidden": true});
        loop {
            let page = probe.call("model/list", &params).await?;
            for model in page["data"].as_array()?.iter().filter_map(descriptor) {
                if ids.insert(model.id.clone()) {
                    models.push(model);
                }
            }
            match &page["nextCursor"] {
                Value::Null => return Some(models),
                Value::String(cursor) if cursor.is_empty() => return Some(models),
                Value::String(cursor) if cursors.insert(cursor.clone()) => {
                    params["cursor"] = json!(cursor);
                }
                // Never cache a partial catalog on a malformed or cyclic response.
                _ => return None,
            }
        }
    })
    .await
    .ok()?
}

pub fn from_disk(account_dir: &str) -> Option<Vec<ModelDescriptor>> {
    let bytes = fs::read(Path::new(account_dir).join("models_cache.json")).ok()?;
    let cache: Value = serde_json::from_slice(&bytes).ok()?;
    Some(
        cache["models"]
            .as_array()?
            .iter()
            .filter_map(descriptor)
            .collect(),
    )
}

// The app-server uses camelCase. Codex's on-disk cache uses snake_case.
fn descriptor(row: &Value) -> Option<ModelDescriptor> {
    let field = |rpc: &str, cache: &str| row.get(rpc).unwrap_or(&row[cache]);
    let id = ["model", "id", "slug"]
        .iter()
        .find_map(|key| row[*key].as_str().map(str::trim).filter(|s| !s.is_empty()))?;
    let name = field("displayName", "display_name")
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(id);
    let efforts: Vec<&str> = field("supportedReasoningEfforts", "supported_reasoning_levels")
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|e| {
            e["reasoningEffort"]
                .as_str()
                .or_else(|| e["effort"].as_str())
        })
        .collect();
    let off = efforts.contains(&"none");
    let minimal = efforts.contains(&"minimal");
    let effort_map = build_effort_map(
        &efforts,
        off,
        off.then_some("none"),
        minimal.then_some(("minimal", "Uses Codex minimal reasoning effort")),
        None,
    );
    let fast = field("serviceTiers", "service_tiers")
        .as_array()
        .into_iter()
        .flatten()
        .find(|tier| matches!(tier["id"].as_str(), Some("priority" | "fast")));
    let supports_fast_mode = fast.is_some()
        || field("additionalSpeedTiers", "additional_speed_tiers")
            .as_array()
            .is_some_and(|tiers| tiers.iter().any(|tier| tier == "fast"));
    Some(ModelDescriptor {
        id: id.into(),
        name: name.into(),
        slot: Some("openai".into()),
        efforts: efforts.iter().map(|&e| e.into()).collect(),
        effort_map,
        supports_vision: field("inputModalities", "input_modalities")
            .as_array()
            .is_none_or(|modes| modes.iter().any(|m| m == "image")),
        supports_thinking: efforts.iter().any(|&e| e != "none"),
        supports_fast_mode,
        fast_mode_note: fast
            .and_then(|tier| tier["description"].as_str())
            .map(str::to_owned),
    })
}

pub fn resolve_effort(model: Option<&ModelDescriptor>, raw: &str) -> Option<String> {
    let effort = raw.trim().to_lowercase();
    if effort.is_empty() {
        return None;
    }
    if let Some(model) = model {
        if model.efforts.contains(&effort) {
            return Some(effort);
        }
        if let Some(entry) = resolve_effort_entry(&model.effort_map, &effort) {
            return entry.native_value.clone();
        }
    }
    // Preserve custom provider values when Codex has no metadata for the model.
    Some(match effort.as_str() {
        "none" | "off" => "minimal".into(),
        _ => effort,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn astra_retains_native_efforts_and_priority_tier() {
        let model = descriptor(&json!({
            "id": "picker-id",
            "model": "gpt-6.3-astra",
            "displayName": "GPT-6.3-Astra",
            "supportedReasoningEfforts": [
                {"reasoningEffort":"low"}, {"reasoningEffort":"xhigh"},
                {"reasoningEffort":"max"}, {"reasoningEffort":"ultra"},
                {"reasoningEffort":"persistent"}
            ],
            "inputModalities": ["text", "image", "audio"],
            "serviceTiers": [{"id":"priority", "description":"2x speed"}]
        }))
        .unwrap();
        assert_eq!(model.id, "gpt-6.3-astra");
        assert_eq!(model.name, "GPT-6.3-Astra");
        assert_eq!(
            model.efforts,
            ["low", "xhigh", "max", "ultra", "persistent"]
        );
        assert!(model.supports_fast_mode && model.supports_vision && model.supports_thinking);
        assert_eq!(model.fast_mode_note.as_deref(), Some("2x speed"));
        assert!(
            resolve_effort_entry(&model.effort_map, "max")
                .unwrap()
                .supported
        );
        assert_eq!(resolve_effort(Some(&model), "max").as_deref(), Some("max"));
        assert_eq!(resolve_effort(Some(&model), "off").as_deref(), Some("low"));
    }

    #[test]
    fn older_catalog_and_custom_model_efforts() {
        let model = descriptor(&json!({
            "slug":"legacy",
            "supported_reasoning_levels":[{"effort":"minimal"}, {"effort":"high"}],
            "additional_speed_tiers":["fast"]
        }))
        .unwrap();
        assert!(model.supports_vision && model.supports_fast_mode);
        assert_eq!(
            resolve_effort(Some(&model), "none").as_deref(),
            Some("minimal")
        );
        assert_eq!(resolve_effort(Some(&model), "max").as_deref(), Some("high"));
        assert_eq!(resolve_effort(None, "max").as_deref(), Some("max"));

        let text = descriptor(&json!({"id":"text", "inputModalities":["text"]})).unwrap();
        assert!(!text.supports_thinking && !text.supports_vision && !text.supports_fast_mode);
        assert_eq!(resolve_effort(Some(&text), "medium"), None);
        assert!(descriptor(&json!({"model":" "})).is_none());
    }
}
