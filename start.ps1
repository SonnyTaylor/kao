# Starts Kao and opens it in your browser. Ctrl+C stops it.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$py = "$root\server\.venv\Scripts\python.exe"
if (-not (Test-Path $py)) {
  Write-Host 'First run: setting up Python...'
  if (Get-Command uv -ErrorAction SilentlyContinue) { uv venv --python 3.12 "$root\server\.venv"; uv pip install --python $py -r "$root\server\requirements.txt" }
  else { py -3.12 -m venv "$root\server\.venv"; & $py -m pip install -r "$root\server\requirements.txt" }
}
function Invoke-Npm { Push-Location "$root\web"; try { npm.cmd @args; if ($LASTEXITCODE) { throw "npm $args failed." } } finally { Pop-Location } }
if (-not (Test-Path "$root\web\node_modules")) { Invoke-Npm install }
if (-not (Test-Path "$root\models")) {
  Write-Host 'Getting the neural voices, about 950 MB. This happens once.'
  try { & "$root\get-voices.ps1" } catch { Write-Warning "Some voices did not download ($_). Kao still works. Run get-voices.ps1 to try again." }
}
$dist = "$root\web\dist\index.html"
$newest = Get-ChildItem "$root\web\src", "$root\web\public", "$root\web\index.html" -Recurse -File | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not (Test-Path $dist) -or (Get-Item $dist).LastWriteTime -lt $newest.LastWriteTime) { Invoke-Npm run build }
$port = if ($env:KAO_PORT) { [int]$env:KAO_PORT } else { 8770 }
while (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { $port++ }
$env:KAO_PORT = $port
Start-Job { param($u) for ($i = 0; $i -lt 60; $i++) { try { Invoke-WebRequest $u -UseBasicParsing -TimeoutSec 1 | Out-Null; Start-Process $u; break } catch { Start-Sleep -Milliseconds 400 } } } -ArgumentList "http://127.0.0.1:$port/" | Out-Null
Write-Host "Kao is at http://127.0.0.1:$port/  (Ctrl+C to stop)"
& $py "$root\server\app.py"
