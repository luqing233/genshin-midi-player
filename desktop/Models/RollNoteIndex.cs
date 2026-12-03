namespace GenshinMidiPlayer.Models;

// Maintain original paint order, including muted bars underneath participating notes.
internal sealed class RollNoteIndex
{
    private readonly IReadOnlyList<RollNote> notes;
    private readonly int[] byStart, byEnd;
    private readonly double[] starts, ends, maxEndByStart;
    private readonly Dictionary<string, (double[] Starts, double[] Ends)> keys;
    private readonly SortedSet<int> visible = [];
    private int nextStart, nextEnd;
    private double previousLeft = double.PositiveInfinity, previousRight;

    internal RollNoteIndex(IReadOnlyList<RollNote> notes)
    {
        this.notes = notes;
        var indices = Enumerable.Range(0, notes.Count);
        byStart = indices.OrderBy(i => notes[i].Start).ToArray();
        byEnd = indices.OrderBy(i => End(notes[i])).ToArray();
        starts = byStart.Select(i => notes[i].Start).ToArray();
        ends = byEnd.Select(i => End(notes[i])).ToArray();
        maxEndByStart = new double[notes.Count];
        double maxEnd = double.NegativeInfinity;
        for (int i = 0; i < byStart.Length; i++)
            maxEndByStart[i] = maxEnd = Math.Max(maxEnd, End(notes[byStart[i]]));
        keys = notes.Where(n => !n.Muted && n.Duration > 0).GroupBy(n => n.Key)
            .ToDictionary(g => g.Key, g => (g.Select(n => n.Start).Order().ToArray(), g.Select(End).Order().ToArray()));
        Low = notes.Count == 0 ? 45 : notes.Min(n => n.Pitch) - 2;
        High = notes.Count == 0 ? 86 : notes.Max(n => n.Pitch) + 2;
    }

    internal int Low { get; }
    internal int High { get; }
    private static double End(RollNote n) => n.Start + n.Duration;

    // First timestamp >= value, or > value if equality is included in the count.
    private static int Bound(double[] times, double value, bool includeEqual)
    {
        int left = 0, right = times.Length;
        while (left < right)
        {
            int mid = left + (right - left) / 2;
            if (times[mid] < value || (includeEqual && times[mid] == value))
                left = mid + 1;
            else
                right = mid;
        }
        return left;
    }

    internal bool IsKeyActive(string key, double time) =>
        keys.TryGetValue(key, out var events) &&
        Bound(events.Starts, time, true) > Bound(events.Ends, time, true);

    internal SortedSet<int> Visible(double left, double right)
    {
        if (left < previousLeft || right < previousRight || left > previousRight)
        {
            visible.Clear();
            nextStart = Bound(maxEndByStart, left, false);
            nextEnd = Bound(ends, left, false);
        }
        while (nextStart < starts.Length && starts[nextStart] <= right)
        {
            int index = byStart[nextStart++];
            if (End(notes[index]) >= left)
                visible.Add(index);
        }
        while (nextEnd < ends.Length && ends[nextEnd] < left)
            visible.Remove(byEnd[nextEnd++]);
        previousLeft = left;
        previousRight = right;
        return visible;
    }
}
