param([string]$Midi,[string]$Dotnet='dotnet')
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if ([IO.Path]::IsPathRooted($Dotnet)) { $env:DOTNET_ROOT=Split-Path $Dotnet -Parent }
if (!$Midi -or !(Test-Path -LiteralPath $Midi)) { throw '请通过 -Midi 指定验证用 MIDI 文件。' }
& $Dotnet build (Join-Path $root 'desktop/GenshinMidiPlayer.csproj') -c Debug
if ($LASTEXITCODE) { throw '编译失败。' }
$exe=Join-Path $root 'desktop/bin/Debug/net10.0-windows/GenshinMidiPlayer.exe'
$check=Start-Process -FilePath $exe -ArgumentList @('--smoke-test',('"'+$Midi+'"')) -PassThru -WindowStyle Hidden
if (!$check.WaitForExit(180000)) { Stop-Process -Id $check.Id; throw '验证超时。' }
if ($check.ExitCode) { throw "验证失败，请查看 artifacts/desktop-smoke.json（退出码 $($check.ExitCode)）。" }
Get-Content (Join-Path $root 'artifacts/desktop-smoke.json')
