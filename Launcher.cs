using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.IO.Pipes;
using System.Security.Principal;
using System.Text.RegularExpressions;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("小菲桌宠")]
[assembly: AssemblyProduct("小菲桌宠")]
[assembly: AssemblyDescription("独立桌面宠物")]


internal static class Launcher
{
    private static bool StartPreparedUpdate(string root, string data, bool checkedOnline)
    {
        string channel = Path.Combine(data, "updates", "win32-x64");
        try
        {
            string pointer = Path.Combine(channel, "active");
            if (!File.Exists(pointer)) return false;
            string tag = File.ReadAllText(pointer).Trim();
            if (!System.Text.RegularExpressions.Regex.IsMatch(tag, @"^\d{1,4}\.\d{1,4}\.\d{1,4}$")) return false;
            Version next = new Version(tag);
            Version current = Assembly.GetExecutingAssembly().GetName().Version;
            if (next <= new Version(current.Major, current.Minor, current.Build)) return false;
            string target = Path.Combine(channel, tag, "小菲桌宠", "小菲桌宠.exe");
            Version candidate = AssemblyName.GetAssemblyName(target).Version;
            if (next != new Version(candidate.Major, candidate.Minor, candidate.Build)) return false;
            var start = new ProcessStartInfo(target) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(target) };
            start.EnvironmentVariables["XIAOFEI_ORIGINAL_LAUNCHER"] = Environment.GetEnvironmentVariable("XIAOFEI_ORIGINAL_LAUNCHER") ?? Path.Combine(root, "小菲桌宠.exe");
            if (checkedOnline) start.EnvironmentVariables["XIAOFEI_UPDATE_CHECKED_FOR"] = target;
            else start.EnvironmentVariables.Remove("XIAOFEI_UPDATE_CHECKED_FOR");
            using (Process child = Process.Start(start)) { return child != null; }
        }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
        catch (BadImageFormatException) { return false; }
        catch (System.ComponentModel.Win32Exception) { return false; }
    }

    private const int StartupTimeout = 45000;

    private static void CheckAtStartup(string root, string data)
    {
        if (File.Exists(Path.Combine(data, "automatic-updates-off")) ||
            String.Equals(Application.ExecutablePath, Environment.GetEnvironmentVariable("XIAOFEI_UPDATE_CHECKED_FOR"), StringComparison.OrdinalIgnoreCase)) return;
        string runtime = Path.Combine(root, "runtime");
        string updater = Path.Combine(runtime, @"pet\runtime\electron-helper\desktop-updates.cjs");
        var start = new ProcessStartInfo(Path.Combine(runtime, @"electron\electron.exe"),
            "\"" + updater + "\" --startup \"" + data + "\"")
        { WorkingDirectory = runtime, UseShellExecute = false, CreateNoWindow = true };
        start.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
        try { using (var check = Process.Start(start)) { if (check != null) check.WaitForExit(); } }
        catch (System.ComponentModel.Win32Exception) { } // StartHost reports any missing local runtime.
    }

    private static bool Acquire(Mutex mutex, int timeout)
    {
        try { return mutex.WaitOne(timeout); }
        catch (AbandonedMutexException) { return true; }
    }

    private static void Recall(string name)
    {
        using (var pipe = new NamedPipeClientStream(".", name, PipeDirection.In, PipeOptions.Asynchronous,
                                                     TokenImpersonationLevel.Anonymous))
        {
            try { pipe.Connect(StartupTimeout); }
            catch (TimeoutException)
            {
                throw new IOException("检测到已有实例，但其唤回通道一直未就绪。如果正在使用 v1.1.0 或更早版本，请从旧版托盘退出，再打开这个便携版。");
            }
            using (var reader = new StreamReader(pipe, Encoding.UTF8))
            {
                var reply = reader.ReadLineAsync();
                if (!reply.Wait(8000)) throw new IOException("已连接桌宠，但桌宠窗口在 8 秒内没有回应。");
                if (reply.Result != "OK") throw new IOException(reply.Result ?? "桌宠窗口在确认唤回前关闭了连接。");
            }
        }
    }

    private static void RequireFile(string root, string relative)
    {
        if (!File.Exists(Path.Combine(root, relative)))
            throw new FileNotFoundException("缺少或无法读取文件：\n" + relative + "\n请将整个便携 ZIP 完整解压到同一个文件夹，再打开小菲桌宠。");
    }

    private static void StartHost(string root, string home, string data, string pipe)
    {
        string runtime = Path.Combine(root, "runtime");
        string electron = Path.Combine(runtime, @"electron\electron.exe");
        string host = Path.Combine(runtime, @"pet\lib\standalone.js");
        foreach (var file in new[] { @"electron\electron.exe", @"electron\icudtl.dat", @"electron\resources.pak",
                                      @"pet\lib\standalone.js", @"pet\runtime\electron-helper\main.js",
                                      @"pet\runtime\electron-helper\index.html", @"pet\runtime\electron-helper\desktop-recall.cjs",
                                      "desktop-default.json" })
            RequireFile(root, Path.Combine("runtime", file));
        Directory.CreateDirectory(data);
        string config = Path.Combine(data, "main-config.jsonc");
        if (!File.Exists(config)) File.Copy(Path.Combine(runtime, "desktop-default.json"), config);
        var start = new ProcessStartInfo(electron, "\"" + host + "\" --port 17340")
        {
            WorkingDirectory = runtime, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardError = true, RedirectStandardOutput = true,
            StandardErrorEncoding = Encoding.UTF8, StandardOutputEncoding = Encoding.UTF8
        };
        foreach (var key in new[] { "DSH_PET_BRIDGE", "DSH_PET_CONFIG_URL", "DSH_PET_HOST_PID", "DSH_PET_OPEN_TARGET", "DSH_PET_PETS" })
            start.EnvironmentVariables.Remove(key);
        start.EnvironmentVariables["DSH_HOME"] = home;
        start.EnvironmentVariables["XIAOFEI_LAUNCHER"] = Environment.GetEnvironmentVariable("XIAOFEI_ORIGINAL_LAUNCHER") ?? Application.ExecutablePath;
        start.EnvironmentVariables["DSH_PET_ELECTRON_PATH"] = electron;
        start.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
        start.EnvironmentVariables["XIAOFEI_RECALL_PIPE"] = pipe;

        using (var child = new Process { StartInfo = start })
        using (var changed = new ManualResetEvent(false))
        {
            bool ready = false;
            string detail = "", fatal = "";
            object sync = new object();
            DataReceivedEventHandler observe = delegate(object sender, DataReceivedEventArgs args) {
                string line = args.Data;
                if (String.IsNullOrWhiteSpace(line)) return;
                lock (sync)
                {
                    if (line.EndsWith("[xiaofei-pet-ready]", StringComparison.Ordinal)) { ready = true; changed.Set(); }
                    if (Regex.IsMatch(line, @"桌面小窗\s+0 只"))
                        fatal = "当前配置中没有桌面角色。请在 main-config.jsonc 的 pets 中将 display 设为 desktop 或 both。";
                    if (line.Contains("[xiaofei-start-error]")) fatal = line.Substring(line.IndexOf("[xiaofei-start-error]") + 21).Trim();
                    if (Regex.IsMatch(line, @"(?i)\berror\b|cannot find|模块|失败|ERR_|ENOENT|EACCES|exception|fatal|exited \(code")) {
                        line = Regex.Replace(line, @"(?i)(https?://\S+|(?:token|api[_-]?key)=[^\s&]+)", "[已隐藏]");
                        if (!line.TrimStart().StartsWith("at ") && !line.TrimStart().StartsWith("code:")) detail = line.Substring(0, Math.Min(500, line.Length));
                    }
                    if (fatal.Length > 0) changed.Set();
                }
            };
            child.OutputDataReceived += observe;
            child.ErrorDataReceived += observe;
            child.Start();
            child.BeginErrorReadLine();
            child.BeginOutputReadLine();
            var elapsed = Stopwatch.StartNew();
            while (!changed.WaitOne(100) && !child.HasExited && elapsed.ElapsedMilliseconds < StartupTimeout) { }
            if (child.HasExited) child.WaitForExit(); // drain redirected output before reporting
            string reason;
            lock (sync)
                reason = fatal.Length > 0 ? fatal : ready ? null : (child.HasExited
                    ? "桌宠服务在角色显示前退出，退出码 0x" + child.ExitCode.ToString("X8") + "。"
                    : "服务已启动，但在 45 秒内没有收到角色绘制完成的确认。") + (detail.Length == 0 ? "" : "\n" + detail);
            if (reason != null)
            {
                if (!child.HasExited) { try { child.Kill(); } catch (InvalidOperationException) { } }
                child.WaitForExit();
                throw new IOException(reason);
            }
            child.WaitForExit();
            if (child.ExitCode != 0)
                throw new IOException("桌宠服务退出，退出码 0x" + child.ExitCode.ToString("X8") + "。\n" + detail);
        }
    }

    [STAThread]
    private static int Main()
    {
        try
        {
            string root = AppDomain.CurrentDomain.BaseDirectory;
            string home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".bigfish-desktop");
            string data = Path.Combine(home, "dsh-pet");
            string pipe = "XiaofeiDesktop.Recall." + WindowsIdentity.GetCurrent().User.Value + "." + Process.GetCurrentProcess().SessionId;
            using (var gate = new Mutex(false, @"Local\BigFishDesktop.Startup"))
            using (var mutex = new Mutex(false, @"Local\BigFishDesktop.Standalone"))
            {
                Acquire(gate, Timeout.Infinite);
                bool first = false;
                try
                {
                    first = Acquire(mutex, 0);
                    if (first)
                    {
                        // Let an already prepared launcher use its own update logic.
                        bool forwarded = StartPreparedUpdate(root, data, false);
                        if (!forwarded)
                        {
                            CheckAtStartup(root, data);
                            forwarded = StartPreparedUpdate(root, data, true);
                        }
                        if (forwarded) { mutex.ReleaseMutex(); return 0; }
                    }
                }
                finally { gate.ReleaseMutex(); }
                if (!first) Recall(pipe);
                else
                {
                    try { StartHost(root, home, data, pipe); }
                    finally { mutex.ReleaseMutex(); }
                }
            }
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show(error.GetBaseException().Message, "小菲桌宠 · 启动或唤回失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}

