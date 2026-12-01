using System.IO;
using System.Windows;
using System.Windows.Media;
using GenshinMidiPlayer.Services;

namespace GenshinMidiPlayer.Views;

public partial class MainWindow
{
    private static void WriteSmoke(object data)
    {
        string path = Path.Combine(EngineClient.FindRoot(), "artifacts", "desktop-smoke.json");
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, System.Text.Json.JsonSerializer.Serialize(data));
    }
    private async Task SmokeTest()
    {
        var args = Environment.GetCommandLineArgs();
        int index = Array.IndexOf(args, "--smoke-test");
        string file = args.Length > index + 1 ? args[index + 1] : throw new Exception("缺少验证 MIDI 路径。");
        LoadFolder(Path.GetDirectoryName(file)!);
        await LoadSong(file);
        if (preview == null || Roll.Notes.Count == 0)
            throw new Exception("预览未生成。");
        var result = await engine!.Call("simulate", Options());
        if (!File.Exists(result["path"]!.ToString()))
            throw new Exception("试听文件未生成。");
        var opened = new TaskCompletionSource<bool>();
        audio.MediaOpened += (_, _) => opened.TrySetResult(true);
        audio.MediaFailed += (_, e) => opened.TrySetException(e.ErrorException);
        audioFile = result["path"]!.ToString();
        audio.Open(new Uri(audioFile));
        await opened.Task.WaitAsync(TimeSpan.FromSeconds(15));
        await Seek(16000);
        bool preserved = !playing;
        UpdateLayout();
        var bitmap = new System.Windows.Media.Imaging.RenderTargetBitmap((int)ActualWidth, (int)ActualHeight, 96, 96, PixelFormats.Pbgra32);
        bitmap.Render(this);
        string screenshot = Path.Combine(EngineClient.FindRoot(), "artifacts", "desktop.png");
        Directory.CreateDirectory(Path.GetDirectoryName(screenshot)!);
        using (var stream = File.Create(screenshot))
        {
            var png = new System.Windows.Media.Imaging.PngBitmapEncoder();
            png.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(bitmap));
            png.Save(stream);
        }
        WriteSmoke(new
        {
            ok = true,
            notes = Roll.Notes.Count,
            audio = result["path"]!.ToString(),
            pausedSeekPreserved = preserved
        });
        Application.Current.Shutdown();
    }
}
