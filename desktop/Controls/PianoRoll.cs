using System.Windows;
using System.Windows.Input;
using System.Windows.Media;
using GenshinMidiPlayer.Models;

namespace GenshinMidiPlayer.Controls;

public sealed class PianoRoll : FrameworkElement
{
    public List<RollNote> Notes { get; set; } = [];
    public double Duration { get; set; } = 1;
    public double Position
    {
        get; set;
    }
    public event Action<double>? Seek;
    public event Action<double>? ScrubPreview;
    private bool dragging;
    private static readonly Brush[] Colors = { Brush("#C3FD43"), Brush("#F0C66C"), Brush("#7DA9C9"), Brush("#D4796D"), Brush("#A99AC9"), Brush("#9FB475") };
    private static Brush Brush(string color)
    {
        var b = (SolidColorBrush)new BrushConverter().ConvertFromString(color)!;
        b.Freeze();
        return b;
    }
    public PianoRoll()
    {
        ClipToBounds = true;
        Cursor = Cursors.SizeWE;
    }
    protected override void OnRender(DrawingContext dc)
    {
        double width = Math.Max(1, ActualWidth - 40), height = Math.Max(1, ActualHeight - 20);
        dc.DrawRoundedRectangle(Brush("#171D16"), null, new Rect(0, 0, ActualWidth, ActualHeight), 10, 10);
        double duration = Math.Max(1, Duration), progress = Math.Clamp(Position / duration, 0, 1);
        double span = Math.Min(duration, Math.Clamp(width / 70 * 1000, 6000, 20000)), start = (duration - span) * progress;
        int low = Notes.Count > 0 ? Notes.Min(n => n.Pitch) - 2 : 45, high = Notes.Count > 0 ? Notes.Max(n => n.Pitch) + 2 : 86;
        double Y(int pitch) => 10 + (high - pitch) * height / Math.Max(1, high - low);
        var grid = new Pen(Brush("#2F392B"), .5);
        for (int pitch = low; pitch <= high; pitch++)
            if (pitch % 12 == 0)
            {
                double y = Y(pitch);
                dc.DrawLine(grid, new Point(32, y), new Point(ActualWidth, y));
                dc.DrawText(new FormattedText($"C{pitch / 12 - 1}", System.Globalization.CultureInfo.InvariantCulture, FlowDirection.LeftToRight, new Typeface("Segoe UI"), 10, Brush("#929C8C"), VisualTreeHelper.GetDpi(this).PixelsPerDip), new Point(3, y - 6));
            }
        for (double t = Math.Floor(start / 1000) * 1000; t < start + span; t += 1000)
        {
            double x = 32 + (t - start) / span * width;
            if (x >= 32)
                dc.DrawLine(grid, new Point(x, 10), new Point(x, height));
        }
        dc.PushClip(new RectangleGeometry(new Rect(32, 0, width, ActualHeight)));
        foreach (var n in Notes)
        {
            if (n.Start + n.Duration < start || n.Start > start + span)
                continue;
            bool active = n.Start <= Position && n.Start + n.Duration > Position;
            var color = n.Muted ? Brush("#555B54") : active ? Colors[0] : Colors[Math.Abs(n.Track) % Colors.Length];
            dc.DrawRoundedRectangle(color, null, new Rect(32 + (n.Start - start) / span * width, Y(n.Pitch) - 3, Math.Max(2, n.Duration / span * width), 5), 1, 1);
        }
        dc.Pop();
        double cursor = 32 + progress * width;
        dc.DrawLine(new Pen(Brush("#F0C66C"), 1), new Point(cursor, 0), new Point(cursor, ActualHeight));
    }
    protected override void OnMouseLeftButtonDown(MouseButtonEventArgs e)
    {
        dragging = true;
        CaptureMouse();
        Move(e);
        e.Handled = true;
    }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        if (dragging)
            Move(e);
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
