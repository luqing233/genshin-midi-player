using System.Diagnostics;
using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using GenshinMidiPlayer.Models;
using GenshinMidiPlayer.Services;

namespace GenshinMidiPlayer.Views;

public partial class MainWindow : Window
{
    private EngineClient? engine;
    private readonly MediaPlayer audio = new();
    private readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromMilliseconds(100) };
    private readonly List<SongFile> files = [];
    private readonly Dictionary<string, Border> keyCaps = [];
    private readonly HashSet<int> selectedTracks = [];
    private JsonNode? song, preview;
    private bool ready, updating, playing, rendering, polling, closed, progressDragging, loading, swapping, swapPending;
    private string? audioFile;
    private double position, duration;
    private int revision, transpose;
    private double gameAnchorPosition, gameSpeed;
    private long gameAnchorTime;
    private int gameClockVersion;
    private bool frameRendering;
    private string gameState = "idle";
    private readonly bool smoke = Environment.GetCommandLineArgs().Contains("--smoke-test");
    private bool IsGame => Mode.SelectedIndex == 1;
    public MainWindow()
    {
        InitializeComponent();
        SourceInitialized += (_, _) => ApplyWindowCorners();
        StateChanged += (_, _) => UpdateWindowCaption();
        Loaded += async (_, _) => await Initialize();
        Closed += (_, _) => { closed = true; SetFrameRendering(false); timer.Stop(); audio.Close(); engine?.Dispose(); };
        timer.Tick += async (_, _) => await Tick();
        Roll.ScrubPreview += PreviewSeek;
        Progress.AddHandler(System.Windows.Controls.Primitives.Thumb.DragStartedEvent, new System.Windows.Controls.Primitives.DragStartedEventHandler((_, _) => progressDragging = true));
        Progress.AddHandler(System.Windows.Controls.Primitives.Thumb.DragCompletedEvent, new System.Windows.Controls.Primitives.DragCompletedEventHandler(async (_, _) => { progressDragging = false; await Seek(Progress.Value); }));
        Roll.Seek += async value => await Seek(value);
        audio.MediaOpened += (_, _) =>
        {
            audio.Position = TimeSpan.FromMilliseconds(position);
            audio.SpeedRatio = Speed.Value;
            if (playing)
            {
                audio.Play();
                SetFrameRendering(true);
            }
        };
        audio.MediaEnded += (_, _) => { playing = false; SetFrameRendering(false); position = duration; PlayButton.Content = "重新试听"; UpdateFrame(); };
        audio.MediaFailed += (_, e) => { playing = false; SetFrameRendering(false); Status.Text = $"试听失败：{e.ErrorException.Message}"; PlayButton.Content = "开始试听"; };
    }
    private async Task Initialize()
    {
        try
        {
            engine = new EngineClient(smoke || Environment.GetCommandLineArgs().Contains("--offline"));
            engine.Hotkey += key => Dispatcher.InvokeAsync(() => _ = HandleHotkey(key));
            var init = await engine.Call("init", new { hotkeys = !smoke });
            Instrument.ItemsSource = init["instruments"]!.AsArray().Select(n => new InstrumentItem(n!["id"]!.ToString(), n["name"]!.ToString(), n.DeepClone())).ToList();
            Instrument.SelectedIndex = 0;
            ready = true;
            BuildKeys();
            Connection.Text = smoke ? "原生桌面 · 离线验证" : "原生桌面 · 本地引擎";
            Status.Text = "就绪 · F9 开始/暂停 · F10/F11 速度 ±0.1× · F8 停止游戏演奏";
            string? folder = smoke ? null : LibrarySettings.ReadFolder();
            if (folder != null && Directory.Exists(folder))
                LoadFolder(folder);
            if (smoke)
                await SmokeTest();
            else
                _ = CheckForUpdate();
        }
        catch (Exception e) { Status.Text = e.Message; if (smoke) { WriteSmoke(new { ok = false, error = e.ToString() }); Application.Current.Shutdown(1); } }
    }
    private async Task CheckForUpdate()
    {
        try
        {
            string? tag = await UpdateChecker.CheckLatestVersionAsync();
            if (tag == null || closed)
                return;
            UpdateVersion.Text = $"发现新版本 {tag} · 点击下载";
            UpdateNotice.Visibility = Visibility.Visible;
            UpdateNotice.ToolTip = UpdateChecker.ReleasesUrl;
        }
        catch { /* offline, timeout or rate limited: checking updates stays silent */ }
    }
    private void OpenLatestRelease(object sender, RoutedEventArgs e)
    {
        try
        {
            Process.Start(new ProcessStartInfo(UpdateChecker.ReleasesUrl) { UseShellExecute = true });
        }
        catch (Exception ex) { Status.Text = ex.Message; }
    }
}
