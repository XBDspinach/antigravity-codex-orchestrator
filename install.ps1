$ErrorActionPreference = 'Stop'

if (-not (Get-Command node -CommandType Application -ErrorAction SilentlyContinue)) {
    throw 'Install Node.js 18.18 or later (with npm) and run this script again.'
}
$nodeSupported = node -p "const [major, minor] = process.versions.node.split('.').map(Number); major > 18 || (major === 18 && minor >= 18)"
if ($LASTEXITCODE -ne 0 -or $nodeSupported -ne 'true') {
    throw 'Install Node.js 18.18 or later (with npm) and run this script again.'
}
$npm = (Get-Command npm.cmd -CommandType Application).Source

if (-not (Get-Command codex -ErrorAction SilentlyContinue)) {
    Write-Warning 'Codex CLI was not found. To enable delegation, run npm install -g @openai/codex, then codex login.'
}

$source = Join-Path $PSScriptRoot 'plugins\codex'
$target = Join-Path $HOME '.gemini\config\plugins\codex'
$configPath = Join-Path $target 'orchestrator-config.json'
$hasConfig = Test-Path -LiteralPath $configPath -PathType Leaf
if ($hasConfig) {
    $configBackup = [IO.File]::ReadAllBytes($configPath)
}

function Copy-PluginFiles($sourceDir, $targetDir, $relativeDir = '') {
    [void][IO.Directory]::CreateDirectory($targetDir)
    foreach ($item in Get-ChildItem -LiteralPath $sourceDir -Force) {
        $relativePath = "$relativeDir$($item.Name)"
        if ($item.Name -in @('node_modules', '.codex-tasks', '.DS_Store', 'Thumbs.db') -or
            $relativePath -eq 'mcp/dist' -or $item.Extension -in @('.tmp', '.log') -or
            ($hasConfig -and $relativePath -eq 'orchestrator-config.json')) {
            continue
        }
        $destination = Join-Path $targetDir $item.Name
        if ($item.PSIsContainer) {
            Copy-PluginFiles $item.FullName $destination "$relativePath/"
        } else {
            Copy-Item -LiteralPath $item.FullName -Destination $destination -Force
        }
    }
}

try {
    Copy-PluginFiles $source $target
} finally {
    if ($hasConfig) {
        [IO.File]::WriteAllBytes($configPath, $configBackup)
    }
}

Push-Location -LiteralPath (Join-Path $target 'mcp')
try {
    $dependencyStamp = 'node_modules/.codex-settings-dependencies'
    $fingerprintScript = @'
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const hash = createHash("sha256");
hash.update(`${process.platform}:${process.arch}:${process.versions.modules}`);
for (const file of ["package.json", "package-lock.json"]) hash.update(fs.readFileSync(file));
console.log(hash.digest("hex"));
'@
    $fingerprint = $fingerprintScript | node -
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the MCP dependency manifests.' }
    if (-not (Test-Path -LiteralPath $dependencyStamp) -or
        (Get-Content -LiteralPath $dependencyStamp) -ne $fingerprint) {
        & $npm install --include=dev
        if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
        $fingerprint = $fingerprintScript | node -
        if ($LASTEXITCODE -ne 0) { throw 'Could not read the MCP dependency manifests.' }
        Set-Content -LiteralPath $dependencyStamp -Value $fingerprint -Encoding Ascii
    }
    & $npm run build:ui
    if ($LASTEXITCODE -ne 0) { throw 'npm run build:ui failed.' }
} finally {
    Pop-Location
}

Write-Host "Installed Codex Orchestrator at $target"
Write-Host 'Restart Antigravity 2.0. Open the right auxiliary pane + menu and choose Codex Orchestrator.'
Write-Host 'Verify that the panel shows your current executor and mode, or run:'
Write-Host 'node "$HOME\.gemini\config\plugins\codex\scripts\codex-runner.mjs" config get --json'
