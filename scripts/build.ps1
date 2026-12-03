param([string]$Dotnet='dotnet',[switch]$DebugOnly,[ValidatePattern('^[A-Za-z0-9][A-Za-z0-9_.-]*$')][string]$OutputName='GenshinMidiPlayer')
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if ($DebugOnly) {
    & $Dotnet build (Join-Path $root 'desktop/GenshinMidiPlayer.csproj') -c Debug
    if ($LASTEXITCODE) { throw '桌面编译失败。' }
    return
}
$node = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$runtime = & $node -p "process.arch + ':' + process.versions.node"
if ($LASTEXITCODE -or $runtime -notmatch '^x64:(\d+)\.' -or [int]$Matches[1] -lt 20) {
    throw 'The win-x64 release requires an x64 Node.js runtime, version 20 or newer.'
}
if ($OutputName.TrimEnd('.') -in @('releases','') -or $OutputName.EndsWith('.')) { throw 'Invalid build output name.' }
$out=Join-Path $root "dist/$OutputName"
if (Test-Path -LiteralPath $out) {
    $resolved=(Resolve-Path -LiteralPath $out).Path
    if ((Get-Item -LiteralPath $out).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Refusing a linked output directory.' }
    if ($resolved -ne [IO.Path]::GetFullPath((Join-Path $root "dist/$OutputName"))) { throw '发布目录校验失败。' }
    $running=Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($resolved+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase) }
    if ($running) { throw '发布目录中的程序仍在运行。请关闭程序，或通过 -OutputName 指定另一个发布目录。' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
& $Dotnet publish (Join-Path $root 'desktop/GenshinMidiPlayer.csproj') -c Release -r win-x64 --self-contained true -p:DebugType=None -p:DebugSymbols=false -o $out
if ($LASTEXITCODE) { throw '桌面发布失败。' }
foreach ($name in @('engine','assets','runtime')) { New-Item -ItemType Directory -Path (Join-Path $out $name) -Force | Out-Null }
foreach ($name in @('src','native')) { Copy-Item (Join-Path $root "engine/$name") (Join-Path $out 'engine') -Recurse -Force }
Copy-Item (Join-Path $root 'engine/package.json') (Join-Path $out 'engine') -Force
Copy-Item (Join-Path $root 'assets/*') (Join-Path $out 'assets') -Recurse -Force
Copy-Item -LiteralPath $node -Destination (Join-Path $out 'runtime/node.exe') -Force
Copy-Item (Join-Path $root 'third-party/NODE-LICENSE.txt') (Join-Path $out 'runtime/NODE-LICENSE.txt') -Force
Copy-Item (Join-Path $root 'third-party') $out -Recurse -Force
Copy-Item (Join-Path $root 'README.md') $out -Force
Copy-Item (Join-Path $root 'LICENSE') $out -Force
Copy-Item (Join-Path $root 'docs') $out -Recurse -Force
Write-Host "发布完成：$out\GenshinMidiPlayer.exe"
