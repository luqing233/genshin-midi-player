param([string]$Dotnet = 'dotnet', [string]$Iscc)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$project = [xml](Get-Content -LiteralPath (Join-Path $root 'desktop/GenshinMidiPlayer.csproj') -Raw)
$version = [string]$project.Project.PropertyGroup.Version
$engine = Get-Content -Raw (Join-Path $root 'engine/package.json') | ConvertFrom-Json
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $version -ne $engine.version) { throw 'Desktop and engine release versions must match (X.Y.Z).' }

if (!$Iscc) {
    $command = Get-Command ISCC.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { $Iscc = $command.Source }
    else {
        $Iscc = @(
            (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6/ISCC.exe')
            (Join-Path $env:LOCALAPPDATA 'Programs/Inno Setup 6/ISCC.exe')
        ) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    }
}
if (!$Iscc) { throw 'Install Inno Setup 6.7+ or provide -Iscc with the compiler path.' }
$Iscc = (Resolve-Path -LiteralPath $Iscc).Path
$releases = (New-Item -ItemType Directory -Force (Join-Path $root 'dist/releases')).FullName
$work = (New-Item -ItemType Directory -Force (Join-Path $root 'artifacts')).FullName
$lock = [IO.FileStream]::new((Join-Path $work "package-$version.lock"), 'OpenOrCreate', 'ReadWrite', 'None', 4096, 'DeleteOnClose')
$stage = Join-Path $releases ([guid]::NewGuid().ToString('N'))
$previous = Join-Path $releases ([guid]::NewGuid().ToString('N'))
$release = Join-Path $releases $version
try {
    & npm.cmd --prefix (Join-Path $root 'engine') test
    if ($LASTEXITCODE) { throw 'Engine tests failed.' }
    & (Join-Path $PSScriptRoot 'smoke.ps1') -Dotnet $Dotnet -ReportDirectory (Join-Path $work 'package-smoke')
    & (Join-Path $PSScriptRoot 'build.ps1') -Dotnet $Dotnet -OutputName "GenshinMidiPlayer-$version"
    $source = Join-Path $root "dist/GenshinMidiPlayer-$version"
    $base = "GenshinMidiPlayer-$version-win-x64"
    New-Item -ItemType Directory -Path $stage | Out-Null
    $installer = Join-Path $stage "$base-Setup.exe"
    $zip = Join-Path $stage "$base-Portable.zip"
    & $Iscc /Qp "/DVersion=$version" "/DSourceDir=$source" "/DOutputDirectory=$stage" (Join-Path $root 'packaging/installer.iss')
    if ($LASTEXITCODE) { throw 'Inno Setup compilation failed.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::CreateFromDirectory($source, $zip, 'Optimal', $true)
    @($installer, $zip) | ForEach-Object {
        $hash = (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant()
        "$hash  $([IO.Path]::GetFileName($_))"
    } | Set-Content -LiteralPath (Join-Path $stage 'SHA256SUMS.txt') -Encoding ascii

    if (Test-Path -LiteralPath $release) { [IO.Directory]::Move($release, $previous) }
    try { [IO.Directory]::Move($stage, $release) }
    catch {
        if (Test-Path -LiteralPath $previous) { [IO.Directory]::Move($previous, $release) }
        throw
    }
    Write-Host "Release files: $release"
} finally {
    $lock.Dispose()
    foreach ($dir in @($stage, $previous)) {
        if (Test-Path -LiteralPath $dir) {
            $item = Get-Item -LiteralPath $dir
            if ($item.Parent.FullName -ne $releases -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected staging directory: $dir" }
            if ($dir -eq $previous -and !(Test-Path -LiteralPath $release)) { throw "Previous release retained at $dir" }
            Remove-Item -LiteralPath $item.FullName -Recurse -Force
        }
    }
}
