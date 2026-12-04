using System.IO;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
using GenshinMidiPlayer.Models;
using GenshinMidiPlayer.Services;

namespace GenshinMidiPlayer.Views;

public partial class MainWindow
{
    private void LoadFolder(string folder)
    {
        files.Clear();
        files.AddRange(LibrarySettings.ListSongs(folder));
        FolderLabel.Text = $"{files.Count} 首 MIDI · {folder}";
        FolderLabel.ToolTip = folder;
        FilterSongs();
        if (!smoke)
            LibrarySettings.SaveFolder(folder);
    }
    private void ChooseFolder(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFolderDialog { Title = "选择 MIDI 曲谱文件夹" };
        if (dialog.ShowDialog(this) == true)
            try
            {
                LoadFolder(dialog.FolderName);
            }
            catch (Exception ex) { Status.Text = ex.Message; }
    }
    private void FilterSongs()
    {
        if (Songs != null)
            Songs.ItemsSource = files.Where(f => f.Name.Contains(Search.Text, StringComparison.OrdinalIgnoreCase)).ToList();
    }
    private void SearchChanged(object sender, TextChangedEventArgs e) => FilterSongs();
    private async void SongSelected(object sender, SelectionChangedEventArgs e)
    {
        if (ready && !updating && !loading && Songs.SelectedItem is SongFile file)
            await LoadSong(file.Path);
    }
    private async Task LoadSong(string path)
    {
        if (loading)
            return;
        loading = true;
        try
        {
            await Stop();
            song = await engine!.Call("load", new
            {
                path
            });
            transpose = song["suggestedTranspose"]?.GetValue<int>() ?? 0;
            duration = song["durationMs"]!.GetValue<double>();
            position = 0;
            SongTitle.Text = Path.GetFileNameWithoutExtension(song["name"]!.ToString());
            HeaderSong.Text = song["name"]!.ToString();
            LibrarySongTitle.Text = song["name"]!.ToString();
            LibrarySongMeta.Text = $"{Time(duration)} · {song["noteCount"]} 音符 · {song["trackCount"]} 音轨";
            updating = true;
            Songs.SelectedItem = files.FirstOrDefault(f => f.Path == path);
            updating = false;
            if (Songs.SelectedItem != null)
                Songs.ScrollIntoView(Songs.SelectedItem);
            selectedTracks.Clear();
            Tracks.Children.Clear();
            foreach (var track in song["tracks"]!.AsArray())
            {
                int index = track!["index"]!.GetValue<int>();
                selectedTracks.Add(index);
                var box = new CheckBox { Content = $"{track["name"]}  ·  {track["noteCount"]}", IsChecked = true };
                box.Click += async (_, _) => { if (box.IsChecked == true) selectedTracks.Add(index); else selectedTracks.Remove(index); await RefreshPreview(); };
                Tracks.Children.Add(box);
            }
            await RefreshPreview();
        }
        catch (Exception ex) { Status.Text = ex.Message; }
        finally { loading = false; }
    }
}
