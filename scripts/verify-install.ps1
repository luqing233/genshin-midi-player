#Requires -RunAsAdministrator
param(
    [Parameter(Mandatory = $true)][string]$ReleaseDirectory,
    [Parameter(Mandatory = $true)][string]$InstallDirectory,
    [switch]$UpgradeInstalled,
    [string]$Midi
)
$ErrorActionPreference = 'Stop'
if (![Environment]::Is64BitProcess) { throw 'Use 64-bit PowerShell to verify the release.' }
$root = Split-Path $PSScriptRoot -Parent
$release = (Get-Item -LiteralPath $ReleaseDirectory).FullName
$version = Split-Path $release -Leaf
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Select a versioned release directory.' }
$base = "GenshinMidiPlayer-$version-win-x64"
$installer = Join-Path $release "$base-Setup.exe"
$zip = Join-Path $release "$base-Portable.zip"
$target = [IO.Path]::GetFullPath($InstallDirectory).TrimEnd('\')
if (![IO.Path]::IsPathRooted($InstallDirectory) -or !$target -or $target.Length -le 3) { throw 'Specify an absolute application directory.' }
$productKey = 'HKLM:\SOFTWARE\GenshinMidiPlayer'
$legacyKey = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\GenshinMidiPlayer'
$uninstallKey = $legacyKey + '_is1'
$desktopLink = Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) '风物琴师.lnk'
function ShortcutTarget([string]$link) {
    if (!(Test-Path -LiteralPath $link)) { return $null }
    $folder = (New-Object -ComObject Shell.Application).NameSpace((Split-Path $link -Parent))
    $item = $folder.ParseName((Split-Path $link -Leaf))
    return $item.ExtendedProperty('System.Link.TargetParsingPath')
}
$hadLink = Test-Path -LiteralPath $desktopLink
if ($hadLink -and (ShortcutTarget $desktopLink) -ne (Join-Path $target 'GenshinMidiPlayer.exe')) {
    throw "Existing desktop shortcut belongs to another application: $desktopLink"
}
$shortcut = Join-Path ([Environment]::GetFolderPath('CommonPrograms')) 'Genshin MIDI Player/风物琴师.lnk'
$registered = (Get-ItemProperty -LiteralPath $productKey -ErrorAction SilentlyContinue).InstallDir
if ($registered) {
    if (!$UpgradeInstalled -or $registered -ne $target) { throw "Existing installation at $registered. Use -UpgradeInstalled with its exact directory to exercise it and reinstall." }
} elseif ((Test-Path -LiteralPath $uninstallKey) -or (Test-Path -LiteralPath $shortcut) -or ((Test-Path -LiteralPath $target) -and (Get-ChildItem -LiteralPath $target -Force))) {
    throw 'Fresh install verification requires an unused directory and no existing registration.'
}

$work = (New-Item -ItemType Directory -Path (Join-Path $root ('artifacts/install-verification/' + [guid]::NewGuid().ToString('N')))).FullName
$settings = Join-Path $env:LOCALAPPDATA 'GenshinMidiPlayer/settings.json'
function SettingsHash {
    if (Test-Path -LiteralPath $settings) { (Get-FileHash -LiteralPath $settings).Hash }
}
$originalSettings = SettingsHash
function RunInstaller([string]$program, [string]$arguments) {
    $log = Join-Path $work ("setup-" + [guid]::NewGuid().ToString('N') + '.log')
    $process = Start-Process -FilePath $program -ArgumentList "$arguments /LOG=`"$log`"" -PassThru -WindowStyle Hidden
    if (!$process.WaitForExit(180000)) { throw "Timed out: $program (PID $($process.Id))" }
    if ($process.ExitCode -ne 0) { throw "$program returned $($process.ExitCode)" }
}
function WaitForUninstall([string[]]$ownedPaths) {
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    do {
        $remaining = @($ownedPaths | Where-Object { Test-Path -LiteralPath $_ })
        if (!$remaining.Count) { break }
        Start-Sleep -Milliseconds 250
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($remaining.Count) { throw "Uninstaller left behind: $($remaining -join ', ')" }
}
function VerifyInstalled([bool]$desktopExpected, [string]$directory = $target) {
    $entry = Get-ItemProperty -LiteralPath $uninstallKey
    $player = Join-Path $directory 'GenshinMidiPlayer.exe'
    $uninstaller = $entry.UninstallString.Trim('"')
    if ($entry.DisplayVersion -ne $version -or (Split-Path $uninstaller -Parent) -ne $directory -or
        (Split-Path $uninstaller -Leaf) -notmatch '^unins\d{3}\.exe$' -or !(Test-Path -LiteralPath $uninstaller) -or
        (Test-Path -LiteralPath $legacyKey) -or
        (Get-ItemProperty -LiteralPath $productKey).InstallDir -ne $directory) { throw 'Invalid uninstall registration.' }
    $menuTarget = ShortcutTarget $shortcut
    if ($menuTarget -ne $player) { throw "Start menu shortcut '$shortcut' targets '$menuTarget', expected '$player'." }
    if ((Test-Path -LiteralPath $desktopLink) -ne $desktopExpected) { throw 'Unexpected desktop shortcut state.' }
    if ($desktopExpected -and (ShortcutTarget $desktopLink) -ne $player) { throw "Invalid desktop shortcut target for '$desktopLink'." }
    foreach ($file in $payload) {
        $installed = Join-Path $directory $file.Relative
        if ((Get-FileHash -LiteralPath $installed).Hash -ne $file.Hash) { throw "Installed file differs: $installed" }
    }
    if ((SettingsHash) -ne $originalSettings) { throw 'User settings changed.' }
}
function Smoke([string]$player, [string]$stage) {
    & (Join-Path $PSScriptRoot 'smoke.ps1') -Executable $player -Midi $Midi -ReportDirectory (Join-Path $work $stage) | Out-Host
}

Start-Transcript -Path (Join-Path $work 'verification.log') | Out-Null
$marker = Join-Path $target ("verify-" + [guid]::NewGuid().ToString('N') + '.txt')
$restoreInstall = $false
try {
    $checks = @(Get-Content -LiteralPath (Join-Path $release 'SHA256SUMS.txt'))
    if ($checks.Count -ne 2) { throw 'Unexpected checksum count.' }
    foreach ($file in @($installer, $zip)) {
        $line = (Get-FileHash -LiteralPath $file).Hash.ToLowerInvariant() + '  ' + [IO.Path]::GetFileName($file)
        if ($checks -cnotcontains $line) { throw "Checksum mismatch: $file" }
    }
    $portable = Join-Path $work 'portable'
    Expand-Archive -LiteralPath $zip -DestinationPath $portable
    $source = (Get-Item -LiteralPath (Join-Path $portable "GenshinMidiPlayer-$version")).FullName
    $payload = @(Get-ChildItem -LiteralPath $source -File -Recurse | ForEach-Object {
        [pscustomobject]@{Relative = $_.FullName.Substring($source.Length + 1); Hash = (Get-FileHash -LiteralPath $_.FullName).Hash}
    })
    foreach ($required in @('runtime\node.exe','LICENSE','engine\src\desktop-rpc.js','GenshinMidiPlayer.exe')) {
        if ($payload.Relative -notcontains $required) { throw "Missing portable file: $required" }
    }
    Smoke (Join-Path $source 'GenshinMidiPlayer.exe') 'portable-smoke'
    Write-Host "Verified portable app and both release hashes."

    $quiet = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
    $installArgs = "$quiet /DIR=`"$target`""
    $finalArgs = if ($hadLink) { "$installArgs /MERGETASKS=desktopicon" } else { $installArgs }
    RunInstaller $installer "$installArgs /MERGETASKS=!desktopicon"
    VerifyInstalled $false
    [IO.File]::WriteAllText($marker, 'Preserve user files')
    Smoke (Join-Path $target 'GenshinMidiPlayer.exe') 'installed-smoke'
    RunInstaller $installer "$installArgs /MERGETASKS=desktopicon"
    VerifyInstalled $true
    RunInstaller $installer "$installArgs /MERGETASKS=!desktopicon"
    VerifyInstalled $false
    RunInstaller $installer "$installArgs /MERGETASKS=desktopicon"
    VerifyInstalled $true
    Write-Host "Verified $($payload.Count) files, registration, and desktop shortcut off/on/off/on."

    $uninstaller = (Get-ItemProperty -LiteralPath $uninstallKey).UninstallString.Trim('"')
    $restoreInstall = [bool]$registered
    RunInstaller $uninstaller $quiet
    $ownedPaths = @($productKey, $uninstallKey, $shortcut, $desktopLink, $uninstaller)
    WaitForUninstall $ownedPaths
    foreach ($file in $payload) {
        if (Test-Path -LiteralPath (Join-Path $target $file.Relative)) { throw "Uninstaller left $($file.Relative)" }
    }
    if ([IO.File]::ReadAllText($marker) -ne 'Preserve user files' -or (SettingsHash) -ne $originalSettings) { throw 'Uninstall changed user data.' }
    Write-Host 'Verified uninstall and user file preservation.'
    $custom = Join-Path $work '自定义 安装路径'
    try {
        RunInstaller $installer "$quiet /DIR=`"$custom`""
        VerifyInstalled $false $custom
        Smoke (Join-Path $custom 'GenshinMidiPlayer.exe') 'custom-path-smoke'
    } finally {
        $customEntry = Get-ItemProperty -LiteralPath $uninstallKey -ErrorAction SilentlyContinue
        if ($customEntry) {
            $customUninstaller = $customEntry.UninstallString.Trim('"')
            if ((Split-Path $customUninstaller -Parent) -eq $custom -and (Split-Path $customUninstaller -Leaf) -match '^unins\d{3}\.exe$') {
                RunInstaller $customUninstaller $quiet
            }
        }
    }
    WaitForUninstall @($custom, $uninstallKey, $productKey)
    Write-Host 'Verified fresh installation, offline playback and uninstall in a Chinese path with spaces.'
    if ($registered) {
        RunInstaller $installer $finalArgs
        VerifyInstalled $hadLink
        Smoke (Join-Path $target 'GenshinMidiPlayer.exe') 'reinstalled-smoke'
        $restoreInstall = $false
        Write-Host "Verified clean install. Retained $version in $target."
    }
    $portableDir = Get-Item -LiteralPath $portable
    if ($portableDir.Parent.FullName -eq $work -and !($portableDir.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $portableDir.FullName -Recurse -Force
    }
    Write-Host "PASS. Reports: $work"
} catch {
    Write-Host "FAIL: $_"
    throw
} finally {
    try {
        if ($restoreInstall) { RunInstaller $installer $finalArgs; VerifyInstalled $hadLink }
        if (Test-Path -LiteralPath $marker) { Remove-Item -LiteralPath $marker }
        if (!$registered -and (Test-Path -LiteralPath $target) -and !(Get-ChildItem -LiteralPath $target -Force)) {
            [IO.Directory]::Delete($target, $false)
        }
    } finally { Stop-Transcript | Out-Null }
}
