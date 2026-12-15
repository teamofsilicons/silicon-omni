"""Omni public metadata index. No account context, credentials or user queries in the payload."""
import hashlib
import json
import math
import os
import struct
import time
import urllib.request

import boto3

MODEL = "gemini-embedding-2"
DIMS = 768
ENDPOINT = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:embedContent"
TABLE = boto3.resource("dynamodb").Table(os.environ["TABLE"])


def vector(text):
    # Keep only a content fingerprint and normalized floats. Unchanged metadata
    # survives releases, additional platform builds and cold starts.
    key = hashlib.sha256(f"{MODEL}/{DIMS}/{text}".encode()).hexdigest()
    now = int(time.time())
    record = TABLE.get_item(Key={"pk": key}, ConsistentRead=True).get("Item", {})
    if "vec" in record:
        return struct.unpack(f"<{DIMS}f", bytes(record["vec"])), False
    if record.get("expires", 0) > now:
        return None, False
    # Short lease coalesces concurrent rebuilds and backs off failed calls.
    TABLE.put_item(Item={"pk": key, "expires": now + 90},
                   ConditionExpression="attribute_not_exists(pk) OR expires <= :t",
                   ExpressionAttributeValues={":t": now})
    TABLE.update_item(Key={"pk": f"budget/{now // 86400}"},
                      UpdateExpression="SET expires = :ttl ADD calls :one",
                      ConditionExpression="attribute_not_exists(calls) OR calls < :cap",
                      ExpressionAttributeValues={":ttl": now + 172800, ":one": 1, ":cap": 512})
    payload = {"model": f"models/{MODEL}", "outputDimensionality": DIMS,
               "content": {"parts": [{"text": text}]}}
    request = urllib.request.Request(ENDPOINT, json.dumps(payload).encode(), {
        "x-goog-api-key": os.environ["GEMINI_API_KEY"], "Content-Type": "application/json",
    })
    with urllib.request.urlopen(request, timeout=3) as response:
        values = json.load(response)["embedding"]["values"]
    norm = math.hypot(*values)
    if len(values) != DIMS or not math.isfinite(norm) or norm <= 0:
        return None, False
    normalized = [value / norm for value in values]
    packed = struct.pack(f"<{DIMS}f", *normalized)
    TABLE.put_item(Item={"pk": key, "vec": packed})
    return struct.unpack(f"<{DIMS}f", packed), True


def handler(event, context):
    documents = event.get("documents", [])
    concept = event.get("concept")
    if len(documents) > 100 or (concept and len(concept) > 160):
        return {}
    result = {"scores": {}, "indexed": 0, "generated": 0, "model": MODEL}
    query = None
    if concept:
        try:
            query, generated = vector(f"task: search result | query: {concept}")
            result["generated"] += int(generated)
        except Exception:
            return result
    for document in documents:
        if context.get_remaining_time_in_millis() < 1000 or result["generated"] >= 8:
            break
        try:
            if document.get("visibility") != "public":
                continue
            title = document["name"]
            text = " ".join(document[k] for k in ("id", "description", "publisher", "terms"))
            if len(text) > 1250 or len(title) > 80:
                continue
            values, generated = vector(f"title: {title} | text: {text}")
            result["generated"] += int(generated)
            if values:
                result["indexed"] += 1
                if query:
                    result["scores"][document["id"]] = sum(a * b for a, b in zip(query, values))
        except Exception:
            # Never log upstream responses or submitted text. The caller can
            # always serve lexical matches during quota or provider failures.
            continue
    return result
