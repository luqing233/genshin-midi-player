using System.Text.Json.Nodes;
using System.Windows.Controls;
using GenshinMidiPlayer.Models;

namespace GenshinMidiPlayer.Views;

public partial class MainWindow
{
    private object Options() => new { songId = song!["id"]!.ToString(), instrumentId = ((InstrumentItem)Instrument.SelectedItem).Id, arrangementMode = ((ComboBoxItem)Arrangement.SelectedItem).Tag.ToString(), transpose, speed = Speed.Value, selectedTracks = selectedTracks.ToArray(), startOffsetMs = 0 };
    private async Task RefreshPreview()
    {
        if (!ready || song == null)
            return;
        int version = ++revision;
        PlayButton.IsEnabled = false;
        audio.Close();
        audioFile = null;
        playing = false;
        SetFrameRendering(false);
        PlayButton.Content = IsGame ? "开始演奏" : "开始试听";
        try
        {
            gameClockVersion++;
            await engine!.Call("stop");
            gameState = "idle";
            var next = await engine!.Call("preview", Options());
            if (version != revision || closed)
                return;
            ApplyPreview(next);
        }
        catch (Exception ex) { Status.Text = ex.Message; }
    }
    private void ApplyPreview(JsonNode next, bool live = false)
    {
        preview = next;
        var notes = (next["displayNotes"] ?? next["notes"])!.AsArray();
        Roll.Notes = notes.Select(n => new RollNote(n!["startMs"]!.GetValue<double>(), n["durationMs"]!.GetValue<double>(), (n["midi"] ?? n["outputMidi"])!.GetValue<int>(), n["key"]?.ToString() ?? "", n["track"]?.GetValue<int>() ?? 0, n["participating"]?.GetValue<bool>() == false)).ToList();
        Roll.Duration = duration;
        Progress.Maximum = Math.Max(1, duration);
        position = Math.Min(position, duration);
        var inst = (InstrumentItem)Instrument.SelectedItem;
        Detail.Text = $"{inst.Name} · {inst.Data["rangeLabel"]} · {song["noteCount"]} 音符 · {song["trackCount"]} 音轨";
        if (!live)
            Status.Text = $"可演奏 {next["stats"]?["playable"]} / {next["stats"]?["total"]} · 原生桌面";
        TransposeLabel.Text = $"移调 {next["arrangement"]?["totalShiftSemitones"] ?? next["arrangement"]?["transpose"] ?? JsonValue.Create(transpose)}";
        if (!live)
            PlayButton.IsEnabled = next["notes"]!.AsArray().Count > 0 && !rendering;
        UpdateFrame();
    }
}
