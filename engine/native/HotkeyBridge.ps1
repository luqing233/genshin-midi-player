$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class GenshinHotkeyBridge
{
    [DllImport("user32.dll")]
    public static extern short GetAsyncKeyState(int virtualKey);
}
'@

[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()

$hotkeys = [ordered]@{
    0x77 = "F8"
    0x78 = "F9"
    0x79 = "F10"
    0x7A = "F11"
    0x7B = "F12"
}
$pressed = @{}

while ($true) {
    foreach ($entry in $hotkeys.GetEnumerator()) {
        $state = [GenshinHotkeyBridge]::GetAsyncKeyState([int]$entry.Key)
        $isDown = ($state -band 0x8000) -ne 0
        if ($isDown -and -not $pressed.ContainsKey($entry.Key)) {
            $pressed[$entry.Key] = $true
            [Console]::Out.WriteLine("HOTKEY $($entry.Value)")
            [Console]::Out.Flush()
        }
        elseif (-not $isDown -and $pressed.ContainsKey($entry.Key)) {
            $pressed.Remove($entry.Key)
        }
    }
    Start-Sleep -Milliseconds 35
}
