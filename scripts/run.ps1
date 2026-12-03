param([string]$Dotnet='dotnet',[switch]$Game)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if ([IO.Path]::IsPathRooted($Dotnet)) { $env:DOTNET_ROOT=Split-Path $Dotnet -Parent }
$runArgs=@('run','--project',(Join-Path $root 'desktop/GenshinMidiPlayer.csproj'))
if (!$Game) { $runArgs+=@('--','--offline') }
& $Dotnet @runArgs
if ($LASTEXITCODE) { throw "程序退出，代码 $LASTEXITCODE" }
