param([string]$Dotnet='dotnet',[Parameter(Mandatory=$true)][string]$MakeNsis)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$version=([xml](Get-Content (Join-Path $root 'desktop/GenshinMidiPlayer.csproj') -Raw)).Project.PropertyGroup.Version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw '版本号格式必须为 X.Y.Z。' }
if (!(Test-Path -LiteralPath $MakeNsis)) { throw '找不到 NSIS 编译器。' }
& (Join-Path $PSScriptRoot 'build.ps1') -Dotnet $Dotnet -OutputName "GenshinMidiPlayer-$version"
$source=Join-Path $root "dist/GenshinMidiPlayer-$version"
$release=Join-Path $root "dist/releases/$version"
New-Item -ItemType Directory -Force $release | Out-Null
$base="GenshinMidiPlayer-$version-win-x64"
$installer=Join-Path $release "$base-Setup.exe"
$uninstall=Join-Path $release 'uninstall-files.nsh'
$lines=@(Get-ChildItem -LiteralPath $source -Recurse -File | ForEach-Object {
    'Delete "$INSTDIR\'+[IO.Path]::GetRelativePath($source,$_.FullName)+'"'
})
$lines+=@(Get-ChildItem -LiteralPath $source -Recurse -Directory | Sort-Object { $_.FullName.Length } -Descending | ForEach-Object {
    'RMDir "$INSTDIR\'+[IO.Path]::GetRelativePath($source,$_.FullName)+'"'
})
$lines | Set-Content -LiteralPath $uninstall -Encoding utf8
& $MakeNsis /V2 "/DVERSION=$version" "/DSOURCE_DIR=$source" "/DOUTPUT_FILE=$installer" "/DUNINSTALL_FILES=$uninstall" (Join-Path $root 'packaging/installer.nsi')
if ($LASTEXITCODE) { throw '安装包编译失败。' }
$zip=Join-Path $release "$base-Portable.zip"
Compress-Archive -Path $source -DestinationPath $zip -Force
@($installer,$zip) | ForEach-Object {
    $hash=Get-FileHash -LiteralPath $_ -Algorithm SHA256
    "$($hash.Hash.ToLowerInvariant())  $([IO.Path]::GetFileName($_))"
} | Set-Content (Join-Path $release 'SHA256SUMS.txt') -Encoding ascii
Write-Host "发行文件：$release"
