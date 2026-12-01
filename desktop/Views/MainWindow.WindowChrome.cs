using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;

namespace GenshinMidiPlayer.Views;

public partial class MainWindow
{
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
    private void ApplyWindowCorners()
    {
        var handle = new WindowInteropHelper(this).Handle;
        int rounded = 2, dark = 1;
        // Windows 11 uses DWM rounding; WindowChrome supplies the older-Windows fallback.
        _ = DwmSetWindowAttribute(handle, 33, ref rounded, sizeof(int));
        _ = DwmSetWindowAttribute(handle, 20, ref dark, sizeof(int));
    }
    private void MinimizeWindow(object sender, RoutedEventArgs e) => SystemCommands.MinimizeWindow(this);
    private void ToggleMaximizeWindow(object sender, RoutedEventArgs e)
    {
        if (WindowState == WindowState.Maximized)
            SystemCommands.RestoreWindow(this);
        else
            SystemCommands.MaximizeWindow(this);
    }
    private void CloseWindow(object sender, RoutedEventArgs e) => SystemCommands.CloseWindow(this);
    private void UpdateWindowCaption()
    {
        bool maximized = WindowState == WindowState.Maximized;
        MaximizeButton.ToolTip = maximized ? "还原" : "最大化";
        System.Windows.Automation.AutomationProperties.SetName(MaximizeButton, maximized ? "还原窗口" : "最大化窗口");
        MaximizeIcon.Data = Geometry.Parse(maximized ? "M 3,3 L 3,0 12,0 12,9 9,9 M 0,3 L 9,3 9,12 0,12 Z" : "M 1,1 L 11,1 11,11 1,11 Z");
    }
}
