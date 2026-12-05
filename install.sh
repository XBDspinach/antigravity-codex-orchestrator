#!/usr/bin/env bash
set -euo pipefail

if ! command -v node >/dev/null || ! node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 18 || (major === 18 && minor >= 18) ? 0 : 1)'; then
  echo 'Install Node.js 18.18 or later (with npm) and run this script again.' >&2
  exit 1
fi
if ! command -v npm >/dev/null; then
  echo 'Install npm with Node.js and run this script again.' >&2
  exit 1
fi
if ! command -v codex >/dev/null; then
  echo 'Codex CLI was not found. To enable delegation, run npm install -g @openai/codex, then codex login.' >&2
fi

source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/plugins/codex"
target="$HOME/.gemini/config/plugins/codex"
config="$target/orchestrator-config.json"
backup=''
if [[ -f "$config" ]]; then
  backup="$(mktemp)"
  trap 'rm -f -- "$backup"' EXIT
  cp -p -- "$config" "$backup"
fi

mkdir -p -- "$target"
(
  cd -- "$source_dir"
  find . \( -name node_modules -o -path './mcp/dist' -o -name .codex-tasks \) -prune -o \
    -type f ! -name '*.tmp' ! -name '*.log' ! -name .DS_Store ! -name Thumbs.db -print0 |
    while IFS= read -r -d '' file; do
      if [[ -n "$backup" && "$file" == './orchestrator-config.json' ]]; then
        continue
      fi
      mkdir -p -- "$target/$(dirname -- "$file")"
      cp -- "$file" "$target/$file"
    done
)
if [[ -n "$backup" ]]; then
  cp -p -- "$backup" "$config"
fi
chmod +x -- "$target"/scripts/*.mjs "$target/mcp/server.mjs"

cd -- "$target/mcp"
dependency_stamp='node_modules/.codex-settings-dependencies'
dependency_fingerprint() {
  node <<'NODE'
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const hash = createHash("sha256");
hash.update(`${process.platform}:${process.arch}:${process.versions.modules}`);
for (const file of ["package.json", "package-lock.json"]) hash.update(fs.readFileSync(file));
console.log(hash.digest("hex"));
NODE
}
fingerprint="$(dependency_fingerprint)"
if [[ ! -f "$dependency_stamp" || "$(cat -- "$dependency_stamp")" != "$fingerprint" ]]; then
  npm install --include=dev
  dependency_fingerprint > "$dependency_stamp"
fi
npm run build:ui

printf 'Installed Codex Orchestrator at %s\n' "$target"
echo 'Restart Antigravity 2.0. Open the right auxiliary pane + menu and choose Codex Orchestrator.'
echo 'Verify that the panel shows your current executor and mode, or run:'
echo 'node "$HOME/.gemini/config/plugins/codex/scripts/codex-runner.mjs" config get --json'
