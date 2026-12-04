using System.Windows;
using System.Windows.Input;
using System.Windows.Media;
using GenshinMidiPlayer.Models;

namespace GenshinMidiPlayer.Controls;

public sealed class PianoRoll : FrameworkElement
{
    private RollNoteIndex noteIndex = new([]);
    public IReadOnlyList<RollNote> Notes
    {
        get;
        set
        {
            field = value;
            noteIndex = new RollNoteIndex(value);
            InvalidateVisual();
        }
    } = [];
    public bool IsKeyActive(string key, double time) => noteIndex.IsKeyActive(key, time);
    public double Duration { get; set; } = 1;
    public double Position
    {
        get; set;
    }
    public event Action<double>? Seek;
    public event Action<double>? ScrubPreview;
    private bool dragging;
    private static Brush ThemeBrush(string key) => (Brush)Application.Current.FindResource(key);
    private readonly Brush[] trackBrushes = { ThemeBrush("Melody"), ThemeBrush("Bass"), ThemeBrush("TrackThree"), ThemeBrush("TrackFour"), ThemeBrush("TrackFive"), ThemeBrush("TrackSix") };
    private readonly Brush mutedNote = ThemeBrush("MutedNote");
    private readonly Brush surface = ThemeBrush("RollSurface");
    private readonly Brush label = ThemeBrush("Muted");
    private readonly Pen grid = new(ThemeBrush("RollGrid"), .5);
    private readonly Pen playhead = new(ThemeBrush("Accent"), 1);
    public PianoRoll()
    {
        ClipToBounds = true;
    }
    // Only the playhead line starts a scrub; clicking elsewhere on the roll
    // must never jump the position.
    private const double GrabThreshold = 8;
    private double PlayheadX => 32 + Math.Clamp(Position / Math.Max(1, Duration), 0, 1) * Math.Max(1, ActualWidth - 40);
    protected override void OnRender(DrawingContext dc)
    {
        double width = Math.Max(1, ActualWidth - 40), height = Math.Max(1, ActualHeight - 20);
        dc.DrawRoundedRectangle(surface, null, new Rect(0, 0, ActualWidth, ActualHeight), 10, 10);
        double duration = Math.Max(1, Duration), progress = Math.Clamp(Position / duration, 0, 1);
        double span = Math.Min(duration, Math.Clamp(width / 70 * 1000, 6000, 20000)), start = (duration - span) * progress;
        int low = noteIndex.Low, high = noteIndex.High;
        double Y(int pitch) => 10 + (high - pitch) * height / Math.Max(1, high - low);
        for (int pitch = low; pitch <= high; pitch++)
            if (pitch % 12 == 0)
            {
                double y = Y(pitch);
                dc.DrawLine(grid, new Point(32, y), new Point(ActualWidth, y));
                dc.DrawText(new FormattedText($"C{pitch / 12 - 1}", System.Globalization.CultureInfo.InvariantCulture, FlowDirection.LeftToRight, new Typeface("Segoe UI"), 10, label, VisualTreeHelper.GetDpi(this).PixelsPerDip), new Point(3, y - 6));
            }
        for (double t = Math.Floor(start / 1000) * 1000; t < start + span; t += 1000)
        {
            double x = 32 + (t - start) / span * width;
            if (x >= 32)
                dc.DrawLine(grid, new Point(x, 10), new Point(x, height));
        }
        dc.PushClip(new RectangleGeometry(new Rect(32, 0, width, ActualHeight)));
        foreach (int index in noteIndex.Visible(start, start + span))
        {
            var n = Notes[index];
            bool active = n.Start <= Position && n.Start + n.Duration > Position;
            var color = n.Muted ? mutedNote : active ? trackBrushes[0] : trackBrushes[Math.Abs(n.Track) % trackBrushes.Length];
            dc.DrawRoundedRectangle(color, null, new Rect(32 + (n.Start - start) / span * width, Y(n.Pitch) - 3, Math.Max(2, n.Duration / span * width), 5), 1, 1);
        }
        dc.Pop();
        double cursor = 32 + progress * width;
        dc.DrawLine(playhead, new Point(cursor, 0), new Point(cursor, ActualHeight));
    }
    protected override void OnMouseLeftButtonDown(MouseButtonEventArgs e)
    {
        if (Math.Abs(e.GetPosition(this).X - PlayheadX) > GrabThreshold)
            return;
        dragging = true;
        CaptureMouse();
        Move(e);
        e.Handled = true;
    }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        if (dragging)
            Move(e);
        else
            Cursor = Math.Abs(e.GetPosition(this).X - PlayheadX) <= GrabThreshold ? Cursors.SizeWE : Cursors.Arrow;
    }
    protected override void OnMouseLeftButtonUp(MouseButtonEventArgs e)
    {
        if (dragging)
        {
            Move(e);
            dragging = false;
            ReleaseMouseCapture();
            Seek?.Invoke(Position);
        }
    }
    protected override void OnLostMouseCapture(MouseEventArgs e)
    {
        base.OnLostMouseCapture(e);
        if (dragging)
        {
            dragging = false;
            Seek?.Invoke(Position);
        }
    }
    private void Move(MouseEventArgs e)
    {
        PreviewScrub(e.GetPosition(this).X);
    }
    internal void PreviewScrub(double x)
    {
        Position = Math.Clamp((x - 32) / Math.Max(1, ActualWidth - 40), 0, 1) * Duration;
        InvalidateVisual();
        ScrubPreview?.Invoke(Position);
    }
    public bool IsDragging => dragging;
}
