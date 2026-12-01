param([string]$Dotnet='dotnet',[switch]$DebugOnly)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if ($DebugOnly) {
    & $Dotnet build (Join-Path $root 'desktop/GenshinMidiPlayer.csproj') -c Debug
    if ($LASTEXITCODE) { throw '桌面编译失败。' }
    exit
}
$out=Join-Path $root 'dist/GenshinMidiPlayer'
if (Test-Path -LiteralPath $out) {
    $resolved=(Resolve-Path -LiteralPath $out).Path
    if ($resolved -ne [IO.Path]::GetFullPath((Join-Path $root 'dist/GenshinMidiPlayer'))) { throw '发布目录校验失败。' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
& $Dotnet publish (Join-Path $root 'desktop/GenshinMidiPlayer.csproj') -c Release -r win-x64 --self-contained true -o $out
if ($LASTEXITCODE) { throw '桌面发布失败。' }
foreach ($name in @('engine','assets','runtime')) { New-Item -ItemType Directory -Path (Join-Path $out $name) -Force | Out-Null }
foreach ($name in @('src','native','public')) { Copy-Item (Join-Path $root "engine/$name") (Join-Path $out 'engine') -Recurse -Force }
Copy-Item (Join-Path $root 'engine/package.json') (Join-Path $out 'engine') -Force
Copy-Item (Join-Path $root 'assets/*') (Join-Path $out 'assets') -Recurse -Force
Copy-Item (Get-Command node.exe).Source (Join-Path $out 'runtime/node.exe') -Force
Copy-Item (Join-Path $root 'third-party/NODE-LICENSE.txt') (Join-Path $out 'runtime/NODE-LICENSE.txt') -Force
Copy-Item (Join-Path $root 'README.md') $out -Force
Copy-Item (Join-Path $root 'MIGRATION.md') $out -Force
Write-Host "发布完成：$out\GenshinMidiPlayer.exe"
