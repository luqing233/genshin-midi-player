param(
    [string]$Midi,
    [string]$Dotnet = 'dotnet',
    [string]$Executable,
    [string]$ReportDirectory
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if (!$Midi) { $Midi = Join-Path $root 'engine/test/fixtures/reference/inputs/4.mid' }
$Midi = (Resolve-Path -LiteralPath $Midi).Path
if (!$ReportDirectory) { $ReportDirectory = Join-Path $root 'artifacts' }
$ReportDirectory = (New-Item -ItemType Directory -Path $ReportDirectory -Force).FullName

if (!$Executable) {
    $checkOutput = Join-Path $root 'artifacts/desktop-smoke-bin'
    & $Dotnet build (Join-Path $root 'desktop/GenshinMidiPlayer.csproj') -c Debug -o $checkOutput
    if ($LASTEXITCODE) { throw 'Desktop smoke build failed.' }
    $Executable = Join-Path $checkOutput 'GenshinMidiPlayer.exe'
}

$report = Join-Path $ReportDirectory 'desktop-smoke.json'
if (Test-Path -LiteralPath $report) { Remove-Item -LiteralPath $report }
$previous = $env:GENSHIN_MIDI_SMOKE_DIR
try {
    $env:GENSHIN_MIDI_SMOKE_DIR = $ReportDirectory
    $check = Start-Process -FilePath (Resolve-Path -LiteralPath $Executable).Path -PassThru -WindowStyle Hidden -ArgumentList @('--smoke-test', ('"' + $Midi + '"'))
    if (!$check.WaitForExit(180000)) {
        Stop-Process -Id $check.Id
        throw 'Desktop smoke check timed out.'
    }
    if (!(Test-Path -LiteralPath $report)) { throw "Missing smoke report: $report (exit $($check.ExitCode))" }
    $result = Get-Content -Raw -Encoding UTF8 -LiteralPath $report | ConvertFrom-Json
    if ($check.ExitCode -ne 0 -or !$result.ok) { throw "Desktop smoke failed: $($result.error)" }
    $result
} finally {
    $env:GENSHIN_MIDI_SMOKE_DIR = $previous
}
