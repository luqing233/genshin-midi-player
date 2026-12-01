namespace GenshinMidiPlayer.Models;

public record RollNote(double Start, double Duration, int Pitch, string Key, int Track, bool Muted);
