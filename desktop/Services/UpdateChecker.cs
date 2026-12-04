using System.Net.Http;
using System.Reflection;
using System.Text.Json.Nodes;

namespace GenshinMidiPlayer.Services;

public static class UpdateChecker
{
    public const string ReleasesUrl = "https://github.com/luqing233/genshin-midi-player/releases/latest";
    private const string LatestApiUrl = "https://api.github.com/repos/luqing233/genshin-midi-player/releases/latest";

    public static async Task<string?> CheckLatestVersionAsync()
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(6) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("GenshinMidiPlayer");
        var release = JsonNode.Parse(await http.GetStringAsync(LatestApiUrl));
        string? tag = release?["tag_name"]?.ToString();
        return tag != null && IsNewer(tag, CurrentVersion()) ? tag : null;
    }

    public static Version CurrentVersion() =>
        Assembly.GetEntryAssembly()!.GetName().Version!;

    private static bool IsNewer(string tag, Version current)
    {
        string[] parts = tag.TrimStart('v', 'V').Split('.');
        if (parts.Length is < 2 or > 4)
            return false;
        var numbers = new int[parts.Length];
        for (int i = 0; i < parts.Length; i++)
            if (!int.TryParse(parts[i], out numbers[i]) || numbers[i] < 0)
                return false;
        int[] currentParts = [current.Major, current.Minor, current.Build, Math.Max(0, current.Revision)];
        for (int i = 0; i < currentParts.Length; i++)
        {
            int tagValue = i < numbers.Length ? numbers[i] : 0;
            if (tagValue != currentParts[i])
                return tagValue > currentParts[i];
        }
        return false;
    }
}
