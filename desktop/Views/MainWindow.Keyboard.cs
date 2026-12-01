using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using GenshinMidiPlayer.Models;

namespace GenshinMidiPlayer.Views;

public partial class MainWindow
{
    private void UpdateFrame()
    {
        if (Roll == null || Progress == null)
            return;
        updating = true;
        Progress.Value = Math.Clamp(position, 0, Progress.Maximum);
        updating = false;
        Roll.Position = position;
        Roll.InvalidateVisual();
        TimeLabel.Text = $"{Time(position)} / {Time(duration)}";
        var active = Roll.Notes.Where(n => !n.Muted && n.Start <= position && n.Start + n.Duration > position).Select(n => n.Key).ToHashSet();
        foreach (var (key, cap) in keyCaps)
            cap.Background = (Brush)new BrushConverter().ConvertFromString(active.Contains(key) ? "#526D2A" : "#2A3226")!;
    }
    private static string Time(double ms) => TimeSpan.FromMilliseconds(Math.Max(0, ms)).ToString(@"mm\:ss");
    private void BuildKeys()
    {
        Keys.Children.Clear();
        keyCaps.Clear();
        if (Instrument.SelectedItem is not InstrumentItem inst)
            return;
        foreach (var row in inst.Data["rows"]!.AsArray())
        {
            var line = new DockPanel();
            line.Children.Add(new TextBlock { Text = row!["label"]!.ToString(), Width = 36, FontSize = 10, Foreground = (Brush)FindResource("Muted"), VerticalAlignment = VerticalAlignment.Center });
            var grid = new System.Windows.Controls.Primitives.UniformGrid { Columns = 7, Margin = new Thickness(0, 2, 0, 2) };
            foreach (var key in row!["keys"]!.AsArray())
            {
                var content = new Grid();
                content.Children.Add(new TextBlock { Text = key!["note"]!.ToString(), FontSize = 10, Foreground = (Brush)FindResource("Muted") });
                content.Children.Add(new TextBlock { Text = key["key"]!.ToString(), FontSize = 11, FontFamily = new FontFamily("Consolas"), HorizontalAlignment = HorizontalAlignment.Right });
                var cap = new Border { CornerRadius = new CornerRadius(9), BorderBrush = (Brush)FindResource("Stroke"), BorderThickness = new Thickness(1), Background = new SolidColorBrush(Color.FromRgb(42, 50, 38)), Margin = new Thickness(3), Padding = new Thickness(10, 7, 10, 7), Child = content };
                keyCaps[key["key"]!.ToString()] = cap;
                grid.Children.Add(cap);
            }
            line.Children.Add(grid);
            Keys.Children.Add(line);
        }
    }
}
