using System.Diagnostics;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace GenshinMidiPlayer.Views;

public partial class MainWindow
{
    private async void SettingsChanged(object sender, SelectionChangedEventArgs e)
    {
        if (!ready)
            return;
        if (sender == Instrument)
            BuildKeys();
        if (sender == Arrangement && IsGame && gameState is "playing" or "countdown" && await TrySwapArrangement())
            return;
        await RefreshPreview();
    }
    private async Task<bool> TrySwapArrangement()
    {
        if (song == null)
            return false;
        if (swapping)
        {
            swapPending = true;
            return true;
        }
        if (rendering)
            return false;
        swapping = true;
        try
        {
            while (true)
            {
                rendering = true;
                int version = ++revision;
                gameClockVersion++;
                SetFrameRendering(false);
                var args = System.Text.Json.JsonSerializer.SerializeToNode(Options())!;
                args["startOffsetMs"] = position;
                await engine!.Call("swap", args);
                if (version != revision || closed)
                    return true;
                var next = await engine!.Call("preview", Options());
                if (version != revision || closed)
                    return true;
                ApplyPreview(next, live: true);
                rendering = false;
                if (!swapPending)
                    return true;
                swapPending = false;
            }
        }
        catch (Exception ex) { Status.Text = ex.Message; return true; }
        finally
        {
            rendering = false;
            swapping = false;
            swapPending = false;
            PlayButton.IsEnabled = song != null;
        }
    }
    private async void ModeChanged(object sender, SelectionChangedEventArgs e)
    {
        if (!ready)
            return;
        timer.IsEnabled = IsGame;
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
    private async Task HandleHotkey(string key)
    {
        if (!ready || closed)
            return;
        try
        {
            switch (key)
            {
                case "F8" when IsGame:
                    await Stop();
                    break;
                case "F9" when PlayButton.IsEnabled:
                    await TogglePlay();
                    break;
                case "F10":
                case "F11":
                    Speed.Value = Math.Clamp(Math.Round(Speed.Value + (key == "F10" ? -0.1 : 0.1), 2), Speed.Minimum, Speed.Maximum);
                    break;
                case "F12" when IsGame && PlayButton.IsEnabled && !rendering && !loading:
                    await Stop();
                    if (IsGame)
                        await TogglePlay();
                    break;
            }
        }
        catch (Exception ex) { Status.Text = ex.Message; }
    }
    private async void PlayClicked(object sender, RoutedEventArgs e) => await TogglePlay();
    private async Task TogglePlay()
    {
        if (song == null || rendering || loading)
            return;
        try
        {
            rendering = true;
            PlayButton.IsEnabled = false;
            if (IsGame)
            {
                gameClockVersion++;
                JsonNode status;
                if (gameState == "playing" || gameState == "countdown")
                    status = await engine!.Call("pause");
                else if (gameState == "paused")
                    status = await engine!.Call("resume");
                else
                {
                    if (gameState == "finished" || position >= duration)
                        position = 0;
                    var args = System.Text.Json.JsonSerializer.SerializeToNode(Options())!;
                    args["startOffsetMs"] = position;
                    status = await engine!.Call("play", args);
                }
                gameState = status["state"]!.ToString();
                PlayButton.Content = gameState is "playing" or "countdown" ? "暂停演奏" : gameState == "paused" ? "继续演奏" : "开始演奏";
                return;
            }
            if (playing)
            {
                audio.Pause();
                if (frameRendering)
                    position = audio.Position.TotalMilliseconds;
                SetFrameRendering(false);
                UpdateFrame();
                playing = false;
                PlayButton.Content = "继续试听";
                return;
            }
            if (position >= duration)
                position = 0;
            if (audioFile == null)
            {
                int version = revision;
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
                SetFrameRendering(true);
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
        gameClockVersion++;
        SetFrameRendering(false);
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
                gameClockVersion++;
                gameAnchorPosition = value;
                gameAnchorTime = Stopwatch.GetTimestamp();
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
    private void SetFrameRendering(bool enabled)
    {
        if (enabled == frameRendering)
            return;
        frameRendering = enabled;
        if (enabled)
            CompositionTarget.Rendering += RenderPlayback;
        else
            CompositionTarget.Rendering -= RenderPlayback;
    }

    private void RenderPlayback(object? sender, EventArgs e)
    {
        if (Roll.IsDragging || progressDragging)
            return;
        double next = IsGame
            ? gameAnchorPosition + Stopwatch.GetElapsedTime(gameAnchorTime).TotalMilliseconds * gameSpeed
            : audio.Position.TotalMilliseconds;
        MovePlaybackPosition(next);
    }

    private void MovePlaybackPosition(double next)
    {
        next = Math.Clamp(next, 0, duration);
        if (next == position)
            return;
        position = next;
        UpdateFrame();
    }

    private static readonly JsonNode IdleStatus = JsonNode.Parse("{\"state\":\"idle\"}")!;

    private static string GameStatusText(JsonNode status)
    {
        if (status["lastError"]?.ToString() is { Length: > 0 } error)
            return error;
        string state = status["state"]!.ToString();
        if (state == "countdown")
            return $"{status["countdownRemainingMs"]} 秒后后台演奏 · 请进入乐器界面，勿最小化原神 · F8 停止 · F9 开始/暂停 · F10/F11 速度 ±0.1×";
        string label = state switch
        {
            "playing" => "后台演奏中",
            "paused" => "演奏已暂停",
            "finished" => "演奏结束",
            "stopped" => "演奏已停止",
            _ => "后台键盘演奏就绪"
        };
        return $"{label} · 可操作其他软件，勿最小化原神 · F8 停止 · F9 开始/暂停 · F10/F11 速度 ±0.1×";
    }

    private async Task Tick()
    {
        if (closed || !IsGame || polling || rendering || Roll.IsDragging || progressDragging)
            return;
        polling = true;
        int version = gameClockVersion;
        bool idle = gameState == "idle";
        try
        {
            var s = await engine!.Call("status");
            if (closed || !IsGame || version != gameClockVersion || Roll.IsDragging || progressDragging)
                return;
            // After Stop() or a song switch the engine still reports the previous
            // session's stopped/finished offset; applying it would drag the new
            // song's progress back to the old position.
            string state = s["state"]!.ToString();
            if (idle && state is "stopped" or "finished")
            {
                Status.Text = GameStatusText(IdleStatus);
                return;
            }
            gameState = state;
            bool advancing = gameState == "playing";
            SetFrameRendering(advancing);
            if (gameState != "idle")
            {
                gameAnchorPosition = s["sourceTimeMs"]!.GetValue<double>();
                gameAnchorTime = Stopwatch.GetTimestamp();
                gameSpeed = s["speed"]!.GetValue<double>();
                if (!advancing)
                    MovePlaybackPosition(gameAnchorPosition);
            }
            PlayButton.Content = gameState is "playing" or "countdown" ? "暂停演奏" : gameState == "paused" ? "继续演奏" : "开始演奏";
            Status.Text = GameStatusText(s);
        }
        catch (Exception ex) { SetFrameRendering(false); Status.Text = ex.Message; }
        finally { polling = false; }
    }
}
