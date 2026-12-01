param([string]$Midi,[string]$Dotnet='dotnet')
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if ([IO.Path]::IsPathRooted($Dotnet)) { $env:DOTNET_ROOT=Split-Path $Dotnet -Parent }
if (!$Midi -or !(Test-Path -LiteralPath $Midi)) { throw '请通过 -Midi 指定验证用 MIDI 文件。' }
$checkOutput=Join-Path $root 'artifacts/desktop-smoke-bin'
& $Dotnet build (Join-Path $root 'desktop/GenshinMidiPlayer.csproj') -c Debug -o $checkOutput
if ($LASTEXITCODE) { throw '编译失败。' }
$exe=Join-Path $checkOutput 'GenshinMidiPlayer.exe'
$report=Join-Path $root 'artifacts/desktop-smoke.json'
if (Test-Path -LiteralPath $report) { Remove-Item -LiteralPath $report }
$check=Start-Process -FilePath $exe -ArgumentList @('--smoke-test',('"'+$Midi+'"')) -PassThru -WindowStyle Hidden -RedirectStandardError (Join-Path $root 'artifacts/desktop-smoke.stderr.log')
if (!$check.WaitForExit(180000)) { Stop-Process -Id $check.Id; throw '验证超时。' }
if ($check.ExitCode) { throw "验证失败，请查看 artifacts/desktop-smoke.stderr.log 和 desktop-smoke.json（退出码 $($check.ExitCode)）。" }
if (!(Test-Path -LiteralPath $report) -or !(Get-Content -LiteralPath $report -Raw | ConvertFrom-Json).ok) { throw '未生成成功的验证报告。' }
Get-Content -LiteralPath $report
