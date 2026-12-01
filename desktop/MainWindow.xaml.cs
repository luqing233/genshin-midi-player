using System.IO;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Win32;
using System.Runtime.InteropServices;
using System.Windows.Interop;

namespace GenshinMidiPlayer;
public record SongFile(string Name,string Path);
public record InstrumentItem(string Id,string Name,JsonNode Data) { public override string ToString()=>Name; }
public partial class MainWindow : Window
{
    private EngineClient? engine;
    private readonly MediaPlayer audio=new();
    private readonly DispatcherTimer timer=new(){Interval=TimeSpan.FromMilliseconds(33)};
    private readonly List<SongFile> files=[];
    private readonly Dictionary<string,Border> keyCaps=[];
    private readonly HashSet<int> selectedTracks=[];
    private JsonNode? song,preview;
    private bool ready,updating,playing,rendering,polling,closed;
    private string? audioFile;
    private double position,duration;
    private int revision,transpose;
    private DateTime lastPoll;
    private string gameState="idle";
    private readonly bool smoke=Environment.GetCommandLineArgs().Contains("--smoke-test");
    private static readonly string SettingsFile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"GenshinMidiPlayer","settings.json");
    private bool IsGame=>Mode.SelectedIndex==1;
    public MainWindow()
    {
        InitializeComponent();
        SourceInitialized+=(_,_)=>ApplyWindowCorners();
        StateChanged+=(_,_)=>UpdateWindowCaption();
        Loaded+=async(_,_)=>await Initialize();
        Closed+=(_,_)=>{closed=true;timer.Stop();audio.Close();engine?.Dispose();};
        timer.Tick+=async(_,_)=>await Tick();
        Roll.Seek+=async value=>await Seek(value);
        audio.MediaOpened+=(_,_)=>{audio.Position=TimeSpan.FromMilliseconds(position);audio.SpeedRatio=Speed.Value;if(playing)audio.Play();};
        audio.MediaEnded+=(_,_)=>{playing=false;position=duration;PlayButton.Content="重新试听";UpdateFrame();};
        audio.MediaFailed+=(_,e)=>{playing=false;Status.Text=$"试听失败：{e.ErrorException.Message}";PlayButton.Content="开始试听";};
    }
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd,int attribute,ref int value,int size);
    private void ApplyWindowCorners()
    {
        var handle=new WindowInteropHelper(this).Handle;
        int rounded=2,dark=1;
        // Windows 11 uses DWM rounding; WindowChrome supplies the older-Windows fallback.
        _=DwmSetWindowAttribute(handle,33,ref rounded,sizeof(int));
        _=DwmSetWindowAttribute(handle,20,ref dark,sizeof(int));
    }
    private void MinimizeWindow(object sender,RoutedEventArgs e)=>SystemCommands.MinimizeWindow(this);
    private void ToggleMaximizeWindow(object sender,RoutedEventArgs e)
    {
        if(WindowState==WindowState.Maximized)SystemCommands.RestoreWindow(this);
        else SystemCommands.MaximizeWindow(this);
    }
    private void CloseWindow(object sender,RoutedEventArgs e)=>SystemCommands.CloseWindow(this);
    private void UpdateWindowCaption()
    {
        bool maximized=WindowState==WindowState.Maximized;
        MaximizeButton.ToolTip=maximized?"还原":"最大化";
        System.Windows.Automation.AutomationProperties.SetName(MaximizeButton,maximized?"还原窗口":"最大化窗口");
        MaximizeIcon.Data=Geometry.Parse(maximized?"M 3,3 L 3,0 12,0 12,9 9,9 M 0,3 L 9,3 9,12 0,12 Z":"M 1,1 L 11,1 11,11 1,11 Z");
    }
    private async Task Initialize()
    {
        try {
            engine=new EngineClient(smoke||Environment.GetCommandLineArgs().Contains("--offline"));
            var init=await engine.Call("init");
            Instrument.ItemsSource=init["instruments"]!.AsArray().Select(n=>new InstrumentItem(n!["id"]!.ToString(),n["name"]!.ToString(),n.DeepClone())).ToList();
            Instrument.SelectedIndex=0;
            ready=true;BuildKeys();timer.Start();Connection.Text=smoke?"原生桌面 · 离线验证":"原生桌面 · 本地引擎";Status.Text="就绪 · F8 停止游戏演奏";
            string? folder=null;
            if(File.Exists(SettingsFile))try{folder=JsonNode.Parse(File.ReadAllText(SettingsFile))?["folder"]?.ToString();}catch{}
            if(folder!=null&&Directory.Exists(folder))LoadFolder(folder);
            if(smoke)await SmokeTest();
        } catch(Exception e){Status.Text=e.Message;if(smoke){WriteSmoke(new {ok=false,error=e.ToString()});Application.Current.Shutdown(1);}}
    }
    private void LoadFolder(string folder)
    {
        files.Clear();files.AddRange(Directory.EnumerateFiles(folder).Where(f=>Path.GetExtension(f).Equals(".mid",StringComparison.OrdinalIgnoreCase)||Path.GetExtension(f).Equals(".midi",StringComparison.OrdinalIgnoreCase)).OrderBy(Path.GetFileName).Select(f=>new SongFile(Path.GetFileName(f),f)));
        FolderLabel.Text=$"{files.Count} 首 MIDI · {folder}";FolderLabel.ToolTip=folder;
        FilterSongs();Directory.CreateDirectory(Path.GetDirectoryName(SettingsFile)!);File.WriteAllText(SettingsFile,System.Text.Json.JsonSerializer.Serialize(new {folder}));
    }
    private void ChooseFolder(object sender,RoutedEventArgs e) {var dialog=new OpenFolderDialog{Title="选择 MIDI 曲谱文件夹"};if(dialog.ShowDialog(this)==true)try{LoadFolder(dialog.FolderName);}catch(Exception ex){Status.Text=ex.Message;}}
    private void FilterSongs(){if(Songs!=null)Songs.ItemsSource=files.Where(f=>f.Name.Contains(Search.Text,StringComparison.OrdinalIgnoreCase)).ToList();}
    private void SearchChanged(object sender,TextChangedEventArgs e)=>FilterSongs();
    private async void SongSelected(object sender,SelectionChangedEventArgs e) {if(ready&&!updating&&Songs.SelectedItem is SongFile file)await LoadSong(file.Path);}
    private async Task LoadSong(string path)
    {
        Songs.IsEnabled=false;
        try {
            await Stop();song=await engine!.Call("load",new {path});
            transpose=song["suggestedTranspose"]?.GetValue<int>()??0;
            duration=song["durationMs"]!.GetValue<double>();position=0;
            SongTitle.Text=Path.GetFileNameWithoutExtension(song["name"]!.ToString());
            HeaderSong.Text=song["name"]!.ToString();
            LibrarySongTitle.Text=song["name"]!.ToString();
            LibrarySongMeta.Text=$"{Time(duration)} · {song["noteCount"]} 音符 · {song["trackCount"]} 音轨";
            updating=true;Songs.SelectedItem=files.FirstOrDefault(f=>f.Path==path);updating=false;
            if(Songs.SelectedItem!=null)Songs.ScrollIntoView(Songs.SelectedItem);
            selectedTracks.Clear();Tracks.Children.Clear();
            foreach(var track in song["tracks"]!.AsArray()) {
                int index=track!["index"]!.GetValue<int>();selectedTracks.Add(index);
                var box=new CheckBox{Content=$"{track["name"]}  ·  {track["noteCount"]}",IsChecked=true};
                box.Click+=async(_,_)=>{if(box.IsChecked==true)selectedTracks.Add(index);else selectedTracks.Remove(index);await RefreshPreview();};Tracks.Children.Add(box);
            }
            await RefreshPreview();
        }catch(Exception ex){Status.Text=ex.Message;}finally{Songs.IsEnabled=true;}
    }
    private object Options()=>new {songId=song!["id"]!.ToString(),instrumentId=((InstrumentItem)Instrument.SelectedItem).Id,arrangementMode=((ComboBoxItem)Arrangement.SelectedItem).Tag.ToString(),transpose,speed=Speed.Value,selectedTracks=selectedTracks.ToArray(),startOffsetMs=0};
    private async Task RefreshPreview()
    {
        if(!ready||song==null)return;
        int version=++revision;
        audio.Close();audioFile=null;playing=false;PlayButton.Content=IsGame?"开始演奏":"开始试听";
        try {
            if(gameState is "playing" or "paused" or "countdown")await engine!.Call("stop");
            var next=await engine!.Call("preview",Options());if(version!=revision||closed)return;
            preview=next;
            var notes=(next["displayNotes"]??next["notes"])!.AsArray();
            Roll.Notes=notes.Select(n=>new RollNote(n!["startMs"]!.GetValue<double>(),n["durationMs"]!.GetValue<double>(),(n["midi"]??n["outputMidi"])!.GetValue<int>(),n["key"]?.ToString()??"",n["track"]?.GetValue<int>()??0,n["participating"]?.GetValue<bool>()==false)).ToList();
            Roll.Duration=duration;Progress.Maximum=Math.Max(1,duration);position=Math.Min(position,duration);
            var inst=(InstrumentItem)Instrument.SelectedItem;
            Detail.Text=$"{inst.Name} · {inst.Data["rangeLabel"]} · {song["noteCount"]} 音符 · {song["trackCount"]} 音轨";
            Status.Text=$"可演奏 {next["stats"]?["playable"]} / {next["stats"]?["total"]} · 原生桌面";
            TransposeLabel.Text=$"移调 {next["arrangement"]?["totalShiftSemitones"]??next["arrangement"]?["transpose"]??JsonValue.Create(transpose)}";
            PlayButton.IsEnabled=next["notes"]!.AsArray().Count>0&&!rendering;UpdateFrame();
        }catch(Exception ex){Status.Text=ex.Message;}
    }
    private async void SettingsChanged(object sender,SelectionChangedEventArgs e){if(!ready)return;BuildKeys();await RefreshPreview();}
    private async void ModeChanged(object sender,SelectionChangedEventArgs e){if(!ready)return;await Stop();PlayButton.Content=IsGame?"开始演奏":"开始试听";}
    private async void SpeedChanged(object sender,RoutedPropertyChangedEventArgs<double> e)
    {
        if(SpeedLabel==null)return;SpeedLabel.Text=$"{e.NewValue:0.00}×";audio.SpeedRatio=e.NewValue;
        if(ready&&IsGame)try{await engine!.Call("speed",new{speed=e.NewValue});}catch(Exception ex){Status.Text=ex.Message;}
    }
    private async void PlayClicked(object sender,RoutedEventArgs e)=>await TogglePlay();
    private async Task TogglePlay()
    {
        if(song==null||rendering)return;
        try {
            if(IsGame) {
                if(gameState=="playing"||gameState=="countdown")await engine!.Call("pause");
                else if(gameState=="paused")await engine!.Call("resume");
                else {var args=System.Text.Json.JsonSerializer.SerializeToNode(Options())!;args["startOffsetMs"]=position;await engine!.Call("play",args);}
                return;
            }
            if(playing){audio.Pause();playing=false;PlayButton.Content="继续试听";return;}
            if(position>=duration)position=0;
            if(audioFile==null){
                int version=revision;rendering=true;PlayButton.IsEnabled=false;Status.Text="正在生成实录音色试听…";
                var result=await engine!.Call("simulate",Options());
                if(version!=revision||closed)return;
                audioFile=result["path"]!.ToString();duration=Math.Max(duration,result["durationMs"]!.GetValue<double>());Roll.Duration=duration;Progress.Maximum=duration;
                playing=true;audio.Open(new Uri(audioFile));
            }else{audio.Position=TimeSpan.FromMilliseconds(position);audio.SpeedRatio=Speed.Value;audio.Play();playing=true;}
            PlayButton.Content="暂停试听";Status.Text="实录音色试听";
        }catch(Exception ex){playing=false;Status.Text=ex.Message;}finally{rendering=false;PlayButton.IsEnabled=song!=null;}
    }
    private async void StopClicked(object sender,RoutedEventArgs e)=>await Stop();
    private async Task Stop(){revision++;audio.Pause();playing=false;position=0;audio.Position=TimeSpan.Zero;if(engine!=null)try{await engine.Call("stop");}catch(Exception ex){Status.Text=ex.Message;}gameState="idle";PlayButton.Content=IsGame?"开始演奏":"开始试听";UpdateFrame();}
    private async Task Seek(double value){position=value;if(IsGame){try{await engine!.Call("seek",new{sourceTimeMs=value});}catch(Exception ex){Status.Text=ex.Message;}}else if(audioFile!=null)audio.Position=TimeSpan.FromMilliseconds(value);UpdateFrame();}
    private async void ProgressChanged(object sender,RoutedPropertyChangedEventArgs<double> e){if(ready&&!updating)await Seek(e.NewValue);}
    private async Task Tick()
    {
        if(closed||Roll.IsDragging)return;
        if(!IsGame){if(playing)position=audio.Position.TotalMilliseconds;UpdateFrame();return;}
        if(polling||(DateTime.UtcNow-lastPoll).TotalMilliseconds<100)return;
        polling=true;lastPoll=DateTime.UtcNow;
        try{var s=await engine!.Call("status");gameState=s["state"]!.ToString();if(gameState!="idle")position=s["sourceTimeMs"]!.GetValue<double>();PlayButton.Content=gameState=="playing"?"暂停演奏":gameState=="paused"?"继续演奏":"开始演奏";Status.Text=gameState=="countdown"?$"{s["countdownRemainingMs"]} 秒后开始，请切换到原神 · F8 停止":s["lastError"]?.ToString()??$"{gameState} · F8 停止";UpdateFrame();}catch(Exception ex){Status.Text=ex.Message;}finally{polling=false;}
    }
    private void UpdateFrame()
    {
        if(Roll==null||Progress==null)return;
        updating=true;Progress.Value=Math.Clamp(position,0,Progress.Maximum);updating=false;
        Roll.Position=position;Roll.InvalidateVisual();TimeLabel.Text=$"{Time(position)} / {Time(duration)}";
        var active=Roll.Notes.Where(n=>!n.Muted&&n.Start<=position&&n.Start+n.Duration>position).Select(n=>n.Key).ToHashSet();
        foreach(var (key,cap) in keyCaps)cap.Background=(Brush)new BrushConverter().ConvertFromString(active.Contains(key)?"#526D2A":"#2A3226")!;
    }
    private static string Time(double ms)=>TimeSpan.FromMilliseconds(Math.Max(0,ms)).ToString(@"mm\:ss");
    private void BuildKeys()
    {
        Keys.Children.Clear();keyCaps.Clear();if(Instrument.SelectedItem is not InstrumentItem inst)return;
        foreach(var row in inst.Data["rows"]!.AsArray()){
            var line=new DockPanel();
            line.Children.Add(new TextBlock{Text=row!["label"]!.ToString(),Width=36,FontSize=10,Foreground=(Brush)FindResource("Muted"),VerticalAlignment=VerticalAlignment.Center});
            var grid=new System.Windows.Controls.Primitives.UniformGrid{Columns=7,Margin=new Thickness(0,2,0,2)};
            foreach(var key in row!["keys"]!.AsArray()){
                var content=new Grid();
                content.Children.Add(new TextBlock{Text=key!["note"]!.ToString(),FontSize=10,Foreground=(Brush)FindResource("Muted")});
                content.Children.Add(new TextBlock{Text=key["key"]!.ToString(),FontSize=11,FontFamily=new FontFamily("Consolas"),HorizontalAlignment=HorizontalAlignment.Right});
                var cap=new Border{CornerRadius=new CornerRadius(9),BorderBrush=(Brush)FindResource("Stroke"),BorderThickness=new Thickness(1),Background=new SolidColorBrush(Color.FromRgb(42,50,38)),Margin=new Thickness(3),Padding=new Thickness(10,7,10,7),Child=content};
                keyCaps[key["key"]!.ToString()]=cap;grid.Children.Add(cap);
            }line.Children.Add(grid);Keys.Children.Add(line);
        }
    }
    private static void WriteSmoke(object data){string path=Path.Combine(EngineClient.FindRoot(),"artifacts","desktop-smoke.json");Directory.CreateDirectory(Path.GetDirectoryName(path)!);File.WriteAllText(path,System.Text.Json.JsonSerializer.Serialize(data));}
    private async Task SmokeTest()
    {
        var args=Environment.GetCommandLineArgs();int index=Array.IndexOf(args,"--smoke-test");string file=args.Length>index+1?args[index+1]:throw new Exception("缺少验证 MIDI 路径。");
        LoadFolder(Path.GetDirectoryName(file)!);
        await LoadSong(file);if(preview==null||Roll.Notes.Count==0)throw new Exception("预览未生成。");
        var result=await engine!.Call("simulate",Options());if(!File.Exists(result["path"]!.ToString()))throw new Exception("试听文件未生成。");
        var opened=new TaskCompletionSource<bool>();
        audio.MediaOpened+=(_,_)=>opened.TrySetResult(true);
        audio.MediaFailed+=(_,e)=>opened.TrySetException(e.ErrorException);
        audioFile=result["path"]!.ToString();audio.Open(new Uri(audioFile));
        await opened.Task.WaitAsync(TimeSpan.FromSeconds(15));
        await Seek(16000);bool preserved=!playing;
        UpdateLayout();var bitmap=new System.Windows.Media.Imaging.RenderTargetBitmap((int)ActualWidth,(int)ActualHeight,96,96,PixelFormats.Pbgra32);bitmap.Render(this);
        string screenshot=Path.Combine(EngineClient.FindRoot(),"artifacts","desktop.png");Directory.CreateDirectory(Path.GetDirectoryName(screenshot)!);using(var stream=File.Create(screenshot)){var png=new System.Windows.Media.Imaging.PngBitmapEncoder();png.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(bitmap));png.Save(stream);}
        WriteSmoke(new {ok=true,notes=Roll.Notes.Count,audio=result["path"]!.ToString(),pausedSeekPreserved=preserved});Application.Current.Shutdown();
    }
}
