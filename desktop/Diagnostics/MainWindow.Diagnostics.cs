using System.IO;
using System.Windows;
using System.Windows.Media;
using GenshinMidiPlayer.Services;
using GenshinMidiPlayer.Models;

namespace GenshinMidiPlayer.Views;

public partial class MainWindow
{
    internal static string SmokeDirectory => Environment.GetEnvironmentVariable("GENSHIN_MIDI_SMOKE_DIR")
        ?? Path.Combine(EngineClient.FindRoot(), "artifacts");

    private static void WriteSmoke(object data)
    {
        string path = Path.Combine(SmokeDirectory, "desktop-smoke.json");
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, System.Text.Json.JsonSerializer.Serialize(data));
    }
    private static void CheckNoteIndex()
    {
        RollNote[] notes = [new(20, 40, 60, "Q", 0, true), new(0, 1000, 64, "W", 1, false),
            new(50, 10, 64, "W", 1, false), new(60, 0, 67, "E", 1, false)];
        var index = new RollNoteIndex(notes);
        foreach (double left in new double[] { 0, 20, 50, 60, 61, 950, 1000, 1010, 60, 10 })
        {
            double right = left + 40;
            var visible = Enumerable.Range(0, notes.Length).Where(i =>
                notes[i].Start <= right && notes[i].Start + notes[i].Duration >= left);
            if (!index.Visible(left, right).SequenceEqual(visible))
                throw new Exception("音轨索引漏绘或改变了音符覆盖顺序。");
            foreach (string key in new[] { "Q", "W", "E" })
            {
                bool active = notes.Any(n => !n.Muted && n.Key == key && n.Start <= left && n.Start + n.Duration > left);
                if (index.IsKeyActive(key, left) != active)
                    throw new Exception("重叠音符或跳转后的琴键高亮不正确。");
            }
        }
    }
    private async Task SmokeTest()
    {
        CheckNoteIndex();
        var args = Environment.GetCommandLineArgs();
        int index = Array.IndexOf(args, "--smoke-test");
        string file = args.Length > index + 1 ? args[index + 1] : throw new Exception("缺少验证 MIDI 路径。");
        LoadFolder(Path.GetDirectoryName(file)!);
        await LoadSong(file);
        if (preview == null || Roll.Notes.Count == 0)
            throw new Exception("预览未生成。");
        var result = await engine!.Call("simulate", Options());
        var wavePath = result["path"]!.ToString();
        using (var wave = File.OpenRead(wavePath))
        {
            var header = new byte[12];
            wave.ReadExactly(header);
            if (!header.AsSpan(0, 4).SequenceEqual("RIFF"u8) ||
                !header.AsSpan(8, 4).SequenceEqual("WAVE"u8) || wave.Length <= 44)
                throw new Exception("试听文件不是有效的 WAV 输出。");
        }
        var opened = new TaskCompletionSource<bool>();
        audio.MediaOpened += (_, _) => opened.TrySetResult(true);
        audio.MediaFailed += (_, e) => opened.TrySetException(e.ErrorException);
        audioFile = wavePath;
        audio.Open(new Uri(audioFile));
        bool audioDeviceAvailable = true;
        try
        {
            await opened.Task.WaitAsync(TimeSpan.FromSeconds(15));
        }
        catch (System.Runtime.InteropServices.COMException e) when (
            e.HResult == unchecked((int)0xC00D11BA) &&
            Environment.GetEnvironmentVariable("GENSHIN_MIDI_ALLOW_NO_AUDIO_DEVICE") == "1")
        {
            // Hosted Windows runners can render WAV files without a playback device.
            audio.Close();
            audioFile = null;
            audioDeviceAvailable = false;
        }
        await Seek(16000);
        bool preserved = !playing;
        timer.Stop();
        UpdateLayout();
        Progress.ApplyTemplate();
        var track = (System.Windows.Controls.Primitives.Track)Progress.Template.FindName("PART_Track", Progress);
        foreach (double fraction in new[] { 0.0, 0.25, 0.5, 1.0 })
        {
            double cursorX = 32 + fraction * (Roll.ActualWidth - 40);
            Roll.PreviewScrub(cursorX);
            UpdateLayout();
            if (Math.Abs(Progress.Value - duration * fraction) > 0.01 || playing)
                throw new Exception("拖动指示线时进度未同步，或暂停状态被改变。");
            var thumbCenter = track.Thumb.TranslatePoint(new Point(track.Thumb.ActualWidth / 2, 0), Roll);
            if (Math.Abs(thumbCenter.X - cursorX) > 1)
                throw new Exception($"进度滑块与指示线未对齐：{thumbCenter.X} / {cursorX}");
        }
        await Seek(16000);
        if (audioDeviceAvailable)
        {
            await TogglePlay();
            Roll.PreviewScrub(32 + 0.25 * (Roll.ActualWidth - 40));
            await Seek(position);
            if (!playing)
                throw new Exception("播放中定位改变了播放状态。");
            await TogglePlay();
        }
        await Seek(16000);
        if (Math.Abs(SongListRow.ActualHeight / TrackListRow.ActualHeight - 7.0 / 3) > 0.02)
            throw new Exception("音轨区域默认比例错误。");
        UpdateLayout();
        byte[] RenderSongList()
        {
            var image = new System.Windows.Media.Imaging.RenderTargetBitmap((int)Songs.ActualWidth, (int)Songs.ActualHeight, 96, 96, PixelFormats.Pbgra32);
            image.Render(Songs);
            var pixels = new byte[image.PixelWidth * image.PixelHeight * 4];
            image.CopyPixels(pixels, image.PixelWidth * 4, 0);
            return pixels;
        }
        var enabledList = RenderSongList();
        Songs.IsEnabled = false;
        UpdateLayout();
        var loadingList = RenderSongList();
        Songs.IsEnabled = true;
        // Disabled scroll thumbs may change subtly; loading must never introduce a light background.
        int LightPixels(byte[] pixels)
        {
            int count = 0;
            for (int i = 0; i < pixels.Length; i += 4)
                if (pixels[i] > 200 && pixels[i + 1] > 200 && pixels[i + 2] > 200)
                    count++;
            return count;
        }
        if (LightPixels(loadingList) > LightPixels(enabledList) + 20)
            throw new Exception("载入曲谱时列表出现亮色背景。");
        SongListRow.Height = new GridLength(1, GridUnitType.Star);
        TrackListRow.Height = new GridLength(1, GridUnitType.Star);
        UpdateLayout();
        if (Math.Abs(SongListRow.ActualHeight - TrackListRow.ActualHeight) > 1)
            throw new Exception("音轨区域无法调整比例。");
        SongListRow.Height = new GridLength(7, GridUnitType.Star);
        TrackListRow.Height = new GridLength(3, GridUnitType.Star);
        UpdateLayout();
        var bitmap = new System.Windows.Media.Imaging.RenderTargetBitmap((int)ActualWidth, (int)ActualHeight, 96, 96, PixelFormats.Pbgra32);
        bitmap.Render(this);
        string screenshot = Path.Combine(SmokeDirectory, "desktop.png");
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
            pausedSeekPreserved = preserved,
            scrubProgressSynchronized = true,
            audioDeviceAvailable,
            playingSeekPreserved = audioDeviceAvailable ? true : (bool?)null,
            trackAreaRatio = 0.3,
            songListLoadingAppearanceStable = true
        });
        Application.Current.Shutdown();
    }
}
