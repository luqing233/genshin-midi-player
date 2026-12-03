$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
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
            using (Process process = Process.GetProcessById((int)pid)) {
                string name = process.ProcessName;
                return name == "YuanShen" || name == "GenshinImpact";
            }
        } catch { return false; }
    }

    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool PostMessageW(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);

    public static void EnsureInputEnabled()
    {
        if (Environment.GetEnvironmentVariable("NO_INPUT") == "1")
            throw new InvalidOperationException("INPUT_DISABLED");
    }

    private static void ValidateKey(int virtualKey)
    {
        if (virtualKey < 'A' || virtualKey > 'Z')
            throw new ArgumentException("INVALID_KEYS");
    }

    public static IntPtr KeyLParam(int virtualKey, bool keyUp)
    {
        ValidateKey(virtualKey);
        uint scanCode = MapVirtualKey((uint)virtualKey, 0);
        if (scanCode == 0) throw new InvalidOperationException("INVALID_SCAN_CODE");
        uint flags = keyUp ? 0xC0000000u : 0u;
        return new IntPtr(unchecked((int)(1u | (scanCode << 16) | flags)));
    }

    // Pin the live process handle so recycled PIDs cannot redirect input.
    public sealed class BackgroundTarget : IDisposable
    {
        public readonly IntPtr Window;
        public readonly int ProcessId;
        private readonly Process process;

        internal BackgroundTarget(Process owner, IntPtr window)
        {
            process = owner;
            IntPtr retainedHandle = process.Handle;
            ProcessId = process.Id;
            Window = window;
            Validate(false);
        }

        public void Validate(bool keyUp)
        {
            try {
                uint owner;
                if (process.HasExited || process.Id != ProcessId || Window == IntPtr.Zero
                    || !IsWindow(Window) || GetWindowThreadProcessId(Window, out owner) == 0
                    || owner != (uint)ProcessId)
                    throw new InvalidOperationException("TARGET_INVALID");
            } catch {
                throw new InvalidOperationException("TARGET_INVALID");
            }
            if (!keyUp && IsIconic(Window))
                throw new InvalidOperationException("TARGET_MINIMIZED");
        }

        public void Send(int virtualKey, bool keyUp)
        {
            EnsureInputEnabled();
            IntPtr keyFlags = KeyLParam(virtualKey, keyUp);
            Validate(keyUp);
            if (!keyUp) {
                EnsureInputEnabled();
                if (!PostMessageW(Window, 0x0006u, new IntPtr(1), IntPtr.Zero))
                    throw new InvalidOperationException("PostMessage error=" + Marshal.GetLastWin32Error() + " WM_ACTIVATE");
                // The target may have exited or minimized after the activation notice.
                Validate(false);
            }
            EnsureInputEnabled();
            if (!PostMessageW(Window, keyUp ? 0x0101u : 0x0100u, new IntPtr(virtualKey), keyFlags))
                throw new InvalidOperationException("PostMessage error=" + Marshal.GetLastWin32Error()
                    + (keyUp ? " WM_KEYUP" : " WM_KEYDOWN"));
        }

        public void Dispose() { process.Dispose(); }
    }

    public static BackgroundTarget FindBackgroundTarget()
    {
        EnsureInputEnabled();
        var processes = new List<Process>();
        BackgroundTarget result = null;
        Process selected = null;
        try {
            processes.AddRange(Process.GetProcessesByName("YuanShen"));
            processes.AddRange(Process.GetProcessesByName("GenshinImpact"));
            IntPtr window = IntPtr.Zero;
            int count = 0;
            foreach (Process candidate in processes) {
                if (candidate.HasExited) continue;
                IntPtr mainWindow = candidate.MainWindowHandle;
                if (mainWindow == IntPtr.Zero) continue;
                count++;
                selected = candidate;
                window = mainWindow;
            }
            if (count == 0) throw new InvalidOperationException("TARGET_NOT_FOUND");
            if (count != 1) throw new InvalidOperationException("TARGET_AMBIGUOUS");
            result = new BackgroundTarget(selected, window);
            return result;
        } finally {
            foreach (Process candidate in processes)
                if (result == null || !Object.ReferenceEquals(candidate, selected)) candidate.Dispose();
        }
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

    public static void Send(byte virtualKey, bool keyUp, bool scanCodeMode)
    {
        EnsureInputEnabled();
        ValidateKey(virtualKey);
        if (!keyUp && !IsGameForeground())
            throw new InvalidOperationException("TARGET_NOT_FOREGROUND");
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
        EnsureInputEnabled();
        if (SendInput(1, inputs, Marshal.SizeOf(typeof(INPUT))) != 1)
            throw new InvalidOperationException("SendInput error=" + Marshal.GetLastWin32Error());
    }
}
'@

$script:held = @{}
$script:targetReady = $false
$script:targetMode = $null
$script:backgroundTarget = $null

function Write-BridgeLine {
    param([string]$Message)
    [Console]::Out.WriteLine(($Message -replace '[\r\n]+', ' '))
    [Console]::Out.Flush()
}

function Get-BridgeError {
    param($Record)
    $errorObject = $Record.Exception
    while ($null -ne $errorObject.InnerException) { $errorObject = $errorObject.InnerException }
    return ($errorObject.Message -replace '[\r\n]+', ' ')
}

function Assert-Mode {
    param([string]$Mode)
    if (@('background', 'scancode', 'virtual') -cnotcontains $Mode) { throw 'INVALID_METHOD' }
}

function Send-Key {
    param([int]$VirtualKey, [bool]$KeyUp, [string]$Mode, $Target)
    Assert-Mode $Mode
    [GenshinKeyBridge]::EnsureInputEnabled()
    if ($VirtualKey -lt 65 -or $VirtualKey -gt 90) { throw 'INVALID_KEYS' }
    if ($Mode -ceq 'background') {
        if ($null -eq $Target) { throw 'TARGET_INVALID' }
        $Target.Send($VirtualKey, $KeyUp)
    } else {
        [GenshinKeyBridge]::Send([byte]$VirtualKey, $KeyUp, ($Mode -ceq 'scancode'))
    }
}

function Release-Key {
    param([int]$VirtualKey)
    $keyId = [string]$VirtualKey
    if ($script:held.ContainsKey($keyId)) {
        $entry = $script:held[$keyId]
        try {
            Send-Key -VirtualKey $VirtualKey -KeyUp $true -Mode $entry.Mode -Target $entry.Target
        } finally {
            # Attempt each paired up at its original target, never at a replacement window.
            $script:held.Remove($keyId)
        }
    }
}

function Release-AllKeys {
    # Return errors instead of throwing, so one failed up cannot skip the other keys.
    foreach ($keyId in @($script:held.Keys)) {
        try { Release-Key -VirtualKey ([int]$keyId) }
        catch { Get-BridgeError $_ }
    }
}

function Clear-BackgroundTarget {
    if ($null -ne $script:backgroundTarget) {
        $script:backgroundTarget.Dispose()
        $script:backgroundTarget = $null
    }
}

function Set-Target {
    param([string]$Mode)
    $script:targetReady = $false
    $script:targetMode = $null
    $releaseErrors = @(Release-AllKeys)
    Clear-BackgroundTarget
    if ($releaseErrors.Count -gt 0) { throw ($releaseErrors -join '; ') }
    Assert-Mode $Mode
    [GenshinKeyBridge]::EnsureInputEnabled()
    if ($Mode -ceq 'background') {
        $script:backgroundTarget = [GenshinKeyBridge]::FindBackgroundTarget()
    }
    $script:targetMode = $Mode
    $script:targetReady = $true
}

function Press-Key {
    param([int]$VirtualKey, [string]$Mode)
    Assert-Mode $Mode
    [GenshinKeyBridge]::EnsureInputEnabled()
    if (!$script:targetReady -or $Mode -cne $script:targetMode) { throw 'TARGET_NOT_READY' }
    if ($Mode -cne 'background' -and ![GenshinKeyBridge]::IsGameForeground()) { return }
    $keyId = [string]$VirtualKey
    if ($script:held.ContainsKey($keyId)) { Release-Key -VirtualKey $VirtualKey }
    $target = if ($Mode -ceq 'background') { $script:backgroundTarget } else { $null }
    Send-Key -VirtualKey $VirtualKey -KeyUp $false -Mode $Mode -Target $target
    # Only a successful down can create an entry. Keep its mode and process identity.
    $script:held[$keyId] = [pscustomobject]@{ Mode = $Mode; Target = $target }
}

function Parse-Keys {
    param([string]$Value)
    if ($Value -ceq '-') { return @() }
    if ($Value -cnotmatch '\A[A-Z](?:,[A-Z])*\z') { throw 'INVALID_KEYS' }
    return $Value.Split(',')
}

function Invoke-BridgeCommand {
    param([string]$Line)
    try {
        $line = $Line.Trim()
        if ($line.Length -eq 0) { return }
        $parts = $line.Split(' ')
        if ($parts[0] -ceq 'TARGET') {
            if ($parts.Count -ne 2) { throw 'INVALID_COMMAND' }
            Set-Target $parts[1]
            Write-BridgeLine 'TARGET_READY'
        } elseif ($parts[0] -ceq 'FRAME') {
            if ($parts.Count -ne 4) { throw 'INVALID_COMMAND' }
            $mode = $parts[3]
            Assert-Mode $mode
            # Validate the entire frame before performing even its first release.
            $releases = @(Parse-Keys $parts[1])
            $presses = @(Parse-Keys $parts[2])
            [GenshinKeyBridge]::EnsureInputEnabled()
            if (!$script:targetReady -or $mode -cne $script:targetMode) { throw 'TARGET_NOT_READY' }
            foreach ($key in $releases) { Release-Key -VirtualKey ([int][char]$key) }
            foreach ($key in $presses) { Press-Key -VirtualKey ([int][char]$key) -Mode $mode }
        } elseif ($line -ceq 'ALLUP') {
            $releaseErrors = @(Release-AllKeys)
            if ($releaseErrors.Count -gt 0) { throw ($releaseErrors -join '; ') }
        } elseif ($line -ceq 'PING') {
            Write-BridgeLine 'PONG'
        } else {
            throw 'INVALID_COMMAND'
        }
    } catch {
        $script:targetReady = $false
        $message = Get-BridgeError $_
        $cleanupErrors = @(Release-AllKeys)
        if ($cleanupErrors.Count -gt 0) { $message += '; cleanup: ' + ($cleanupErrors -join '; ') }
        Write-BridgeLine ('ERROR ' + $message)
    }
}

try {
    Write-BridgeLine 'READY'
    while ($null -ne ($line = [Console]::In.ReadLine())) {
        Invoke-BridgeCommand $line
    }
} catch {
    $script:targetReady = $false
    Write-BridgeLine ('ERROR ' + (Get-BridgeError $_))
} finally {
    $script:targetReady = $false
    $releaseErrors = @(Release-AllKeys)
    Clear-BackgroundTarget
    if ($releaseErrors.Count -gt 0) { Write-BridgeLine ('ERROR ' + ($releaseErrors -join '; ')) }
}
