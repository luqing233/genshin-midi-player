$ErrorActionPreference = 'Stop'
$bridgePath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../native/KeyBridge.ps1'))
$originalNoInput = $env:NO_INPUT
$originalOutput = [Console]::Out
$checks = New-Object 'System.Collections.Generic.List[string]'
$script:assertions = 0
$windows = New-Object 'System.Collections.Generic.List[IDisposable]'
$failure = $null

function Assert-Check {
    param([bool]$Condition, [string]$Message)
    $script:assertions++
    if (!$Condition) { throw $Message }
}

function Replace-Once {
    param([string]$Source, [string]$Pattern, [string]$Replacement)
    $regex = [regex]::new($Pattern)
    Assert-Check ($regex.Matches($Source).Count -eq 1) ('Unsafe or stale native substitution: ' + $Pattern)
    return $regex.Replace($Source, $Replacement, 1)
}

try {
    $tokens = $null
    $parseErrors = $null
    $ast = [Management.Automation.Language.Parser]::ParseFile($bridgePath, [ref]$tokens, [ref]$parseErrors)
    Assert-Check ($parseErrors.Count -eq 0) 'Runtime PowerShell parse failed.'
    $source = $ast.Extent.Text
    $addTypes = @($ast.FindAll({ param($node)
        $node -is [Management.Automation.Language.CommandAst] -and $node.GetCommandName() -eq 'Add-Type'
    }, $true))
    Assert-Check ($addTypes.Count -eq 1) 'Expected one embedded runtime C# definition.'
    $native = $addTypes[0].CommandElements[-1].Value
    Assert-Check ($native -match 'Process.GetProcessesByName\("YuanShen"\)' -and
        $native -match 'Process.GetProcessesByName\("GenshinImpact"\)' -and
        ([regex]::Matches($native, 'GetProcessesByName\(').Count -eq 2)) 'Target whitelist changed.'
    Assert-Check ($native -match 'count == 0.*TARGET_NOT_FOUND' -and
        $native -match 'count != 1.*TARGET_AMBIGUOUS') 'Unique target selection checks missing.'
    Assert-Check ($native -match 'process.Handle' -and $native -match 'process.HasExited' -and
        $native -match 'owner != \(uint\)ProcessId') 'Pinned process/window identity checks missing.'
    Assert-Check ($source -notmatch 'SetForegroundWindow|ShowWindow|AttachThreadInput|Start-Sleep|Thread.Sleep|test-background-') 'Forbidden runtime fallback or probe dependency.'
    $backgroundCode = [regex]::Match($native, '(?s)public sealed class BackgroundTarget.*?public static BackgroundTarget FindBackgroundTarget').Value
    Assert-Check ($backgroundCode -notmatch 'SendInput|GetProcessesByName|GetProcessById') 'Background sends must not enumerate or fall back to SendInput.'
    $foregroundCode = [regex]::Match($native, '(?s)public static bool IsGameForeground\(\).*?\n    \}').Value
    Assert-Check ($foregroundCode -match 'GetForegroundWindow' -and $foregroundCode -match 'GetProcessById' -and
        $foregroundCode -match 'name == "YuanShen" \|\| name == "GenshinImpact"') 'Foreground whitelist guard missing.'

    # Compile the untouched C# separately; invoke only its pure lParam helper.
    Add-Type -TypeDefinition ('namespace KeyBridgeOriginalCompileCheck {' + [Environment]::NewLine + $native + [Environment]::NewLine + '}')

    # Stub selection and SendInput; guard real posts with hidden-window ownership checks.
    $native = Replace-Once $native '(?s)public static bool IsGameForeground\(\).*?\n    \}' @'
public static bool IsGameForeground() { return KeyBridgeCheckHost.ForegroundIsGame; }
'@
    $native = Replace-Once $native '(?s)public static BackgroundTarget FindBackgroundTarget\(\).*?\n    \}' @'
public static BackgroundTarget FindBackgroundTarget() { return KeyBridgeCheckHost.SelectTarget(); }
'@
    $native = Replace-Once $native '\[DllImport\("user32.dll", SetLastError = true, CharSet = CharSet.Unicode\)\]\s*private static extern bool PostMessageW\(IntPtr window, uint message, IntPtr wParam, IntPtr lParam\);' @'
private static bool PostMessageW(IntPtr window, uint message, IntPtr wParam, IntPtr lParam)
    { return KeyBridgeCheckHost.Post(window, message, wParam, lParam); }
'@
    $native = Replace-Once $native '\[DllImport\("user32.dll", SetLastError = true\)\]\s*private static extern uint SendInput\(uint cInputs, INPUT\[\] pInputs, int cbSize\);' @'
private static uint SendInput(uint cInputs, INPUT[] pInputs, int cbSize)
    { return KeyBridgeCheckHost.RecordSend(pInputs[0].u.ki.wVk, pInputs[0].u.ki.dwFlags); }
'@
    Assert-Check ($native -notmatch 'extern.*SendInput|GetProcessesByName\(') 'Offline native isolation failed.'

    Add-Type -AssemblyName System.Windows.Forms
    $hostCode = @'
public sealed class KeyBridgeCheckMessage
{
    public long Window;
    public uint Message;
    public long Key, Flags;
}

public sealed class KeyBridgeCheckWriter : System.IO.StringWriter
{
    public int Flushes;
    public override void Flush() { Flushes++; base.Flush(); }
}

public sealed class KeyBridgeCheckWindow : System.Windows.Forms.Form
{
    public readonly List<KeyBridgeCheckMessage> Messages = new List<KeyBridgeCheckMessage>();
    public KeyBridgeCheckWindow()
    {
        ShowInTaskbar = false;
        StartPosition = System.Windows.Forms.FormStartPosition.Manual;
        Location = new System.Drawing.Point(-32000, -32000);
        Size = new System.Drawing.Size(32, 32);
        // Creating the handle does not show or activate the form.
        IntPtr window = Handle;
        KeyBridgeCheckHost.Register(window);
    }
    protected override void WndProc(ref System.Windows.Forms.Message message)
    {
        if (message.Msg == 0x0006 || message.Msg == 0x0100 || message.Msg == 0x0101) {
            Messages.Add(new KeyBridgeCheckMessage { Window = message.HWnd.ToInt64(),
                Message = (uint)message.Msg, Key = message.WParam.ToInt64(), Flags = message.LParam.ToInt64() });
            // Swallow activation/keyboard notifications; never let WinForms focus a control.
            message.Result = IntPtr.Zero;
            return;
        }
        base.WndProc(ref message);
    }
}

public static class KeyBridgeCheckHost
{
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern uint MapVirtualKeyW(uint key, uint mapType);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool PostMessageW(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern void SetLastError(uint error);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongW")] private static extern int SetWindowLong(IntPtr window, int index, int value);
    private static readonly HashSet<IntPtr> allowed = new HashSet<IntPtr>();
    public static readonly List<KeyBridgeCheckMessage> Attempts = new List<KeyBridgeCheckMessage>();
    public static readonly List<KeyBridgeCheckMessage> Sends = new List<KeyBridgeCheckMessage>();
    public static GenshinKeyBridge.BackgroundTarget Selected;
    public static string SelectionError;
    public static bool ForegroundIsGame;
    public static int Selections;
    public static uint FailMessage;
    public static long FailKey;
    public static int ActualPosts;
    public static int RejectedPosts;

    private static void AssertOwnHiddenWindow(IntPtr window)
    {
        uint owner;
        if (GetWindowThreadProcessId(window, out owner) == 0 || owner != (uint)Process.GetCurrentProcess().Id
            || IsWindowVisible(window)) throw new InvalidOperationException("OFFLINE_WINDOW_SAFETY_ASSERTION");
    }
    public static void Register(IntPtr window) { AssertOwnHiddenWindow(window); allowed.Add(window); }
    public static void AssertAllowed(IntPtr window)
    {
        AssertOwnHiddenWindow(window);
        if (!allowed.Contains(window)) throw new InvalidOperationException("OFFLINE_UNREGISTERED_WINDOW");
    }
    public static GenshinKeyBridge.BackgroundTarget SelectTarget()
    {
        Selections++;
        if (!String.IsNullOrEmpty(SelectionError)) throw new InvalidOperationException(SelectionError);
        if (Selected == null) throw new InvalidOperationException("TARGET_NOT_FOUND");
        AssertAllowed(Selected.Window);
        Selected.Validate(false);
        return Selected;
    }
    public static uint RecordSend(int key, uint flags)
    {
        Sends.Add(new KeyBridgeCheckMessage { Key = key, Flags = flags });
        return 1; // In-memory substitute only, never calls native SendInput.
    }
    public static bool Post(IntPtr window, uint message, IntPtr key, IntPtr flags)
    {
        try { AssertAllowed(window); }
        catch { RejectedPosts++; throw; }
        Attempts.Add(new KeyBridgeCheckMessage { Window = window.ToInt64(), Message = message,
            Key = key.ToInt64(), Flags = flags.ToInt64() });
        if (message == FailMessage && (FailKey == 0 || key.ToInt64() == FailKey)) {
            SetLastError(5);
            return false;
        }
        bool posted = PostMessageW(window, message, key, flags);
        if (posted) ActualPosts++;
        return posted;
    }
    public static void SetMinimizedStyle(IntPtr window, bool minimized)
    {
        AssertAllowed(window);
        int style = GetWindowLong(window, -16);
        SetWindowLong(window, -16, minimized ? style | 0x20000000 : style & ~0x20000000);
        if (IsIconic(window) != minimized) throw new InvalidOperationException("OFFLINE_MINIMIZED_STYLE_FAILED");
    }
}
'@
    Add-Type -TypeDefinition ($native + [Environment]::NewLine + $hostCode) -ReferencedAssemblies System.Windows.Forms,System.Drawing

    # Load functions and state via AST without running the production stdin loop.
    $stateNames = @('script:held', 'script:targetReady', 'script:targetMode', 'script:backgroundTarget')
    $loadedStates = 0
    foreach ($statement in $ast.EndBlock.Statements) {
        if ($statement -is [Management.Automation.Language.FunctionDefinitionAst]) {
            . ([scriptblock]::Create($statement.Extent.Text))
        } elseif ($statement -is [Management.Automation.Language.AssignmentStatementAst] -and
            $stateNames -contains $statement.Left.VariablePath.UserPath) {
            . ([scriptblock]::Create($statement.Extent.Text))
            $loadedStates++
        }
    }
    Assert-Check ($loadedStates -eq 4) 'Runtime state AST changed.'
    $runtimeTry = $ast.EndBlock.Statements[-1]
    Assert-Check ($runtimeTry -is [Management.Automation.Language.TryStatementAst] -and
        $null -ne $runtimeTry.Finally -and $runtimeTry.Body.Extent.Text -match 'Console\]::In.ReadLine' -and
        $runtimeTry.Finally.Extent.Text -match 'Release-AllKeys' -and
        $runtimeTry.Finally.Extent.Text -match 'Clear-BackgroundTarget') 'EOF/read-error finally cleanup missing.'
    foreach ($key in 65..90) {
        $down = [int64](1 -bor ([KeyBridgeCheckHost]::MapVirtualKeyW($key, 0) -shl 16))
        $up = $down -bor [int64]-1073741824
        Assert-Check ([KeyBridgeOriginalCompileCheck.GenshinKeyBridge]::KeyLParam($key, $false).ToInt64() -eq $down) 'Untouched runtime key-down lParam mismatch.'
        Assert-Check ([KeyBridgeOriginalCompileCheck.GenshinKeyBridge]::KeyLParam($key, $true).ToInt64() -eq $up) 'Untouched runtime key-up lParam mismatch.'
    }
    $checks.Add('Untouched C# compilation, all A-Z lParams, AST loading, whitelist, no fallback and EOF structure')

    function New-OwnedTarget {
        param($Window)
        [KeyBridgeCheckHost]::AssertAllowed($Window.Handle)
        $constructor = [GenshinKeyBridge+BackgroundTarget].GetConstructor(
            [Reflection.BindingFlags]'Instance,NonPublic', $null, [type[]]@([Diagnostics.Process], [IntPtr]), $null)
        Assert-Check ($null -ne $constructor) 'Private test binding constructor unavailable.'
        return $constructor.Invoke([object[]]@([Diagnostics.Process]::GetCurrentProcess(), $Window.Handle))
    }
    function Clear-Observations {
        [Windows.Forms.Application]::DoEvents()
        foreach ($window in $windows) { $window.Messages.Clear() }
        [KeyBridgeCheckHost]::Attempts.Clear()
        [KeyBridgeCheckHost]::Sends.Clear()
    }
    $writer = New-Object KeyBridgeCheckWriter
    function Expect-ProtocolAction {
        param([scriptblock]$Action, [string]$Label, [string]$Expected = '')
        $null = $writer.GetStringBuilder().Clear()
        $flushes = $writer.Flushes
        [Console]::SetOut($writer)
        try { $pipelineOutput = @(& $Action) }
        finally { [Console]::SetOut($originalOutput) }
        Assert-Check ($pipelineOutput.Count -eq 0) ('Unexpected pipeline output: ' + $Label)
        $actual = $writer.ToString().TrimEnd([char[]]"`r`n")
        Assert-Check ($actual -ceq $Expected) ("Protocol mismatch for '$Label': '$actual' != '$Expected'")
        Assert-Check (($writer.Flushes - $flushes) -eq [int]($Expected.Length -gt 0)) ('Protocol flush mismatch: ' + $Label)
        [Windows.Forms.Application]::DoEvents()
    }
    function Expect-Command {
        param([string]$Command, [string]$Expected = '')
        Expect-ProtocolAction { Invoke-BridgeCommand $Command } $Command $Expected
    }
    function Expect-Throw {
        param([scriptblock]$Action, [string]$Token)
        $caught = $null
        try { & $Action } catch { $caught = Get-BridgeError $_ }
        Assert-Check ($null -ne $caught -and $caught.Contains($Token)) ('Expected failure: ' + $Token + '; got: ' + $caught)
    }
    function Bind-OwnedTarget {
        param($Window)
        [KeyBridgeCheckHost]::Selected = New-OwnedTarget $Window
        Expect-Command 'TARGET background' 'TARGET_READY'
        return $script:backgroundTarget
    }
    function Assert-Messages {
        param($Window, [string[]]$Expected)
        [Windows.Forms.Application]::DoEvents()
        $actual = @($Window.Messages | ForEach-Object { '{0}:{1}' -f $_.Message, $_.Key })
        Assert-Check (($actual -join ',') -ceq ($Expected -join ',')) ('Message sequence mismatch: ' + ($actual -join ','))
        foreach ($message in $Window.Messages) {
            if ($message.Message -eq 6) {
                Assert-Check ($message.Key -eq 1 -and $message.Flags -eq 0) 'Invalid WM_ACTIVATE/WA_ACTIVE.'
            } else {
                $expectedFlags = [GenshinKeyBridge]::KeyLParam([int]$message.Key, ($message.Message -eq 257)).ToInt64()
                Assert-Check ($message.Flags -eq $expectedFlags) 'Received lParam differs from signed native lParam.'
                Assert-Check (($message.Flags -band 0xFFFF) -eq 1 -and (($message.Flags -shr 16) -band 0xFF) -gt 0) 'Invalid repeat/scan bits.'
                Assert-Check ((($message.Flags -shr 30) -band 3) -eq $(if ($message.Message -eq 257) { 3 } else { 0 })) 'Invalid transition/previous bits.'
                if ($message.Message -eq 257) { Assert-Check ($message.Flags -lt 0) 'Key-up lParam must be signed.' }
            }
        }
    }

    $env:NO_INPUT = '0'
    $foregroundBefore = [KeyBridgeCheckHost]::GetForegroundWindow().ToInt64()
    $windowA = New-Object KeyBridgeCheckWindow
    $windowB = New-Object KeyBridgeCheckWindow
    $windows.Add($windowA)
    $windows.Add($windowB)
    Clear-Observations
    $readyStatement = [scriptblock]::Create($runtimeTry.Body.Statements[0].Extent.Text)
    Expect-ProtocolAction $readyStatement 'startup handshake without stdin loop' 'READY'
    Expect-Command 'PING' 'PONG'
    Expect-Command 'FRAME - A background' 'ERROR TARGET_NOT_READY'
    foreach ($token in @('TARGET_NOT_FOUND', 'TARGET_AMBIGUOUS', 'TARGET_MINIMIZED', 'TARGET_INVALID')) {
        [KeyBridgeCheckHost]::SelectionError = $token
        Expect-Command 'TARGET background' ('ERROR ' + $token)
        Expect-Command 'FRAME - A background' 'ERROR TARGET_NOT_READY'
    }
    [KeyBridgeCheckHost]::SelectionError = "TARGET_INVALID`r`ndetail"
    Expect-Command 'TARGET background' 'ERROR TARGET_INVALID detail'
    [KeyBridgeCheckHost]::SelectionError = $null
    Assert-Check ([KeyBridgeCheckHost]::ActualPosts -eq 0) 'Failed TARGET must not send input.'
    $checks.Add('TARGET failure tokens, single-line errors and initial/failure down lock')

    $target = Bind-OwnedTarget $windowA
    Assert-Messages $windowA @()
    $selectionCount = [KeyBridgeCheckHost]::Selections
    Expect-Command 'FRAME - A,S,D background'
    Assert-Check ($script:held.Count -eq 3) 'Chord did not track three successful downs.'
    Expect-Command 'FRAME - A,A background'
    Expect-Command 'FRAME S S background'
    Assert-Messages $windowA @('6:1','256:65','6:1','256:83','6:1','256:68',
        '257:65','6:1','256:65','257:65','6:1','256:65','257:83','6:1','256:83')
    Assert-Check ([KeyBridgeCheckHost]::Selections -eq $selectionCount) 'FRAME reselected a target.'
    Clear-Observations
    Expect-Command 'ALLUP'
    Assert-Check ($script:held.Count -eq 0 -and $windowA.Messages.Count -eq 3) 'ALLUP did not clear the chord.'
    Assert-Check ((@($windowA.Messages | Where-Object Message -ne 257).Count -eq 0) -and
        ((@($windowA.Messages.Key | Sort-Object) -join ',') -eq '65,68,83')) 'ALLUP must release every original key exactly once.'
    Expect-Command 'ALLUP'
    Assert-Check ($windowA.Messages.Count -eq 3) 'Empty ALLUP sent extra keys.'
    $checks.Add('Real PostMessage activation/down/up order, signed lParam, chords, repeats and ALLUP')

    Clear-Observations
    Expect-Command 'FRAME - A,S background'
    [KeyBridgeCheckHost]::SetMinimizedStyle($windowA.Handle, $true)
    Clear-Observations
    Expect-Command 'FRAME A D background' 'ERROR TARGET_MINIMIZED'
    Assert-Messages $windowA @('257:65','257:83')
    Assert-Check ($script:held.Count -eq 0 -and !$script:targetReady) 'Minimized frame did not clean up and lock.'
    [KeyBridgeCheckHost]::SetMinimizedStyle($windowA.Handle, $false)
    Expect-Command 'FRAME - D background' 'ERROR TARGET_NOT_READY'
    $checks.Add('Minimized down rejection, minimized up cleanup and no automatic resume')

    foreach ($failureMessage in @(6, 256)) {
        $target = Bind-OwnedTarget $windowA
        Clear-Observations
        [KeyBridgeCheckHost]::FailMessage = $failureMessage
        [KeyBridgeCheckHost]::FailKey = 0
        $messageName = if ($failureMessage -eq 6) { 'WM_ACTIVATE' } else { 'WM_KEYDOWN' }
        Expect-Command 'FRAME - A background' ('ERROR PostMessage error=5 ' + $messageName)
        Assert-Check ($script:held.Count -eq 0) 'Failed down registered as held.'
        [KeyBridgeCheckHost]::FailMessage = 0
        if ($failureMessage -eq 6) { Assert-Messages $windowA @() } else { Assert-Messages $windowA @('6:1') }
        Expect-Command 'PING' 'PONG'
        Expect-Command 'ALLUP'
        Expect-Command 'FRAME - S background' 'ERROR TARGET_NOT_READY'
    }
    $target = Bind-OwnedTarget $windowA
    Clear-Observations
    [KeyBridgeCheckHost]::FailMessage = 256
    [KeyBridgeCheckHost]::FailKey = 83
    Expect-Command 'FRAME - A,S,D background' 'ERROR PostMessage error=5 WM_KEYDOWN'
    [KeyBridgeCheckHost]::FailMessage = 0
    Assert-Messages $windowA @('6:1','256:65','6:1','257:65')
    Assert-Check ($script:held.Count -eq 0) 'Mid-chord failure left held keys.'
    $checks.Add('Activation/down failures, partial-chord cleanup and lock until successful TARGET')

    $target = Bind-OwnedTarget $windowA
    Expect-Command 'FRAME - A,S background'
    Clear-Observations
    [KeyBridgeCheckHost]::FailMessage = 257
    [KeyBridgeCheckHost]::FailKey = 65
    Expect-Command 'ALLUP' 'ERROR PostMessage error=5 WM_KEYUP'
    Assert-Check ([KeyBridgeCheckHost]::Attempts.Count -eq 2 -and $script:held.Count -eq 0) 'One failed up skipped another held key.'
    Assert-Messages $windowA @('257:83')
    [KeyBridgeCheckHost]::FailMessage = 0
    $target = Bind-OwnedTarget $windowA
    Expect-Command 'FRAME - A,S background'
    Clear-Observations
    [KeyBridgeCheckHost]::FailMessage = 257
    Expect-Command 'FRAME - A background' 'ERROR PostMessage error=5 WM_KEYUP'
    Assert-Check ([KeyBridgeCheckHost]::Attempts.Count -eq 2) 'Repeated-key up failure skipped chord cleanup.'
    Assert-Messages $windowA @('257:83')
    [KeyBridgeCheckHost]::FailMessage = 0
    $checks.Add('Best-effort ALLUP and repeated-key failure release every remaining key')

    $target = Bind-OwnedTarget $windowA
    Expect-Command 'FRAME - A background'
    # Simulate a changed current binding: the held entry must still release to A.
    $script:backgroundTarget = New-OwnedTarget $windowB
    Clear-Observations
    Expect-Command 'FRAME A - background'
    Assert-Messages $windowA @('257:65')
    Assert-Messages $windowB @()
    $target.Dispose()
    $target = Bind-OwnedTarget $windowA
    Expect-Command 'FRAME - A background'
    Clear-Observations
    [GenshinKeyBridge+BackgroundTarget].GetField('ProcessId').SetValue($target, [int]($PID + 1))
    Expect-Command 'FRAME A S background' 'ERROR TARGET_INVALID'
    Assert-Messages $windowA @()
    Assert-Messages $windowB @()
    Assert-Check ([KeyBridgeCheckHost]::Attempts.Count -eq 0) 'Mismatched owner reached PostMessage.'
    $target = Bind-OwnedTarget $windowA
    $target.Dispose()
    Expect-Command 'FRAME - A background' 'ERROR TARGET_INVALID'
    $deadWindow = New-Object KeyBridgeCheckWindow
    $windows.Add($deadWindow)
    $target = Bind-OwnedTarget $deadWindow
    Expect-Command 'FRAME - A background'
    $deadWindow.Dispose()
    Clear-Observations
    Expect-Command 'FRAME A S background' 'ERROR TARGET_INVALID'
    Expect-Command 'FRAME - D background' 'ERROR TARGET_NOT_READY'
    Assert-Messages $windowB @()
    Assert-Check ([KeyBridgeCheckHost]::Attempts.Count -eq 0) 'Invalid window reached PostMessage or retargeted.'
    $checks.Add('Original held HWND/identity, PID mismatch, disposed process and destroyed target do not retarget')

    $target = Bind-OwnedTarget $windowA
    Expect-Command 'FRAME - A background'
    Clear-Observations
    Expect-Command 'TARGET scancode' 'TARGET_READY'
    Assert-Messages $windowA @('257:65')
    Assert-Check ($null -eq $script:backgroundTarget) 'Foreground target retained background binding.'
    foreach ($mode in @('scancode', 'virtual')) {
        Expect-Command ('TARGET ' + $mode) 'TARGET_READY'
        Clear-Observations
        [KeyBridgeCheckHost]::ForegroundIsGame = $false
        Expect-Command ('FRAME - A ' + $mode)
        Assert-Check ([KeyBridgeCheckHost]::Sends.Count -eq 0 -and $script:held.Count -eq 0) 'Foreground down guard failed.'
        [KeyBridgeCheckHost]::ForegroundIsGame = $true
        Expect-Command ('FRAME - A ' + $mode)
        [KeyBridgeCheckHost]::ForegroundIsGame = $false
        Expect-Command 'ALLUP'
        Assert-Check ([KeyBridgeCheckHost]::Sends.Count -eq 2) 'Foreground up cleanup was blocked on focus loss.'
        $scanFlag = if ($mode -eq 'scancode') { 8 } else { 0 }
        Assert-Check ([KeyBridgeCheckHost]::Sends[0].Flags -eq $scanFlag -and
            [KeyBridgeCheckHost]::Sends[1].Flags -eq ($scanFlag -bor 2)) 'Original foreground mode was not retained.'
    }
    $sendCount = [KeyBridgeCheckHost]::Sends.Count
    Expect-Throw { [GenshinKeyBridge]::Send(65, $false, $true) } 'TARGET_NOT_FOREGROUND'
    Assert-Check ([KeyBridgeCheckHost]::Sends.Count -eq $sendCount) 'Native foreground down guard failed.'
    [KeyBridgeCheckHost]::ForegroundIsGame = $true
    Expect-Command 'FRAME - A virtual'
    Clear-Observations
    Expect-Command 'FRAME - S scancode' 'ERROR TARGET_NOT_READY'
    Assert-Check ([KeyBridgeCheckHost]::Sends.Count -eq 1 -and [KeyBridgeCheckHost]::Sends[0].Flags -eq 2) 'Mode mismatch did not release using original mode.'
    Expect-Command 'FRAME - D virtual' 'ERROR TARGET_NOT_READY'
    $checks.Add('Mode switching cleans old bindings; simulated foreground guards and original-mode up cleanup')

    foreach ($command in @('FRAME - a background','FRAME - AA background','FRAME - A, background',
        'FRAME - A;S background','FRAME - 1 background','FRAME - A unknown','FRAME - A Background',
        'FRAME - A background extra','TARGET unknown')) {
        $target = Bind-OwnedTarget $windowA
        Clear-Observations
        $token = if ($command -cmatch 'unknown|Background') { 'INVALID_METHOD' }
            elseif ($command -match 'extra') { 'INVALID_COMMAND' } else { 'INVALID_KEYS' }
        Expect-Command $command ('ERROR ' + $token)
        Assert-Check ([KeyBridgeCheckHost]::Attempts.Count -eq 0 -and !$script:targetReady) 'Malformed command sent input or failed to lock.'
    }
    $checks.Add('Strict A-Z lists, exact methods and command arity')

    $target = Bind-OwnedTarget $windowA
    Expect-Command 'FRAME - A background'
    Clear-Observations
    $env:NO_INPUT = '1'
    Expect-Command 'ALLUP' 'ERROR INPUT_DISABLED'
    Expect-Command 'FRAME - S background' 'ERROR INPUT_DISABLED'
    foreach ($keyUp in @($false, $true)) {
        Expect-Throw { $target.Send(65, $keyUp) } 'INPUT_DISABLED'
        foreach ($scanMode in @($false, $true)) {
            Expect-Throw { [GenshinKeyBridge]::Send(65, $keyUp, $scanMode) } 'INPUT_DISABLED'
        }
    }
    foreach ($mode in @('background', 'scancode', 'virtual')) {
        Expect-Command ('TARGET ' + $mode) 'ERROR INPUT_DISABLED'
    }
    Assert-Check ([KeyBridgeCheckHost]::Attempts.Count -eq 0 -and [KeyBridgeCheckHost]::Sends.Count -eq 0) 'NO_INPUT reached a native input boundary.'
    $env:NO_INPUT = '0'
    Expect-Command 'FRAME - A virtual' 'ERROR TARGET_NOT_READY'
    $checks.Add('NO_INPUT blocks native down/up, protocol input and every TARGET mode without real SendInput')

    $target = Bind-OwnedTarget $windowA
    Expect-Command 'FRAME - A,S background'
    Clear-Observations
    # Execute the actual finally body alone, not the surrounding stdin runtime loop.
    $cleanup = [scriptblock]::Create(($runtimeTry.Finally.Statements.Extent.Text -join [Environment]::NewLine))
    Expect-ProtocolAction $cleanup 'EOF finally body'
    Assert-Check ($windowA.Messages.Count -eq 2 -and $script:held.Count -eq 0 -and
        $null -eq $script:backgroundTarget -and !$script:targetReady) 'EOF finally failed to release/dispose.'
    Assert-Check (@($windowA.Messages | Where-Object Message -ne 257).Count -eq 0) 'EOF cleanup sent a down.'
    $target = Bind-OwnedTarget $windowA
    Expect-Command 'FRAME - A,S background'
    Clear-Observations
    [KeyBridgeCheckHost]::FailMessage = 257
    [KeyBridgeCheckHost]::FailKey = 65
    Expect-ProtocolAction $cleanup 'EOF finally with a failed up' 'ERROR PostMessage error=5 WM_KEYUP'
    Assert-Messages $windowA @('257:83')
    Assert-Check ([KeyBridgeCheckHost]::Attempts.Count -eq 2 -and $script:held.Count -eq 0 -and
        $null -eq $script:backgroundTarget -and !$script:targetReady) 'EOF failed-up cleanup skipped a key/disposal.'
    [KeyBridgeCheckHost]::FailMessage = 0
    Assert-Check ([KeyBridgeCheckHost]::RejectedPosts -eq 0) 'Offline native safety gate rejected a production send.'
    $foregroundAfter = [KeyBridgeCheckHost]::GetForegroundWindow().ToInt64()
    $checks.Add('Actual EOF finally body releases all held keys and disposes the binding')
} catch {
    $failure = $_.Exception.Message
} finally {
    [Console]::SetOut($originalOutput)
    # Shutdown cleanup is still subject to the own-window native gate and no-SendInput stub.
    if (Get-Command Release-AllKeys -ErrorAction SilentlyContinue) {
        $cleanupErrors = @(Release-AllKeys)
        if ($cleanupErrors.Count -gt 0 -and !$failure) { $failure = $cleanupErrors -join '; ' }
        Clear-BackgroundTarget
    }
    foreach ($window in $windows) { $window.Dispose() }
    $env:NO_INPUT = $originalNoInput
}

[pscustomobject]@{
    ok = $null -eq $failure
    assertions = $script:assertions
    checks = @($checks.ToArray())
    error = $failure
    actualPostMessages = if ('KeyBridgeCheckHost' -as [type]) { [KeyBridgeCheckHost]::ActualPosts } else { 0 }
    realSendInputCalls = 0
    realGameEnumeration = $false
    inputRecipients = 'current-PID hidden off-screen WinForms windows only'
    foregroundBefore = $foregroundBefore
    foregroundAfter = $foregroundAfter
    foregroundNote = 'Snapshots only; not a focus invariant. User mouse/keyboard activity is unrestricted.'
    targetSelectionCoverage = 'Deterministic selector failures plus production source assertions; no actual game lookup.'
} | ConvertTo-Json -Depth 5
if ($failure) { exit 1 }
