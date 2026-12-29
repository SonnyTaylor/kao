# Downloads the neural voices (about 950 MB) into models/. Safe to run again: it skips what you have.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$models = Join-Path $PSScriptRoot 'models'
$kokoro = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0'
$piper = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en'
$files = [ordered]@{ 'kokoro/voices-v1.0.bin' = "$kokoro/voices-v1.0.bin"; 'kokoro/kokoro-v1.0.onnx' = "$kokoro/kokoro-v1.0.onnx" }
foreach ($v in 'en_GB/alan/medium', 'en_GB/alba/medium', 'en_GB/cori/high', 'en_GB/jenny_dioco/medium', 'en_GB/northern_english_male/medium', 'en_US/hfc_female/medium', 'en_US/lessac/high', 'en_US/sam/medium') {
  $name = ($v -replace '/', '-') + '.onnx'
  $files["piper/$name.json"] = "$piper/$v/$name.json"
  $files["piper/$name"] = "$piper/$v/$name"
}
foreach ($f in $files.Keys) {
  $to = Join-Path $models $f
  if (Test-Path $to) { continue }
  New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
  Write-Host "Downloading $f"
  Invoke-WebRequest $files[$f] -OutFile "$to.part" -UseBasicParsing
  Move-Item "$to.part" $to
}
Write-Host 'Voices are ready.'
