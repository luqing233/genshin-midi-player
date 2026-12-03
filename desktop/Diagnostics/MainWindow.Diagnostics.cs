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
            Songs.IsEnabled = false;
            await HandleHotkey("F9");
            if (playing)
                throw new Exception("换曲期间的 F9 启动了旧曲目。");
            Songs.IsEnabled = true;
            await HandleHotkey("F9");
            if (!playing)
                throw new Exception("F9 未开始当前曲目试听。");
            Roll.PreviewScrub(32 + 0.25 * (Roll.ActualWidth - 40));
            await Seek(position);
            if (!playing)
                throw new Exception("播放中定位改变了播放状态。");
            await HandleHotkey("F9");
            if (playing)
                throw new Exception("F9 未暂停试听。");
            await HandleHotkey("F9");
            if (!playing)
                throw new Exception("F9 未继续试听。");
            await HandleHotkey("F11");
            if (!playing || Math.Abs(Speed.Value - 1.1) > 0.001 || Math.Abs(audio.SpeedRatio - 1.1) > 0.001)
                throw new Exception("播放中快捷键变速未同步音频速度。");
            await HandleHotkey("F9");
        }
        await Seek(16000);
        Speed.Value = 1.25;
        await HandleHotkey("F10");
        if (Math.Abs(Speed.Value - 1.15) > 0.001 || SpeedLabel.Text != $"{1.15:0.00}×" || playing || position != 16000)
            throw new Exception("F10 未减慢 0.1 倍，或改变了暂停位置。");
        await HandleHotkey("F11");
        if (Math.Abs(Speed.Value - 1.25) > 0.001 || SpeedLabel.Text != $"{1.25:0.00}×")
            throw new Exception("F11 未加快 0.1 倍或未同步速度显示。");
        Speed.Value = Speed.Minimum;
        await HandleHotkey("F10");
        if (Speed.Value != Speed.Minimum)
            throw new Exception("F10 超出速度下限。");
        Speed.Value = Speed.Maximum;
        await HandleHotkey("F11");
        if (Speed.Value != Speed.Maximum)
            throw new Exception("F11 超出速度上限。");
        Speed.Value = 1;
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
        Mode.SelectedIndex = 1;
        // Poll explicitly so an in-flight timer tick cannot skip the awaited status refresh.
        timer.Stop();
        await Stop();
        gameState = "paused";
        var refreshing = RefreshPreview();
        if (PlayButton.IsEnabled)
            throw new Exception("刷新编排期间仍能触发演奏。");
        await refreshing;
        if (gameState != "idle")
            throw new Exception("刷新编排后仍保留旧的暂停状态。");
        await Tick();
        if (!Status.Text.Contains("勿最小化原神") || !Status.Text.Contains("可操作其他软件"))
            throw new Exception($"后台演奏提示未显示：{Status.Text}");
        var countdownStatus = System.Text.Json.Nodes.JsonNode.Parse("{\"state\":\"countdown\",\"countdownRemainingMs\":3}")!;
        if (!GameStatusText(countdownStatus).Contains("3 秒后后台演奏"))
            throw new Exception("后台演奏倒计时提示错误。");
        countdownStatus["lastError"] = "原神窗口已失效";
        if (GameStatusText(countdownStatus) != "原神窗口已失效")
            throw new Exception("键盘错误被倒计时提示覆盖。");
        bool inputBlocked = false;
        try { await engine!.Call("play", Options()); }
        catch (Exception e) when (e.Message.Contains("离线验证模式禁止键盘输出")) { inputBlocked = true; }
        if (!inputBlocked)
            throw new Exception("离线模式未阻止实际演奏。");
        gameState = "finished";
        position = duration;
        await HandleHotkey("F9");
        if (!Status.Text.Contains("离线验证模式禁止键盘输出"))
            throw new Exception("F9 未走离线演奏保护。");
        if (position != 0)
            throw new Exception("播放结束后的 F9 未从头开始。");
        Status.Text = "重播保护检查";
        await HandleHotkey("F12");
        if (!Status.Text.Contains("离线验证模式禁止键盘输出"))
            throw new Exception("F12 未走离线演奏保护。");
        await Tick();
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
            songListLoadingAppearanceStable = true,
            backgroundKeyboardHintsVerified = true,
            gameInputBlocked = inputBlocked,
            playbackHotkeysVerified = audioDeviceAvailable ? true : (bool?)null,
            speedHotkeysVerified = true,
            hotkeyGameInputBlocked = true
        });
        Application.Current.Shutdown();
    }
}
