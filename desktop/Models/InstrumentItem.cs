using System.Text.Json.Nodes;

namespace GenshinMidiPlayer.Models;

public record InstrumentItem(string Id, string Name, JsonNode Data)
{
    public override string ToString() => Name;
}
