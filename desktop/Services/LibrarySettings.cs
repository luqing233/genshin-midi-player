using System.IO;
using System.Text.Json;
using System.Text.Json.Nodes;
using GenshinMidiPlayer.Models;

namespace GenshinMidiPlayer.Services;

/// <summary>Local library discovery and the user's remembered folder.</summary>
public static class LibrarySettings
{
    private static readonly string SettingsFile = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "GenshinMidiPlayer", "settings.json");

    public static string? ReadFolder()
    {
        try
        {
            return File.Exists(SettingsFile)
                ? JsonNode.Parse(File.ReadAllText(SettingsFile))?["folder"]?.ToString()
                : null;
        }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
        catch (JsonException) { return null; }
        catch (InvalidOperationException) { return null; }
    }

    public static void SaveFolder(string folder)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(SettingsFile)!);
        File.WriteAllText(SettingsFile, JsonSerializer.Serialize(new
        {
            folder
        }));
    }

    public static IEnumerable<SongFile> ListSongs(string folder) => Directory.EnumerateFiles(folder)
        .Where(file => Path.GetExtension(file).Equals(".mid", StringComparison.OrdinalIgnoreCase)
            || Path.GetExtension(file).Equals(".midi", StringComparison.OrdinalIgnoreCase))
        .OrderBy(Path.GetFileName)
        .Select(file => new SongFile(Path.GetFileName(file), file));
}
