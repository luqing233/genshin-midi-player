$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class GenshinKeyBridge
{
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    public static bool IsGameForeground()
    {
        uint pid;
        GetWindowThreadProcessId(GetForegroundWindow(), out pid);
        try {
            string name = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName;
            return name == "YuanShen" || name == "GenshinImpact";
        } catch { return false; }
    }
    private const uint INPUT_KEYBOARD = 1;
    private const uint KEYEVENTF_KEYUP = 0x0002;
    private const uint KEYEVENTF_SCANCODE = 0x0008;

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT
    {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT
    {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct HARDWAREINPUT
    {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct INPUTUNION
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT
    {
        public uint type;
        public INPUTUNION u;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint cInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    private static extern uint MapVirtualKey(uint uCode, uint uMapType);

    public static bool Send(byte virtualKey, bool keyUp, bool scanCodeMode)
    {
        ushort scanCode = (ushort)MapVirtualKey(virtualKey, 0);
        uint flags = keyUp ? KEYEVENTF_KEYUP : 0;
        if (scanCodeMode)
        {
            flags |= KEYEVENTF_SCANCODE;
        }

        INPUT input = new INPUT
        {
            type = INPUT_KEYBOARD,
            u = new INPUTUNION
            {
                ki = new KEYBDINPUT
                {
                    wVk = virtualKey,
                    wScan = scanCode,
                    dwFlags = flags,
                    time = 0,
                    dwExtraInfo = IntPtr.Zero
                }
            }
        };

        INPUT[] inputs = new INPUT[] { input };
        return SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT))) == 1;
    }

    public static string GetLastError()
    {
        return Marshal.GetLastWin32Error().ToString();
    }
}
'@

$held = @{}

function Send-Key {
    param(
        [int]$VirtualKey,
        [bool]$KeyUp,
        [string]$Mode
    )

    $scanCodeMode = $Mode -eq "scancode"
    $sent = [GenshinKeyBridge]::Send([byte]$VirtualKey, $KeyUp, $scanCodeMode)
    if (-not $sent) {
        [Console]::Out.WriteLine("ERROR SendInput failed: $([GenshinKeyBridge]::GetLastError())")
        [Console]::Out.Flush()
    }
}

function Release-Key {
    param([int]$VirtualKey)

    $keyId = [string]$VirtualKey
    if ($held.ContainsKey($keyId)) {
        Send-Key -VirtualKey $VirtualKey -KeyUp $true -Mode $held[$keyId]
        $held.Remove($keyId)
    }
}

function Press-Key {
    param(
        [int]$VirtualKey,
        [string]$Mode
    )

    if (-not [GenshinKeyBridge]::IsGameForeground()) { return }
    $keyId = [string]$VirtualKey
    if ($held.ContainsKey($keyId)) {
        Release-Key -VirtualKey $VirtualKey
    }
    Send-Key -VirtualKey $VirtualKey -KeyUp $false -Mode $Mode
    $held[$keyId] = $Mode
}

function Parse-Keys {
    param([string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value) -or $Value -eq "-") {
        return @()
    }
    return $Value.Split(',')
}

[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()

$line = [Console]::In.ReadLine()
while ($null -ne $line) {
    $line = $line.Trim()

    if ($line.StartsWith("FRAME ")) {
        $parts = $line.Split(' ')
        if ($parts.Count -ge 4) {
            $mode = if ($parts[3] -eq "virtual") { "virtual" } else { "scancode" }
            foreach ($key in (Parse-Keys $parts[1])) {
                if ($key.Length -gt 0) {
                    Release-Key -VirtualKey ([int][char]$key.ToUpperInvariant()[0])
                }
            }
            foreach ($key in (Parse-Keys $parts[2])) {
                if ($key.Length -gt 0) {
                    Press-Key -VirtualKey ([int][char]$key.ToUpperInvariant()[0]) -Mode $mode
                }
            }
        }
    }
    elseif ($line -eq "ALLUP") {
        foreach ($entry in @($held.GetEnumerator())) {
            Release-Key -VirtualKey ([int]$entry.Key)
        }
    }
    elseif ($line -eq "PING") {
        [Console]::Out.WriteLine("PONG")
        [Console]::Out.Flush()
    }

    $line = [Console]::In.ReadLine()
}

foreach ($entry in @($held.GetEnumerator())) {
    Release-Key -VirtualKey ([int]$entry.Key)
}
