using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json.Nodes;

namespace GenshinMidiPlayer.Services;

public sealed class EngineClient : IDisposable
{
    private readonly Process process;
    private readonly ConcurrentDictionary<int, TaskCompletionSource<JsonNode>> pending = new();
    private readonly SemaphoreSlim writer = new(1, 1);
    private int sequence;
    public event Action<string>? Hotkey;
    public EngineClient(bool offline)
    {
        string root = FindRoot();
        string bundled = Path.Combine(root, "runtime", "node.exe");
        var start = new ProcessStartInfo(File.Exists(bundled) ? bundled : "node")
        {
            WorkingDirectory = Path.Combine(root, "engine"),
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };
        start.ArgumentList.Add(Path.Combine(root, "engine", "src", "desktop-rpc.js"));
        if (offline)
            start.Environment["NO_INPUT"] = "1";
        if (offline && Environment.GetCommandLineArgs().Contains("--smoke-test") &&
            Environment.GetEnvironmentVariable("GENSHIN_MIDI_SMOKE_DIR") is { } smokeDir)
            start.Environment["LOCALAPPDATA"] = smokeDir;
        process = Process.Start(start) ?? throw new Exception("音乐引擎启动失败。");
        _ = Task.Run(async () => { while (await process.StandardError.ReadLineAsync() is { } line) Debug.WriteLine(line); });
        _ = Task.Run(async () =>
        {
            try
            {
                while (await process.StandardOutput.ReadLineAsync() is { } line)
                {
                    var msg = JsonNode.Parse(line)!;
                    if (msg["event"]?.ToString() == "hotkey")
                    {
                        Hotkey?.Invoke(msg["key"]!.ToString());
                        continue;
                    }
                    int id = msg["id"]!.GetValue<int>();
                    if (pending.TryRemove(id, out var task))
                    {
                        if (msg["error"] is { } error)
                            task.TrySetException(new Exception(error.ToString()));
                        else
                            task.TrySetResult(msg["result"]!);
                    }
                }
            }
            catch (Exception e) { Debug.WriteLine(e); }
            foreach (var item in pending)
                item.Value.TrySetException(new Exception("音乐引擎已退出。"));
            pending.Clear();
        });
    }
    public static string FindRoot()
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir != null; dir = dir.Parent)
            if (File.Exists(Path.Combine(dir.FullName, "engine", "src", "desktop-rpc.js")))
                return dir.FullName;
        throw new DirectoryNotFoundException("找不到 engine 目录，请保留完整的程序文件夹。");
    }
    public async Task<JsonNode> Call(string method, object? args = null)
    {
        int id = Interlocked.Increment(ref sequence);
        var completion = new TaskCompletionSource<JsonNode>(TaskCreationOptions.RunContinuationsAsynchronously);
        pending[id] = completion;
        try
        {
            await writer.WaitAsync();
            try
            {
                await process.StandardInput.WriteLineAsync(System.Text.Json.JsonSerializer.Serialize(new
                {
                    id,
                    method,
                    @params = args
                }));
                await process.StandardInput.FlushAsync();
            }
            finally { writer.Release(); }
            return await completion.Task.WaitAsync(TimeSpan.FromSeconds(130));
        }
        finally { pending.TryRemove(id, out _); }
    }
    public void Dispose()
    {
        try
        {
            process.StandardInput.Close();
            if (!process.WaitForExit(1500))
                process.Kill(true);
        }
        catch { }
        process.Dispose();
    }
}
