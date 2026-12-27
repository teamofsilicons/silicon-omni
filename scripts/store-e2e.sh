#!/usr/bin/env bash
set -euo pipefail

# End-to-end check of the plugin store. Runs the website locally in development mode
# (folder storage and `dev:<uuid>:<id>` sign-ins instead of S3 and Silicon Accounts) and
# drives it with the real `omni` binary: publish, browse, add, ownership, private access.
# It does not exercise S3, Silicon Accounts or Silicon Organizations themselves.

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-3111}"
WORK="$(mktemp -d)"
cleanup() {
  kill "${SERVER:-}" 2>/dev/null || true
  wait "${SERVER:-}" 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT

ALICE=11111111-1111-4111-8111-111111111111   # owner; admin of the `acme` organization
BOB=22222222-2222-4222-8222-222222222222     # outsider
CAROL=33333333-3333-4333-8333-333333333333   # plain member of `acme`

cd "$ROOT"
cargo build -q --locked -p silicon-omni-cli -p omni-plugin-mock
OMNI="$ROOT/target/debug/omni"
export OMNI_BASE_URL="http://127.0.0.1:$PORT"
unset SILICON_HOME OMNI_EMBED_FUNCTION VERCEL VERCEL_ENV

(cd apps/web && OMNI_STORE_SKIP_RELEASES=1 OMNI_STORE_DIR="$WORK/store" OMNI_STORE_DEV_ORGS="acme:$ALICE*,acme:$CAROL" \
  exec ./node_modules/.bin/next dev --hostname 127.0.0.1 -p "$PORT" >"$WORK/web.log" 2>&1) &
SERVER=$!
for _ in $(seq 1 60); do curl -fs "$OMNI_BASE_URL/health" >/dev/null 2>&1 && break; sleep 1; done
curl -fs "$OMNI_BASE_URL/health" >/dev/null || { cat "$WORK/web.log"; echo "website did not start"; exit 1; }

# as <user> <omni args...>: every user gets their own OMNI_HOME, so sessions and installs stay apart.
as() { local user="$1"; shift; OMNI_HOME="$WORK/home-$user" "$OMNI" "$@"; }
ok() { "$@" >"$WORK/out" 2>&1 || { cat "$WORK/out"; echo "FAIL (should succeed): $*"; exit 1; }; }
# fails <expected text> <command...>
fails() {
  local want="$1"; shift
  if "$@" >"$WORK/out" 2>&1; then cat "$WORK/out"; echo "FAIL (should be refused): $*"; exit 1; fi
  grep -qi -- "$want" "$WORK/out" || { cat "$WORK/out"; echo "FAIL (wanted '$want'): $*"; exit 1; }
}
# stage <id> [version]: a publishable folder built from the mock plugin.
stage() {
  local dir="$WORK/src-$1-${2:-1.0.0}"
  mkdir -p "$dir"
  sed -e "s/^id = .*/id = \"$1\"/" -e "s/^version = .*/version = \"${2:-1.0.0}\"/" plugins/mock/plugin.toml >"$dir/plugin.toml"
  cp target/debug/omni-plugin-mock "$dir/"
  echo "$dir"
}
listed() { curl -fs "$OMNI_BASE_URL/api/plugins" ${2:+-H "Authorization: Bearer $2"} | grep "\"id\":\"$1\"" >/dev/null; }
# no <command...>: `set -e` ignores a failing `! cmd`, so negative checks go through here.
no() { if "$@" >/dev/null 2>&1; then echo "FAIL (should not hold): $*"; exit 1; fi; }

echo "1. publishing needs a sign-in; anyone can browse and add"
fails "not signed in" as alice publish "$(stage hello)"
ok as alice login --slt-stdin <<<"dev:$ALICE:c:alice"
ok as bob login --slt "dev:$BOB:c:bob"
ok as carol login --slt "dev:$CAROL:si:carol"
as alice login status --json | grep '"authenticated": true' >/dev/null
as nobody login status --json | grep '"authenticated": false' >/dev/null
fails "No plugin named" as nobody add hello
ok as alice publish "$(stage hello)"
listed hello
as nobody search >"$WORK/results.txt"
grep -q "omni add hello" "$WORK/results.txt"
grep -q "Create your own plugin" "$WORK/results.txt"
grep -q "omni init my-plugin" "$WORK/results.txt"
grep -q "Carbon c:alice" "$WORK/results.txt"
grep -q "$OMNI_BASE_URL/docs/plugins#publish" "$WORK/results.txt"
as nobody search "not-a-harness-zz" >"$WORK/empty.txt"
grep -q "No matching plugins" "$WORK/empty.txt"
grep -q "Create your own plugin" "$WORK/empty.txt"
as nobody search "mock switching" >"$WORK/weak.txt"
grep -q "Only loosely related" "$WORK/weak.txt"
grep -q "Create your own plugin" "$WORK/weak.txt"
curl -fs "$OMNI_BASE_URL/plugins?q=mock+switching" >"$WORK/weak.html"
grep -q 'create-plugin prominent' "$WORK/weak.html"
curl -fs "$OMNI_BASE_URL/plugins?q=not-a-harness-zz" >"$WORK/empty.html"
grep -q 'create-plugin prominent' "$WORK/empty.html"
grep -q '/docs/plugins#publish' "$WORK/empty.html"
curl -fs "$OMNI_BASE_URL/docs/plugins" >"$WORK/guide.html"
grep -q 'id="publish"' "$WORK/guide.html"
grep -q 'omni publish ./my-plugin' "$WORK/guide.html"
as nobody search C:ALICE --json | python3 -c 'import json,sys; p,=json.load(sys.stdin); assert p["id"]=="hello" and p["version"]=="1.0.0" and p["publisher"]=="c:alice" and p["description"] and p["targets"]'
as nobody search 'no match & #?' --json | grep -Fx '[]' >/dev/null
as nobody plugin list --json | grep -Fx '[]' >/dev/null
ok as carol publish "$(stage scout)"
as nobody search si:carol --json | grep '"id": "scout"' >/dev/null
curl -fs "$OMNI_BASE_URL/plugins?q=si%3Acarol" >"$WORK/results.html"
grep -q 'omni add scout' "$WORK/results.html"
no grep -q 'omni add hello' "$WORK/results.html"
curl -fs "$OMNI_BASE_URL/plugins" | grep "omni add hello" >/dev/null
curl -fs "$OMNI_BASE_URL/plugins/hello" | grep "c:alice" >/dev/null
ok as nobody add hello
as nobody plugin list | grep "^hello" >/dev/null

echo "2. builds are immutable and only the owner can publish more"
fails "already published" as alice publish "$(stage hello)"
fails "Only c:alice" as bob publish "$(stage hello 1.1.0)"
ok as alice publish "$(stage hello 1.1.0)"
ok as nobody add hello
as nobody plugin list | grep "^hello  *v1.1.0" >/dev/null
ok as nobody add hello@1.0.0
as nobody plugin list | grep "^hello  *v1.0.0" >/dev/null
# A fresh store has no publisher-specific ID exceptions.
ok as alice publish "$(stage claude-code)"
fails "Only c:alice" as bob publish "$(stage claude-code 1.1.0)"
fails "reserved" as alice publish "$(stage mock)"

echo "3. a tampered or mislabelled archive is never installed or listed"
blob="$(find "$WORK/store/plugins/hello/1.1.0" -name '*.tar.gz')"
cp "$blob" "$WORK/blob.bak" && echo tampered >>"$blob"
fails "larger than the store" as nobody add hello@1.1.0
cp "$WORK/blob.bak" "$blob"
begin='{"version":"9.9.9","target":"linux-x86_64","sha256":"'"$(printf x | shasum -a 256 | cut -d' ' -f1)"'","size":1,"name":"Hello","description":"d"}'
upload="$(curl -fs -X POST "$OMNI_BASE_URL/api/plugins/hello/publish" -H "Authorization: Bearer dev:$ALICE:c:alice" -d "$begin")"
url="$(echo "$upload" | python3 -c 'import json,sys; print(json.load(sys.stdin)["upload_url"])')"
id="$(echo "$upload" | python3 -c 'import json,sys; print(json.load(sys.stdin)["upload_id"])')"
printf y | curl -fs -X PUT --data-binary @- "$url" >/dev/null
curl -s -X PUT "$OMNI_BASE_URL/api/plugins/hello/publish" -H "Authorization: Bearer dev:$ALICE:c:alice" \
  -d "${begin%\}},\"upload_id\":\"$id\"}" | grep checksum_mismatch >/dev/null
no grep -qF '9.9.9' <(curl -fs "$OMNI_BASE_URL/api/plugins/hello")
[ "$(curl -s -o /dev/null -w '%{http_code}' -X PUT --data-binary x "$OMNI_BASE_URL/api/dev-blob/..%2F..%2Fescape")" = 404 ]

echo "4. a private plugin is invisible until its owner invites you"
ok as alice publish "$(stage secret)" --private
no listed secret
as nobody search secret --json | grep -Fx '[]' >/dev/null
as alice search secret --json | grep '"visibility": "private"' >/dev/null
as bob search secret --json | grep -Fx '[]' >/dev/null
fails "unavailable" as bob publish "$(stage secret 2.0.0)"
no listed secret "dev:$BOB:c:bob"
listed secret "dev:$ALICE:c:alice"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$OMNI_BASE_URL/plugins/secret")" = 404 ]
fails "No plugin named" as nobody add secret
fails "No plugin named" as bob add secret
fails "No plugin named" as bob invite secret "$BOB"
ok as alice invite secret "$BOB"
as bob search secret | grep "omni add secret" >/dev/null
ok as bob add secret
curl -fs "$OMNI_BASE_URL/api/plugins/secret" -H "Authorization: Bearer dev:$BOB:c:bob" >"$WORK/secret.json"
grep -q '"id":"secret"' "$WORK/secret.json"
no grep -q '"access"' "$WORK/secret.json"
ok as alice uninvite secret "$BOB"
as bob search secret --json | grep -Fx '[]' >/dev/null
fails "No plugin named" as bob add secret

echo "5. an organization's private plugin: admins publish, members add, outsiders see nothing"
fails "owners and admins" as carol publish "$(stage teamtool)" --org acme
fails "owners and admins" as bob publish "$(stage teamtool)" --org acme
ok as alice publish "$(stage teamtool)" --org acme --private
curl -fs "$OMNI_BASE_URL/api/plugins/teamtool" -H "Authorization: Bearer dev:$CAROL:si:carol" | grep '"type":"organization"' >/dev/null
[ "$(curl -s -o /dev/null -w '%{http_code}' "$OMNI_BASE_URL/plugins/org/acme")" = 404 ]
[ "$(curl -s -o /dev/null -w '%{http_code}' "$OMNI_BASE_URL/api/plugins/org/acme")" = 404 ]
curl -fs -H "Authorization: Bearer dev:$CAROL:si:carol" "$OMNI_BASE_URL/api/plugins/org/acme" | grep '"id":"teamtool"' >/dev/null
curl -fs -H "Authorization: Bearer dev:$CAROL:si:carol" "$OMNI_BASE_URL/plugins/org/acme" | grep 'omni add teamtool' >/dev/null
ok as carol add teamtool
fails "No plugin named" as bob add teamtool
fails "owners and admins" as carol publish "$(stage teamtool 1.0.1)"
fails "already belongs" as alice publish "$(stage hello 2.0.0)" --org acme
ok as alice publish "$(stage teamtool 1.0.1)" --public
ok as nobody add teamtool
curl -fs "$OMNI_BASE_URL/plugins/org/acme" >"$WORK/acme.html"
grep -q 'href="/plugins/teamtool"' "$WORK/acme.html"
no grep -q 'href="/plugins/hello"' "$WORK/acme.html"
as nobody search teamtool | grep "$OMNI_BASE_URL/plugins/org/acme" >/dev/null
as nobody search scout | grep "Silicon si:carol" >/dev/null

python3 scripts/test-init.py "$OMNI" --store
echo "plugin store e2e: all checks passed"
