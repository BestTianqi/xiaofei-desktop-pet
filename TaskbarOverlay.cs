using System;
using System.Globalization;
using System.Runtime.InteropServices;

internal static class TaskbarOverlay
{
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool SetProp(IntPtr window, string name, IntPtr value);

    private static int Main(string[] args)
    {
        long handle;
        uint expectedOwner, actualOwner;
        if (args.Length != 2 || !long.TryParse(args[0], NumberStyles.HexNumber,
                CultureInfo.InvariantCulture, out handle) || !uint.TryParse(args[1], out expectedOwner))
            return 1;

        var window = new IntPtr(handle);
        if (GetWindowThreadProcessId(window, out actualOwner) == 0 || actualOwner != expectedOwner)
            return 2;

        // Its transparent margins may cover a monitor. Keep the shell's taskbar available.
        return SetProp(window, "NonRudeHWND", new IntPtr(1)) ? 0 : Marshal.GetLastWin32Error();
    }
}
