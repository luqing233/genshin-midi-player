using System.Windows;
using System.Windows.Controls;

namespace GenshinMidiPlayer.Views;

public partial class MainWindow
{
    private async void SettingsChanged(object sender, SelectionChangedEventArgs e)
    {
        if (!ready)
            return;
        BuildKeys();
        await RefreshPreview();
    }
    private async void ModeChanged(object sender, SelectionChangedEventArgs e)
    {
        if (!ready)
            return;
        await Stop();
        PlayButton.Content = IsGame ? "开始演奏" : "开始试听";
    }
    private async void SpeedChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (SpeedLabel == null)
            return;
        SpeedLabel.Text = $"{e.NewValue:0.00}×";
        audio.SpeedRatio = e.NewValue;
        if (ready && IsGame)
            try
            {
                await engine!.Call("speed", new
                {
                    speed = e.NewValue
                });
            }
            catch (Exception ex) { Status.Text = ex.Message; }
    }
    private async void PlayClicked(object sender, RoutedEventArgs e) => await TogglePlay();
    private async Task TogglePlay()
    {
        if (song == null || rendering)
            return;
        try
        {
            if (IsGame)
            {
                if (gameState == "playing" || gameState == "countdown")
                    await engine!.Call("pause");
                else if (gameState == "paused")
                    await engine!.Call("resume");
                else
                {
                    var args = System.Text.Json.JsonSerializer.SerializeToNode(Options())!;
                    args["startOffsetMs"] = position;
                    await engine!.Call("play", args);
                }
                return;
            }
            if (playing)
            {
                audio.Pause();
                playing = false;
                PlayButton.Content = "继续试听";
                return;
            }
            if (position >= duration)
                position = 0;
            if (audioFile == null)
            {
                int version = revision;
                rendering = true;
                PlayButton.IsEnabled = false;
                Status.Text = "正在生成实录音色试听…";
                var result = await engine!.Call("simulate", Options());
                if (version != revision || closed)
                    return;
                audioFile = result["path"]!.ToString();
                duration = Math.Max(duration, result["durationMs"]!.GetValue<double>());
                Roll.Duration = duration;
                Progress.Maximum = duration;
                playing = true;
                audio.Open(new Uri(audioFile));
            }
            else
            {
                audio.Position = TimeSpan.FromMilliseconds(position);
                audio.SpeedRatio = Speed.Value;
                audio.Play();
                playing = true;
            }
            PlayButton.Content = "暂停试听";
            Status.Text = "实录音色试听";
        }
        catch (Exception ex) { playing = false; Status.Text = ex.Message; }
        finally { rendering = false; PlayButton.IsEnabled = song != null; }
    }
    private async void StopClicked(object sender, RoutedEventArgs e) => await Stop();
    private async Task Stop()
    {
        revision++;
        audio.Pause();
        playing = false;
        position = 0;
        audio.Position = TimeSpan.Zero;
        if (engine != null)
            try
            {
                await engine.Call("stop");
            }
            catch (Exception ex) { Status.Text = ex.Message; }
        gameState = "idle";
        PlayButton.Content = IsGame ? "开始演奏" : "开始试听";
        UpdateFrame();
    }
    private async Task Seek(double value)
    {
        position = value;
        if (IsGame)
        {
            try
            {
                await engine!.Call("seek", new
                {
                    sourceTimeMs = value
                });
            }
            catch (Exception ex) { Status.Text = ex.Message; }
        }
        else if (audioFile != null)
            audio.Position = TimeSpan.FromMilliseconds(value);
        UpdateFrame();
    }
    private void PreviewSeek(double value)
    {
        position = Math.Clamp(value, 0, duration);
        UpdateFrame();
    }
    private async void ProgressChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (ready && !updating)
        {
            if (progressDragging)
                PreviewSeek(e.NewValue);
            else
                await Seek(e.NewValue);
        }
    }
    private async Task Tick()
    {
        if (closed || Roll.IsDragging || progressDragging)
            return;
        if (!IsGame)
        {
            if (playing)
                position = audio.Position.TotalMilliseconds;
            UpdateFrame();
            return;
        }
        if (polling || (DateTime.UtcNow - lastPoll).TotalMilliseconds < 100)
            return;
        polling = true;
        lastPoll = DateTime.UtcNow;
        try
        {
            var s = await engine!.Call("status");
            if (Roll.IsDragging || progressDragging)
                return;
            gameState = s["state"]!.ToString();
            if (gameState != "idle")
                position = s["sourceTimeMs"]!.GetValue<double>();
            PlayButton.Content = gameState == "playing" ? "暂停演奏" : gameState == "paused" ? "继续演奏" : "开始演奏";
            Status.Text = gameState == "countdown" ? $"{s["countdownRemainingMs"]} 秒后开始，请切换到原神 · F8 停止" : s["lastError"]?.ToString() ?? $"{gameState} · F8 停止";
            UpdateFrame();
        }
        catch (Exception ex) { Status.Text = ex.Message; }
        finally { polling = false; }
    }
}
