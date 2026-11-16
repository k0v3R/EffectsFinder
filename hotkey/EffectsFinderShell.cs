// EffectsFinder — native shell of the search window (Windows, .NET Framework 4.6+).
//
// Why: CEP cannot remove the window frame, while a popup frameless search box
// is needed. The window is created by a native process:
// borderless WebView2 + a global hotkey. Architecture:
// the shell shows the UI (the same index.html), while the ExtendScript runs
// through the invisible CEP launcher and the file mailbox
// (%APPDATA%\EffectsFinder\bridge).
//
// There is no tray icon. The search window itself has no settings — they live
// in the CEP panel (Window → Extensions → Effects Finder).
//
// Build: scripts\build-hotkey.ps1 (csc.exe + the official WebView2 SDK from NuGet).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace EffectsFinder
{
    internal static class Program
    {
        internal const string DefaultHotkeyText = "2,32,Ctrl+Space";
        /* The command hotkey: opens the window directly in command mode. */
        /* 2026-11-13: was 3,32,Ctrl+Alt+Space. */
        internal const string DefaultHotkey2Text = "1,32,Alt+Space";
        internal const string AppVersion = "0.8.7";

        /* Form reference: Application.Run without a MainForm will not hold one. */
        internal static ShellForm Current;

        [STAThread]
        private static void Main(string[] args)
        {
            string dataDir = null;
            string extPath = null;
            bool selfTest = false;
            bool showAtStart = false;
            bool probeMode = false;

            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--data" && i + 1 < args.Length) { dataDir = args[i + 1]; i++; }
                else if (args[i] == "--ext" && i + 1 < args.Length) { extPath = args[i + 1]; i++; }
                else if (args[i] == "--selftest") { selfTest = true; }
                else if (args[i] == "--probe") { probeMode = true; showAtStart = true; }
                else if (args[i] == "--show") { showAtStart = true; }
            }

            if (string.IsNullOrEmpty(dataDir))
            {
                dataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "EffectsFinder");
            }
            if (string.IsNullOrEmpty(extPath))
            {
                extPath = Path.GetDirectoryName(Path.GetDirectoryName(
                    System.Reflection.Assembly.GetExecutingAssembly().Location));
            }

            try { Directory.CreateDirectory(dataDir); } catch { /* ignore */ }

            bool createdNew;
            using (var mutex = new Mutex(true, "Local\\EffectsFinderShell", out createdNew))
            {
                if (!createdNew) return; /* the shell is already running */

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                if (selfTest)
                {
                    RunSelfTest(dataDir, extPath);
                    return;
                }

                try
                {
                    var form = new ShellForm(dataDir, extPath, false);
                    IntPtr handle = form.Handle; /* creates the window, registers the hotkey, spins up WebView */
                    GC.KeepAlive(handle);

                    Current = form;

                    if (showAtStart)
                    {
                        /* Debug mode: show right away (tests and screenshots). */
                        var showTimer = new System.Windows.Forms.Timer { Interval = 700 };
                        showTimer.Tick += delegate
                        {
                            showTimer.Stop();
                            showTimer.Dispose();
                            form.ShowAtCursor();
                        };
                        showTimer.Start();

                        if (probeMode)
                        {
                            /* Extended-window diagnostics: --probe. */
                            var probeTimer = new System.Windows.Forms.Timer { Interval = 2500 };
                            probeTimer.Tick += delegate
                            {
                                probeTimer.Stop();
                                probeTimer.Dispose();
                                var typeTimer = new System.Windows.Forms.Timer { Interval = 2500 };
                                typeTimer.Tick += delegate
                                {
                                    typeTimer.Stop();
                                    typeTimer.Dispose();
                                    form.ProbeSearch(dataDir);
                                };
                                typeTimer.Start();
                            };
                            probeTimer.Start();
                        }
                    }

                    Application.Run(new ApplicationContext());
                    Current = null;
                }
                catch (Exception ex)
                {
                    /* No message box (user rule: no popups anywhere) — shell.log only. */
                    Log(dataDir, "fatal: " + ex);
                }
            }
        }

        /* P/Invoke for the rounding-region self-check. */
        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateRectRgn(int left, int top, int right, int bottom);

        [DllImport("user32.dll")]
        private static extern int GetWindowRgn(IntPtr hWnd, IntPtr region);

        [DllImport("gdi32.dll", EntryPoint = "GetRegionData")]
        private static extern int GetRegionData(IntPtr region, int size, IntPtr buffer);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr hObject); /* probe regions are ours to free */

        internal static void Log(string dataDir, string message)
        {            try
            {
                string path = Path.Combine(dataDir, "shell.log");
                var info = new FileInfo(path);
                if (info.Exists && info.Length > 131072) { try { info.Delete(); } catch { /* ignore */ } }
                File.AppendAllText(path,
                    DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + message + Environment.NewLine,
                    new UTF8Encoding(true));
            }
            catch { /* logging must never crash the app */ }
        }

        /* Self-test: brings the window up, takes a screenshot and writes a report. */
        private static void RunSelfTest(string dataDir, string extPath)
        {
            var lines = new List<string>();
            try
            {
                string runtime = "unknown";
                try { runtime = CoreWebView2Environment.GetAvailableBrowserVersionString(); }
                catch (Exception ex) { runtime = "missing: " + ex.Message; }
                lines.Add("webview2Runtime=" + runtime);
                lines.Add("data=" + dataDir);
                lines.Add("ext=" + extPath);
                lines.Add("pageExists=" + File.Exists(Path.Combine(extPath, "index.html")));

                var form = new ShellForm(dataDir, extPath, true);
                form.ShowAtCursor();
                for (int i = 0; i < 60; i++)
                {
                    Application.DoEvents();
                    System.Threading.Thread.Sleep(100);
                }

                lines.Add("visible=" + form.Visible);
                lines.Add("bounds=" + form.Left + "," + form.Top + "," + form.Width + "," + form.Height);
                lines.Add("webviewReady=" + form.WebViewReady);
                lines.Add("loaded=" + form.PageLoaded);
                lines.Add("hotkey=" + (form.ActiveHotkey == null ? "none" : form.ActiveHotkey.Label));
                lines.Add("hotkey2=" + (form.ActiveHotkey2 == null ? "none" : form.ActiveHotkey2.Label));

                try
                {
                    string png = Path.Combine(dataDir, "shell-selftest.png");
                    using (var bitmap = new Bitmap(form.Width, form.Height))
                    {
                        using (var graphics = Graphics.FromImage(bitmap))
                        {
                            graphics.CopyFromScreen(form.Left, form.Top, 0, 0, new Size(form.Width, form.Height));
                        }
                        bitmap.Save(png, ImageFormat.Png);
                    }
                    lines.Add("screenshot=" + png);
                }
                catch (Exception ex) { lines.Add("screenshotError=" + ex.Message); }

                /* Window read-back: rounding region and corner pixels. */
                IntPtr probe = CreateRectRgn(10, 10, 110, 110);
                try
                {
                    int kind = GetWindowRgn(form.Handle, probe);
                    lines.Add("cornerPref=" + (form.DwmRounding ? "dwm-antialiased" : "gdi-region"));
                    lines.Add("regionKind=" + kind); /* with DWM rounding it is always 0, no region applied */
                    int size = GetRegionData(probe, 0, IntPtr.Zero);
                    if (size > 0)
                    {
                        byte[] buffer = new byte[size];
                        IntPtr mem = Marshal.AllocHGlobal(size);
                        try
                        {
                            if (GetRegionData(probe, size, mem) > 0)
                            {
                                Marshal.Copy(mem, buffer, 0, size);
                                /* RGNDATAHEADER: dwSize(0), iType(4), nCount(8), nRgnSize(12), bounds(16..31) */
                                int l = BitConverter.ToInt32(buffer, 16);
                                int t = BitConverter.ToInt32(buffer, 20);
                                int r = BitConverter.ToInt32(buffer, 24);
                                int b = BitConverter.ToInt32(buffer, 28);
                                lines.Add("regionBounds=" + l + "," + t + " " + r + "," + b);
                            }
                        }
                        finally { Marshal.FreeHGlobal(mem); }
                    }
                }
                catch (Exception ex) { lines.Add("regionError=" + ex.Message); }
                finally { DeleteObject(probe); } /* the probe region stays ours (unlike the SetWindowRgn case) — free it */
                try
                {
                    string pngPath = Path.Combine(dataDir, "shell-selftest.png");
                    using (var sample = new Bitmap(pngPath))
                    {
                        lines.Add("pixelTL=" + sample.GetPixel(1, 1).R + "," + sample.GetPixel(1, 1).G + "," + sample.GetPixel(1, 1).B);
                        lines.Add("pixelTR=" + sample.GetPixel(sample.Width - 2, 1).R + "," + sample.GetPixel(sample.Width - 2, 1).G + "," + sample.GetPixel(sample.Width - 2, 1).B);
                        lines.Add("pixelCentre=" + sample.GetPixel(sample.Width / 2, sample.Height / 2).R + "," + sample.GetPixel(sample.Width / 2, sample.Height / 2).G + "," + sample.GetPixel(sample.Width / 2, sample.Height / 2).B);
                    }
                }
                catch { /* ignore */ }

                form.Close();
            }
            catch (Exception ex)
            {
                lines.Add("error=" + ex);
            }

            try
            {
                File.WriteAllText(Path.Combine(dataDir, "selftest.txt"),
                    string.Join(Environment.NewLine, lines.ToArray()) + Environment.NewLine,
                    new UTF8Encoding(true));
            }
            catch { /* ignore */ }
        }
    }

    /* Parsing and describing a combo: "mods,vk,label". */
    internal sealed class HotkeySpec
    {
        internal uint Mods;
        internal uint Vk;
        internal string Label;

        internal HotkeySpec(uint mods, uint vk, string label)
        {
            Mods = mods;
            Vk = vk;
            Label = string.IsNullOrEmpty(label) ? Describe(mods, vk) : label;
        }

        public override string ToString()
        {
            return Mods + "," + Vk + "," + Label;
        }

        internal static HotkeySpec Parse(string text)
        {
            if (string.IsNullOrEmpty(text)) return null;
            string[] parts = text.Trim().Split(',');
            if (parts.Length < 2) return null;

            uint mods;
            uint vk;
            if (!uint.TryParse(parts[0].Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out mods)) return null;
            if (!uint.TryParse(parts[1].Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out vk)) return null;
            if (vk == 0) return null;

            string label = parts.Length > 2
                ? string.Join(",", parts, 2, parts.Length - 2).Trim()
                : Describe(mods, vk);
            return new HotkeySpec(mods, vk, label);
        }

        internal static string Describe(uint mods, uint vk)
        {
            var sb = new StringBuilder();
            if ((mods & 0x2) != 0) sb.Append("Ctrl+");
            if ((mods & 0x1) != 0) sb.Append("Alt+");
            if ((mods & 0x4) != 0) sb.Append("Shift+");
            if ((mods & 0x8) != 0) sb.Append("Win+");
            sb.Append(KeyName(vk));
            return sb.ToString();
        }

        private static string KeyName(uint vk)
        {
            if (vk == 32) return "Space";
            if (vk >= 112 && vk <= 135) return "F" + (vk - 111);
            if ((vk >= 65 && vk <= 90) || (vk >= 48 && vk <= 57)) return ((char)vk).ToString();
            if (vk >= 96 && vk <= 105) return "Num" + (vk - 96);
            return ((Keys)vk).ToString();
        }
    }

    /* Request mailbox for the CEP launcher. */
    internal static class Bridge
    {
        internal static string WriteRequest(string dataDir, string json)
        {
            string bridgeDir = Path.Combine(dataDir, "bridge");
            try { Directory.CreateDirectory(bridgeDir); } catch { /* ignore */ }

            string id = DateTime.UtcNow.Ticks.ToString(CultureInfo.InvariantCulture);
            string path = Path.Combine(bridgeDir, "req-" + id + ".json");
            string temp = path + ".tmp";
            try
            {
                File.WriteAllText(temp, json, new UTF8Encoding(false));
                if (File.Exists(path)) File.Delete(path);
                File.Move(temp, path);
                return path;
            }
            catch
            {
                try { File.WriteAllText(path, json, new UTF8Encoding(false)); return path; }
                catch { return null; }
            }
        }

        internal static string EscapeJson(string value)
        {
            var sb = new StringBuilder();
            foreach (char ch in value)
            {
                switch (ch)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (ch < 32) sb.Append(' ');
                        else sb.Append(ch);
                        break;
                }
            }
            return sb.ToString();
        }
    }

    /* Frameless search window: compact bar, expanding list. */
    internal sealed class ShellForm : Form
    {
        private const int WM_NCLBUTTONDOWN = 0xA1;
        private const int HTCAPTION = 2;

        /* The hotkey uses a low-level hook instead of RegisterHotKey: the combo
           is intercepted only while Premiere is active (or the search window
           itself — pressing the combo again closes it); in other apps
           Ctrl+Space passes through natively (autocomplete etc.). */
        private const int WH_KEYBOARD_LL = 13;
        private const int HC_ACTION = 0;
        private const int WM_KEYDOWN = 0x0100;
        private const int WM_KEYUP = 0x0101;
        private const int WM_SYSKEYDOWN = 0x0104;
        private const int WM_SYSKEYUP = 0x0105;
        private const uint LLKHF_INJECTED = 0x10;
        private const int VK_SHIFT = 0x10;
        private const int VK_CONTROL = 0x11;
        private const int VK_MENU = 0x12;
        private const int VK_LWIN = 0x5B;
        private const int VK_RWIN = 0x5C;
        /* HotkeySpec modifiers: MOD_ALT/MOD_CONTROL/MOD_SHIFT/MOD_WIN. */
        private const uint MOD_ALT = 0x1;
        private const uint MOD_CONTROL = 0x2;
        private const uint MOD_SHIFT = 0x4;
        private const uint MOD_WIN = 0x8;

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll")]
        private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr GetModuleHandleW(string module);

        private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct KBDLLHOOKSTRUCT
        {
            public uint vkCode;
            public uint scanCode;
            public uint flags;
            public uint time;
            public UIntPtr dwExtraInfo;
        }

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

        [DllImport("user32.dll")]
        private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int command);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern IntPtr SetFocus(IntPtr hWnd);

        /* Rounded window: the region clips the form and the WebView at the corner radius. */
        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateRoundRectRgn(
            int left, int top, int right, int bottom, int ellipseWidth, int ellipseHeight);

        [DllImport("user32.dll")]
        private static extern bool SetWindowRgn(IntPtr hWnd, IntPtr region, bool redraw);

        /* Extended-window diagnostics (--probe). */
        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateRectRgn(int left, int top, int right, int bottom);

        [DllImport("user32.dll")]
        private static extern int GetWindowRgn(IntPtr hWnd, IntPtr region);

        [DllImport("gdi32.dll", EntryPoint = "GetRegionData")]
        private static extern int GetRegionData(IntPtr region, int size, IntPtr buffer);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr hObject); /* probe regions are ours to free */

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);

        /* Refresh the DWM frame/mask after a resize. */
        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int w, int h, uint flags);

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT { public int Left, Top, Right, Bottom; }

        /* Smooth rounding via DWM (Windows 11): corners are drawn by the system
           with anti-aliasing. On Windows 10 the attribute is unknown — the
           GDI region stays. */
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hWnd, int attribute, ref int value, int size);

        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWCP_ROUNDSMALL = 3; /* small rounding, ~4px */
        internal bool DwmRounding;

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        /* Starting height = bar 45 + the #app outline 1px×2 (body.shell).
           The first size message from the page arrives with the same value. */
        private const int BarHeight = 47;
        private const int MinHeight = 40;
        private const int MaxHeight = 760;
        private const int MinWidth = 200;
        private const int BaseWidth = 300;
        private const int BaseHeight = 47;

        private readonly string dataDir;
        private readonly string extPath;
        private readonly bool selfTest;
        private WebView2 webView;
        private bool initializing;
        private string positionMode = "cursor";
        private Point customLocation = new Point(int.MinValue, int.MinValue);
        private readonly System.Windows.Forms.Timer responseTimer;
        private readonly System.Windows.Forms.Timer watchdog;
        private readonly System.Windows.Forms.Timer pidTimer; /* off-hook Premiere pid refresh */
        private readonly Dictionary<string, string> pending = new Dictionary<string, string>();
        private readonly Dictionary<string, DateTime> pendingSince = new Dictionary<string, DateTime>();

        internal HotkeySpec ActiveHotkey;
        internal HotkeySpec ActiveHotkey2; /* command hotkey — opens the window in command mode */

        /* Low-level keyboard hook and its state. */
        private IntPtr keyboardHook;
        private LowLevelKeyboardProc keyboardProc; /* keep the reference: the GC must not collect the hook delegate */
        private bool hotkeyHeld; /* combo is held down — swallow autorepeat */
        private bool hotkey2Held; /* same for the command hotkey */
        private HashSet<uint> premierePids;
        internal bool WebViewReady;
        internal bool PageLoaded;

        /* A hotkey press before the window is ready: show as soon as WebView is up. */
        private bool pendingShow;
        private bool pendingShowCmd; /* that pending press was the command hotkey */
        private System.Windows.Forms.Timer pendingShowTimer;
        /* The first WebView2 show jolts activation — a short guard against self-closing. */
        private DateTime suppressDeactivateUntil = DateTime.MinValue;
        /* The window that was foreground before our show — HideWindow gives the
           focus back to it, so the next hotkey press passes the gate at once. */
        private IntPtr prevForeground = IntPtr.Zero;

        internal ShellForm(string dataDir, string extPath, bool selfTest)
        {
            this.dataDir = dataDir;
            this.extPath = extPath;
            this.selfTest = selfTest;

            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            KeyPreview = true;
            DoubleBuffered = true;
            BackColor = Color.FromArgb(25, 25, 25); /* = #191919, visible before the first page paint */
            Text = "Effects Finder";

            Size = new Size(BaseWidth, BaseHeight);
            MinimumSize = new Size(MinWidth, MinHeight);
            LoadShellState();
            ApplyPositionMode();

            webView = new WebView2();
            webView.Dock = DockStyle.Fill;
            webView.DefaultBackgroundColor = Color.FromArgb(25, 25, 25);
            Controls.Add(webView);

            responseTimer = new System.Windows.Forms.Timer { Interval = 25 };
            responseTimer.Tick += delegate { PumpResponses(); };
            responseTimer.Start();

            watchdog = new System.Windows.Forms.Timer { Interval = 15000 };
            watchdog.Tick += delegate { CheckAlive(); };
            watchdog.Start();

            /* The Premiere pid set is refreshed off the hook, on the UI thread
               (a WinForms timer tick is an ordinary message — it never runs
               inside the keyboard hook callback), so the hook itself stays
               fast no matter how long a process enumeration takes. */
            pidTimer = new System.Windows.Forms.Timer { Interval = 2000 };
            pidTimer.Tick += delegate { RefreshPremierePids(); };
            RefreshPremierePids(); /* ready before the first combo press */
            pidTimer.Start();

        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ClassStyle |= 0x00020000; /* CS_DROPSHADOW — a soft shadow without a frame */
                return cp;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            CleanStaleResponses();
            InstallKeyboardHook();
            InitWebView();
            try
            {
                int preference = DWMWCP_ROUNDSMALL;
                DwmRounding = DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref preference, 4) == 0;
            }
            catch { DwmRounding = false; }
            ApplyRoundedRegion();
        }

        /* The window is a single rounded field: a 5px-radius region (in page
           scale). Applied at creation and on every size change — the window
           list adjusts the height via "size". */
        private void ApplyRoundedRegion()
        {
            try
            {
                if (!IsHandleCreated) return;
                if (DwmRounding)
                {
                    /* The system rounding mask is bound to the moment the attribute
                       is applied and does not refresh on resize: remove the region,
                       re-apply the attribute and force a frame change. */
                    SetWindowRgn(Handle, IntPtr.Zero, true);
                    int preference = DWMWCP_ROUNDSMALL;
                    if (DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref preference, 4) == 0)
                    {
                        SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0,
                            0x0001 /*NOSIZE*/ | 0x0002 /*NOMOVE*/ | 0x0004 /*NOZORDER*/ | 0x0020 /*FRAMECHANGED*/ |
                            0x0010 /*NOACTIVATE*/);
                        return;
                    }
                    DwmRounding = false; /* fall back to our own region */
                }
                int radius = 5;
                try
                {
                    double zoom = webView != null ? webView.ZoomFactor : 1.0;
                    if (zoom > 0.5) radius = Math.Max(3, (int)Math.Round(radius * zoom));
                }
                catch { /* WebView2 not ready yet — use the base radius */ }
                /* The region becomes owned by the system — no DeleteObject. */
                IntPtr region = CreateRoundRectRgn(0, 0, Width + 1, Height + 1, radius * 2, radius * 2);
                if (region != IntPtr.Zero) SetWindowRgn(Handle, region, true);
            }
            catch { /* the region must never crash the window */ }
        }

        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            ApplyRoundedRegion();
        }

        /* Responses left over from previous sessions (nobody waits for them) are deleted. */
        private void CleanStaleResponses()
        {
            try
            {
                string bridge = Path.Combine(dataDir, "bridge");
                if (!Directory.Exists(bridge)) return;
                foreach (string file in Directory.GetFiles(bridge, "res-*.json"))
                {
                    try
                    {
                        if ((DateTime.UtcNow - File.GetLastWriteTimeUtc(file)).TotalMinutes > 10) File.Delete(file);
                    }
                    catch { /* ignore */ }
                }
            }
            catch { /* ignore */ }
        }

        /* --- WebView2 --- */

        private async void InitWebView()
        {
            if (initializing) return;
            initializing = true;
            try
            {
                /* The WebView2 profile is OUTSIDE the extension folder: Premiere
                   checks the ZXP signature on every start, and any new file in
                   the bundle breaks it. */
                string profileDir = Path.Combine(dataDir, "WebView2");
                try { Directory.CreateDirectory(profileDir); } catch { /* ignore */ }
                var environment = await CoreWebView2Environment.CreateAsync(null, profileDir);
                await webView.EnsureCoreWebView2Async(environment);
                WebViewReady = true;

                var settings = webView.CoreWebView2.Settings;
                settings.AreDefaultContextMenusEnabled = false;
                settings.IsStatusBarEnabled = false;
                settings.AreDevToolsEnabled = true;
                settings.IsZoomControlEnabled = false;
                settings.IsBuiltInErrorPageEnabled = false;

                webView.CoreWebView2.WebMessageReceived += OnWebMessage;
                webView.CoreWebView2.ProcessFailed += OnProcessFailed;
webView.CoreWebView2.NavigationCompleted += delegate
                {
                    PageLoaded = true;
                    /* Tell the page the current combos — the settings panel shows them. */
                    PostToPage("{\"type\":\"hello\",\"version\":\"" + Program.AppVersion + "\",\"hotkey\":\"" +
                        Bridge.EscapeJson(ActiveHotkey == null ? "" : ActiveHotkey.Label) +
                        "\",\"hotkey2\":\"" +
                        Bridge.EscapeJson(ActiveHotkey2 == null ? "" : ActiveHotkey2.Label) + "\"}");
                    /* Was Ctrl+Space pressed while the window was still starting — show now. */
                    TryPendingShow();
                };

                string page = Path.Combine(extPath, "index.html");
                /* ?v= — so WebView2 does not serve a cached page after an update. */
                string url = new Uri(page).AbsoluteUri + "?shell=1&v=" + Program.AppVersion;
                Program.Log(dataDir, "window: " + url);
                webView.CoreWebView2.Navigate(url);
            }
            catch (Exception ex)
            {
                /* No message box (user rule: no popups anywhere) — shell.log only;
                   the hotkey keeps working, the window just stays empty. */
                WebViewReady = false;
                Program.Log(dataDir, "WebView2 failed to initialize: " + ex.Message);
            }
            finally
            {
                initializing = false;
            }
        }

        /* WebView2 process crash (a common cause of the "gray square") — recreate. */
        private void OnProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs args)
        {
            Program.Log(dataDir, "WebView2 crash: " + args.ProcessFailedKind);
            try
            {
                if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
                {
                    RecreateWebView();
                    return;
                }
                webView.CoreWebView2.Reload();
            }
            catch
            {
                RecreateWebView();
            }
        }

        /* Recreating the control: an empty gray surface is only cured this way. */
        private void RecreateWebView()
        {
            try
            {
                /* The zoom must be read before disposal — a disposed control may
                   throw, and an abort here would leave the window with no WebView. */
                double zoom = 1.0;
                try { zoom = webView.ZoomFactor; } catch { /* keep the default */ }
                try { Controls.Remove(webView); } catch { /* ignore */ }
                try { webView.Dispose(); } catch { /* ignore */ }
                WebViewReady = false;
                PageLoaded = false;

                var fresh = new WebView2();
                fresh.Dock = DockStyle.Fill;
                fresh.DefaultBackgroundColor = Color.FromArgb(25, 25, 25);
                fresh.ZoomFactor = zoom;
                webView = fresh;
                Controls.Add(webView);

                InitWebView();
                ApplyRoundedRegion();
                Program.Log(dataDir, "WebView2 recreated");
            }
            catch (Exception ex)
            {
                Program.Log(dataDir, "WebView2 recreation failed: " + ex.Message);
            }
        }

        private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string raw;
            try { raw = e.WebMessageAsJson; }
            catch (Exception ex) { Program.Log(dataDir, "message: " + ex.Message); return; }

            string type = JsonField(raw, "type");
            if (type == "eval")
            {
                string id = JsonField(raw, "id");
                string script = JsonField(raw, "script");
                if (string.IsNullOrEmpty(id)) return;

                string payload = "{\"id\":\"" + Bridge.EscapeJson(id) + "\",\"script\":\"" +
                                 Bridge.EscapeJson(script ?? string.Empty) + "\"}";
                string path = Bridge.WriteRequest(dataDir, payload);
                if (path == null)
                {
                    SendResult(id, "EvalScript error.");
                    return;
                }
                pending[id] = "1";
                pendingSince[id] = DateTime.UtcNow;
            }
            else if (type == "hide")
            {
                HideWindow();
                Program.Log(dataDir, "hidden (js)");
            }
            else if (type == "drag")
            {
                ReleaseCapture();
                SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
            }
            else if (type == "size")
            {
                int width, height;
                bool okW = int.TryParse(JsonField(raw, "w"), out width);
                bool okH = int.TryParse(JsonField(raw, "h"), out height);
                if (okW || okH) SetWindowSize(okW ? width : 0, okH ? height : 0);
            }
            else if (type == "zoom")
            {
                double factor;
                if (double.TryParse(JsonField(raw, "factor"), NumberStyles.Float, CultureInfo.InvariantCulture, out factor))
                {
                    if (factor < 0.5) factor = 0.5;
                    if (factor > 2.5) factor = 2.5;
                    try { webView.ZoomFactor = factor; } catch { /* ignore */ }
                    ApplyRoundedRegion(); /* corner radius in page scale */
                }
            }
            else if (type == "hotkey")
            {
                string modsText = JsonField(raw, "mods");
                string vkText = JsonField(raw, "vk");
                string label = JsonField(raw, "label");
                bool slot2 = JsonField(raw, "slot") == "2";
                uint mods = 0, vk = 0;
                bool okMods = uint.TryParse(modsText, out mods);
                bool okVk = uint.TryParse(vkText, out vk);
                bool ok = okMods && okVk;
                if (ok) ok = slot2 ? ApplyHotkey2(new HotkeySpec(mods, vk, label))
                                   : ApplyHotkey(new HotkeySpec(mods, vk, label));
                /* The error code is turned into a message by the page UI. */
                string code = ok ? "" : (okMods && okVk ? "busy" : "badcombo");
                HotkeySpec applied = slot2 ? ActiveHotkey2 : ActiveHotkey;
                PostToPage("{\"type\":\"hotkeyResult\",\"ok\":" + (ok ? "true" : "false") +
                           ",\"slot\":\"" + (slot2 ? "2" : "1") + "\"" +
                           ",\"code\":\"" + code + "\"" +
                           ",\"label\":\"" + Bridge.EscapeJson(applied == null ? "" : applied.Label) + "\"}");
            }
            else if (type == "position")
            {
                /* Where to show the window: at the cursor, centered, or at its own place. */
                string mode = JsonField(raw, "mode");
                if (mode == "center" || mode == "cursor" || mode == "custom")
                {
                    positionMode = mode;
                    if (mode == "custom" && Visible)
                    {
                        /* Remember where the window stands now. The page sends
                           'custom' on every start (including WebView recreation)
                           while the window is hidden at (0,0): record the
                           coordinates only for a visible window, otherwise
                           shell.json ended up with the top-left screen corner. */
                        customLocation = Location;
                        SaveShellState();
                    }
                    Program.Log(dataDir, "window position: " + positionMode);
                }
            }
            else if (type == "log")
            {
                Program.Log(dataDir, "js: " + (JsonField(raw, "text") ?? string.Empty));
            }
        }

        /* Launcher responses: res-<id>.json → into the page. */
        private void PumpResponses()
        {
            string bridgeDir = Path.Combine(dataDir, "bridge");
            if (!Directory.Exists(bridgeDir) || pending.Count == 0) return;

            var done = new List<string>();
            foreach (string id in new List<string>(pending.Keys))
            {
                string resPath = Path.Combine(bridgeDir, "res-" + id + ".json");
                if (File.Exists(resPath))
                {
                    string text = null;
                    try { text = File.ReadAllText(resPath, Encoding.UTF8); } catch { /* ignore */ }
                    try { File.Delete(resPath); } catch { /* ignore */ }
                    SendResult(id, JsonField(text, "result") ?? string.Empty);
                    done.Add(id);
                    continue;
                }

                DateTime since;
                if (pendingSince.TryGetValue(id, out since) &&
                    /* Effect enumeration in Premiere can be very slow. */
                    (DateTime.UtcNow - since).TotalSeconds > 180)
                {
                    SendResult(id, "EvalScript error.");
                    done.Add(id);
                }
            }

            foreach (string id in done)
            {
                pending.Remove(id);
                pendingSince.Remove(id);
            }
        }

        private void SendResult(string id, string result)
        {
            PostToPage("{\"type\":\"evalResult\",\"id\":\"" + Bridge.EscapeJson(id) +
                       "\",\"result\":\"" + Bridge.EscapeJson(result ?? string.Empty) + "\"}");
        }

        private void PostToPage(string json)
        {
            try { webView.CoreWebView2.PostWebMessageAsJson(json); }
            catch { /* the window might not be up yet */ }
        }

        /* --- extended-window diagnostics: simulated input + state dump --- */

        internal void ProbeSearch(string dataDir)
        {
            try
            {
                if (!WebViewReady || !PageLoaded) { Program.Log(dataDir, "probe: WebView not ready"); return; }
                /* Type a query without the keyboard: the page will ask to grow the window itself. */
                webView.CoreWebView2.ExecuteScriptAsync(
                    "try{var s=document.getElementById('search');" +
                    "s.value='ga';" +
                    "s.dispatchEvent(new Event('input',{bubbles:true}));}catch(e){}");
                var waiter = new System.Windows.Forms.Timer { Interval = 500 };
                int ticks = 0;
                waiter.Tick += delegate
                {
                    ticks++;
                    if (ticks < 7) { Application.DoEvents(); return; }
                    waiter.Stop();
                    waiter.Dispose();
                    DumpProbeState(dataDir);
                };
                waiter.Start();
            }
            catch (Exception ex) { Program.Log(dataDir, "probe error: " + ex.Message); }
        }

        internal void DumpProbeState(string dataDir)
        {
            try
            {
                var lines = new List<string>();
                RECT rect = new RECT();
                GetWindowRect(Handle, out rect);
                lines.Add("rect=" + rect.Left + "," + rect.Top + " " + rect.Right + "," + rect.Bottom +
                    " (w=" + (rect.Right - rect.Left) + " h=" + (rect.Bottom - rect.Top) + ")");
                lines.Add("clientSize=" + Size.Width + "x" + Size.Height);

                IntPtr probe = CreateRectRgn(10, 10, 110, 110);
                try
                {
                    int kind = GetWindowRgn(Handle, probe);
                    lines.Add("regionKind=" + kind);
                    int regionSize = GetRegionData(probe, 0, IntPtr.Zero);
                    if (regionSize > 0)
                    {
                        byte[] buffer = new byte[regionSize];
                        IntPtr mem = Marshal.AllocHGlobal(regionSize);
                        try
                        {
                            if (GetRegionData(probe, regionSize, mem) > 0)
                            {
                                Marshal.Copy(mem, buffer, 0, regionSize);
                                int l = BitConverter.ToInt32(buffer, 16);
                                int t = BitConverter.ToInt32(buffer, 20);
                                int r = BitConverter.ToInt32(buffer, 24);
                                int b = BitConverter.ToInt32(buffer, 28);
                                lines.Add("regionBounds=" + l + "," + t + " " + r + "," + b);
                            }
                        }
                        finally { Marshal.FreeHGlobal(mem); }
                    }
                }
                finally { DeleteObject(probe); } /* the probe region stays ours (unlike the SetWindowRgn case) — free it */

                try
                {
                    string png = Path.Combine(dataDir, "shell-probe.png");
                    using (var bitmap = new Bitmap(Width, Height))
                    {
                        using (var graphics = Graphics.FromImage(bitmap))
                        {
                            graphics.CopyFromScreen(Left, Top, 0, 0, new Size(Width, Height));
                        }
                        bitmap.Save(png, ImageFormat.Png);
                        using (var sample = new Bitmap(png))
                        {
                            int barY = Math.Min(10, Height / 2);
                            int listY = Height - 12;
                            lines.Add("pixelBar=" + sample.GetPixel(Width / 2, Math.Max(5, barY)) + " (" + barY + ")");
                            lines.Add("pixelList=" + sample.GetPixel(Width / 2, listY) + " (" + listY + ")");
                        }
                    }
                    lines.Add("screenshot=" + png);
                }
                catch (Exception ex) { lines.Add("screenshotError=" + ex.Message); }

                File.WriteAllText(Path.Combine(dataDir, "probe.txt"),
                    string.Join(Environment.NewLine, lines.ToArray()) + Environment.NewLine,
                    new UTF8Encoding(true));
                HideWindow();
            }
            catch (Exception ex) { Program.Log(dataDir, "probe dump error: " + ex); }
        }

        /* --- window --- */

        /* The window size changes on the page's request: bar ↔ list ↔ settings. */
        internal void SetWindowSize(int width, int height)
        {
            if (height <= 0) height = Height;
            if (width <= 0) width = Width;
            if (height < MinHeight) height = MinHeight;
            if (height > MaxHeight) height = MaxHeight;
            if (width < MinWidth) width = MinWidth;
            if (Width == width && Height == height) return;

            int top = Top;
            Width = width;
            Height = height;

            /* Keep the window inside the monitor's working area. */
            try
            {
                Rectangle area = Screen.FromPoint(new Point(Left + Width / 2, top)).WorkingArea;
                if (top + Height > area.Bottom) top = area.Bottom - Height - 8;
                if (top < area.Top + 8) top = area.Top + 8;
                Top = top;
            }
            catch { /* ignore */ }
        }

        /* Single hide point: tell the page it is time to reset its state. */
        internal void HideWindow()
        {
            if (!Visible) return;
            Program.Log(dataDir, "window hidden");
            Hide();
            PostToPage("{\"type\":\"hidden\"}");
            /* Give the focus back to Premiere: after a bare Hide() the
               foreground is in transition and HotkeyTargetMatches() silently
               drops a hotkey pressed immediately after (0.8.6). */
            if (prevForeground != IntPtr.Zero && prevForeground != Handle && IsWindow(prevForeground))
            {
                uint pid;
                GetWindowThreadProcessId(prevForeground, out pid);
                if (IsPremierePid(pid)) SetForegroundWindow(prevForeground);
            }
        }

        /* The custom window place is stored in shell.json. */
        private void SaveShellState()
        {
            try
            {
                string path = Path.Combine(dataDir, "shell.json");
                string json = "{\"x\":" + customLocation.X + ",\"y\":" + customLocation.Y + "}";
                File.WriteAllText(path, json, new UTF8Encoding(false));
            }
            catch { /* ignore */ }
        }

        private void LoadShellState()
        {
            try
            {
                string path = Path.Combine(dataDir, "shell.json");
                if (!File.Exists(path)) return;
                string text = File.ReadAllText(path, Encoding.UTF8);
                int x, y;
                if (int.TryParse(JsonField(text, "x"), out x) && int.TryParse(JsonField(text, "y"), out y))
                {
                    /* (0,0) is treated as empty: a previous version wrote "its
                       place" there while the window was hidden. */
                    if (x == 0 && y == 0) return;
                    customLocation = new Point(x, y);
                }
            }
            catch { /* ignore */ }
        }

        /* The fresh position setting lives in prefs.json — the panel writes it.
           Previously the mode arrived only as a message from the page: on process
           start and after a setting change the first show used the old value
           (the page re-reads prefs.json only after the window is shown). Read it
           ourselves. */
        private string ReadPositionMode()
        {
            try
            {
                string path = Path.Combine(dataDir, "prefs.json");
                if (!File.Exists(path)) return null;
                string mode = JsonField(File.ReadAllText(path, Encoding.UTF8), "position");
                if (mode == "cursor" || mode == "center" || mode == "custom") return mode;
            }
            catch { /* ignore */ }
            return null;
        }

        private void ApplyPositionMode()
        {
            string mode = ReadPositionMode();
            if (mode == null || mode == positionMode) return;
            positionMode = mode;
            Program.Log(dataDir, "window position (prefs): " + mode);
        }

        internal void ShowAtCursor()
        {
            ShowAtCursor(false);
        }

        internal void ShowAtCursor(bool cmdMode)
        {
            /* Every show uses the current setting, even the first one after startup. */
            ApplyPositionMode();

            try
            {
                Rectangle area = Screen.FromPoint(Cursor.Position).WorkingArea;
                if (positionMode == "custom" && customLocation.X != int.MinValue)
                {
                    /* The place the user dragged the window to. */
                    Rectangle customArea = Screen.FromPoint(customLocation).WorkingArea;
                    int cx = Math.Max(customArea.Left, Math.Min(customLocation.X, customArea.Right - Width));
                    int cy = Math.Max(customArea.Top, Math.Min(customLocation.Y, customArea.Bottom - Height));
                    Location = new Point(cx, cy);
                }
                else if (positionMode == "center")
                {
                    /* Screen center (of the monitor the cursor is on). */
                    Location = new Point(
                        area.Left + (area.Width - Width) / 2,
                        area.Top + (area.Height - Height) / 2);
                }
                else
                {
                    int x = Cursor.Position.X - Width / 2;
                    int y = Cursor.Position.Y - Height / 2;
                    x = Math.Max(area.Left + 8, Math.Min(x, area.Right - Width - 8));
                    y = Math.Max(area.Top + 8, Math.Min(y, area.Bottom - Height - 8));
                    Location = new Point(x, y);
                }
            }
            catch { /* ignore */ }

            if (!WebViewReady) InitWebView();

            IntPtr before = GetForegroundWindow();
            if (before != IntPtr.Zero && before != Handle) prevForeground = before;

            /* The first WebView2 show jolts the window activation for a moment —
               without this pause a freshly shown window would close itself
               (OnDeactivate), looking like "the hotkey only works every other
               time". */
            suppressDeactivateUntil = DateTime.UtcNow.AddMilliseconds(700);

            /* The mode must reach the page BEFORE the window becomes visible —
               posting "shown" after Show() let the page paint one frame of the
               search mode before switching to the command mode (2026-11-13). */
            PostToPage(cmdMode
                ? "{\"type\":\"shown\",\"cmd\":true}"
                : "{\"type\":\"shown\"}");

            Show();
            TopMost = true;
            ForceForeground();
            try { webView.Focus(); } catch { /* ignore */ }
            try
            {
                if (WebViewReady) webView.CoreWebView2.ExecuteScriptAsync("try{document.getElementById('search').focus()}catch(e){}");
            }
            catch { /* ignore */ }
            /* Sometimes WebView2 does not repaint after the show — nudge a frame. */
            try
            {
                if (webView != null && WebViewReady && PageLoaded)
                {
                    webView.Invalidate();
                    BeginInvoke(new Action(delegate
                    {
                        try { int w = Width; Width = w + 1; Width = w; } catch { /* ignore */ }
                        try { webView.Invalidate(); } catch { /* ignore */ }
                    }));
                }
            }
            catch { /* ignore */ }
            Program.Log(dataDir, "shown (cmd=" + (cmdMode ? "1" : "0") +
                ", ready=" + WebViewReady + ", loaded=" + PageLoaded + ")");
        }

        /* Windows does not hand focus to another process just like that: attach
           to the foreground thread — otherwise typing goes past the window. */
        private void ForceForeground()
        {
            IntPtr handle = Handle;
            if (IsIconic(handle)) ShowWindow(handle, 9 /*SW_RESTORE*/);
            else ShowWindow(handle, 5 /*SW_SHOW*/);

            if (SetForegroundWindow(handle))
            {
                SetFocus(handle);
                return;
            }

            IntPtr foreground = GetForegroundWindow();
            uint foregroundPid;
            uint foregroundThread = GetWindowThreadProcessId(foreground, out foregroundPid);
            uint ownThread = GetCurrentThreadId();
            if (foregroundThread != 0 && foregroundThread != ownThread)
            {
                if (AttachThreadInput(ownThread, foregroundThread, true))
                {
                    SetForegroundWindow(handle);
                    SetFocus(handle);
                    AttachThreadInput(ownThread, foregroundThread, false);
                }
            }
        }

        internal void Toggle()
        {
            Toggle(false);
        }

        internal void Toggle(bool cmdMode)
        {
            if (!WebViewReady)
            {
                /* Premiere has just started and WebView2 is still coming up:
                   remember the press instead of losing it silently — the window
                   will show as soon as the page is ready. */
                pendingShow = true;
                pendingShowCmd = cmdMode;
                StartPendingShowGuard();
                Program.Log(dataDir, "toggle: window not ready yet — will show after initialization");
                return;
            }
            pendingShow = false;
            /* Every press re-invokes the window anew (2026-11-13: the SAME hotkey
               no longer hides it — a second press used to close it). A show
               over a visible window makes the page reset its session and
               refocus the search, so the window comes back fresh. It still
               closes on Escape or an outside click. The OTHER hotkey
               re-invokes in the other mode (0.8.6: switches the
               search/command mode instead of hiding). */
            ShowAtCursor(cmdMode);
        }

        /* Safety net: if the page never loaded, the pending press must not
           "fire" minutes later. It is forgotten after 15 s. */
        private void StartPendingShowGuard()
        {
            if (pendingShowTimer != null) return;
            pendingShowTimer = new System.Windows.Forms.Timer { Interval = 15000 };
            pendingShowTimer.Tick += delegate
            {
                pendingShowTimer.Stop();
                pendingShowTimer.Dispose();
                pendingShowTimer = null;
                if (pendingShow)
                {
                    pendingShow = false;
                    Program.Log(dataDir, "pending show cancelled: the page never loaded");
                }
            };
            pendingShowTimer.Start();
        }

        /* Called from NavigationCompleted: WebView is up and the page is loaded. */
        private void TryPendingShow()
        {
            if (!pendingShow || !WebViewReady || !PageLoaded) return;
            pendingShow = false;
            if (pendingShowTimer != null)
            {
                pendingShowTimer.Stop();
                pendingShowTimer.Dispose();
                pendingShowTimer = null;
            }
            Program.Log(dataDir, "pending show after initialization");
            ShowAtCursor(pendingShowCmd);
            pendingShowCmd = false;
        }

        /* A click outside the window (focus loss) — close, like an ordinary popup search. */
        protected override void OnDeactivate(EventArgs e)
        {
            base.OnDeactivate(e);
            if (selfTest || !Visible) return;
            /* A held mouse button means a human took the focus away, not WebView2
               jolting activation while warming up. Such a click always closes the
               window, even within the first 700 ms after the show (0.7.9):
               previously it was swallowed by the self-closing guard and the
               window stayed hanging. */
            if (IsMouseButtonPhysicallyDown())
            {
                Program.Log(dataDir, "deactivation: mouse click outside the window — closing");
                HideWindow();
                return;
            }
            if (DateTime.UtcNow < suppressDeactivateUntil)
            {
                Program.Log(dataDir, "deactivation right after show — ignoring (WebView2 warm-up, mouse not pressed)");
                return;
            }
            HideWindow();
        }

        /* Is any mouse button (LMB/RMB/MMB/side) physically held down right now. */
        private static bool IsMouseButtonPhysicallyDown()
        {
            const int VK_LBUTTON = 0x01;
            const int VK_RBUTTON = 0x02;
            const int VK_MBUTTON = 0x04;
            const int VK_XBUTTON1 = 0x05;
            const int VK_XBUTTON2 = 0x06;
            return (GetAsyncKeyState(VK_LBUTTON) & 0x8000) != 0
                || (GetAsyncKeyState(VK_RBUTTON) & 0x8000) != 0
                || (GetAsyncKeyState(VK_MBUTTON) & 0x8000) != 0
                || (GetAsyncKeyState(VK_XBUTTON1) & 0x8000) != 0
                || (GetAsyncKeyState(VK_XBUTTON2) & 0x8000) != 0;
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Escape)
            {
                HideWindow();
                e.Handled = true;
                return;
            }
            base.OnKeyDown(e);
        }

        /* --- hotkey (low-level hook) --- */

        private void InstallKeyboardHook()
        {
            ActiveHotkey = HotkeySpec.Parse(ReadHotkeyFile("hotkey.txt")) ?? HotkeySpec.Parse(Program.DefaultHotkeyText);
            if (ActiveHotkey == null)
            {
                Program.Log(dataDir, "hotkey: failed to parse the combo");
            }
            else
            {
                WriteHotkeyFiles(ActiveHotkey, "hotkey");
            }
            ActiveHotkey2 = HotkeySpec.Parse(ReadHotkeyFile("hotkey2.txt")) ?? HotkeySpec.Parse(Program.DefaultHotkey2Text);
            if (ActiveHotkey2 != null)
            {
                WriteHotkeyFiles(ActiveHotkey2, "hotkey2");
            }

            if (ActiveHotkey == null && ActiveHotkey2 == null) return;

            keyboardProc = KeyboardHookProc;
            keyboardHook = SetWindowsHookEx(WH_KEYBOARD_LL, keyboardProc, GetModuleHandleW(null), 0);
            if (keyboardHook == IntPtr.Zero)
            {
                Program.Log(dataDir, "keyboard hook not installed (error " + Marshal.GetLastWin32Error() + ")");
            }
            else
            {
                Program.Log(dataDir, "keyboard hook installed: " +
                    (ActiveHotkey == null ? "?" : ActiveHotkey.Label) + " / " +
                    (ActiveHotkey2 == null ? "?" : ActiveHotkey2.Label));
            }
        }

        private IntPtr KeyboardHookProc(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode == HC_ACTION && (ActiveHotkey != null || ActiveHotkey2 != null))
            {
                int msg = wParam.ToInt32();
                bool down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
                bool up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
                if (down || up)
                {
                    KBDLLHOOKSTRUCT info = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
                    /* Injected keystrokes are accepted too: remote desktop (AnyDesk, RDP) sends
                       every press through SendInput, so an LLKHF_INJECTED filter made the hotkey
                       unusable in remote sessions. A loop is impossible — this process never
                       injects keys itself, and HotkeyTargetMatches() still limits the action
                       to Premiere being in the foreground. */
                    bool vkMain = ActiveHotkey != null && info.vkCode == ActiveHotkey.Vk;
                    bool vkCmd = ActiveHotkey2 != null && info.vkCode == ActiveHotkey2.Vk;
                    int matched = 0; /* 1 — the main combo, 2 — the command combo */
                    if (vkMain && ModifiersMatch(ActiveHotkey.Mods)) matched = 1;
                    else if (vkCmd && ModifiersMatch(ActiveHotkey2.Mods)) matched = 2;

                    if (down && matched == 0)
                    {
                        /* The key of a combo is down without its exact modifiers —
                           release the held flag so the next real combo is not lost. */
                        if (vkMain) hotkeyHeld = false;
                        if (vkCmd) hotkey2Held = false;
                    }

                    if (up)
                    {
                        /* Release the held flag on ANY up of the combo key,
                           regardless of the modifiers at release time: letting
                           go of Ctrl a moment before Space left the flag stuck
                           and the next real combo was swallowed as autorepeat
                           (0.8.6). */
                        if (vkMain && hotkeyHeld)
                        {
                            hotkeyHeld = false;
                            return (IntPtr)1; /* the press was swallowed — swallow the release too */
                        }
                        if (vkCmd && hotkey2Held)
                        {
                            hotkey2Held = false;
                            return (IntPtr)1;
                        }
                    }

                    if (matched != 0)
                    {
                        bool held = matched == 1 ? hotkeyHeld : hotkey2Held;
                        if (down)
                        {
                            if (held)
                            {
                                /* Autorepeat of the held combo — swallowed silently (MOD_NOREPEAT analogue). */
                                return (IntPtr)1;
                            }
                            if (HotkeyTargetMatches())
                            {
                                if (matched == 1) hotkeyHeld = true; else hotkey2Held = true;
                                BeginInvoke(new Action(delegate { Toggle(matched == 2); }));
                                return (IntPtr)1;
                            }
                        }
                        /* key up is handled above, before the modifier check */
                    }
                }
            }
            return CallNextHookEx(keyboardHook, nCode, wParam, lParam);
        }

        /* The hotkey fires only when the active window is Premiere or the search
           window itself (pressing the combo again re-invokes it fresh). */
        private bool HotkeyTargetMatches()
        {
            IntPtr foreground = GetForegroundWindow();
            if (foreground == IntPtr.Zero) return false;
            if (foreground == Handle) return true;
            uint pid;
            GetWindowThreadProcessId(foreground, out pid);
            return IsPremierePid(pid);
        }

        /* Premiere pids, refreshed OFF the hook (pidTimer every 2 s; CheckAlive
           too): a process enumeration takes tens of ms, and running it inside
           the LL keyboard callback risks exceeding LowLevelHooksTimeout —
           Windows silently removes the hook then, and the hotkey dies until
           the shell restarts. The hook only reads the ready set (staleness
           is at most one timer period). */
        private void RefreshPremierePids()
        {
            var found = new HashSet<uint>();
            try
            {
                foreach (Process process in Process.GetProcessesByName("Adobe Premiere Pro"))
                {
                    found.Add((uint)process.Id);
                    process.Dispose();
                }
            }
            catch { /* ignore */ }
            premierePids = found;
        }

        private bool IsPremierePid(uint pid)
        {
            return premierePids != null && premierePids.Contains(pid);
        }

        /* Exact modifier match, like RegisterHotKey: extra held modifiers mean
           a different combo. */
        private bool ModifiersMatch(uint mods)
        {
            bool ctrl = (GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0;
            bool alt = (GetAsyncKeyState(VK_MENU) & 0x8000) != 0;
            bool shift = (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;
            bool win = (GetAsyncKeyState(VK_LWIN) & 0x8000) != 0 || (GetAsyncKeyState(VK_RWIN) & 0x8000) != 0;
            if (((mods & MOD_CONTROL) != 0) != ctrl) return false;
            if (((mods & MOD_ALT) != 0) != alt) return false;
            if (((mods & MOD_SHIFT) != 0) != shift) return false;
            if (((mods & MOD_WIN) != 0) != win) return false;
            return true;
        }

        /* A new combo from the settings: the hook reads ActiveHotkey; conflicts,
           like with RegisterHotKey, no longer exist — no rollback needed. */
        internal bool ApplyHotkey(HotkeySpec spec)
        {
            if (spec == null) return false;
            ActiveHotkey = spec;
            hotkeyHeld = false;
            Program.Log(dataDir, "hotkey changed: " + spec.Label);
            WriteHotkeyFiles(spec, "hotkey");
            return true;
        }

        internal bool ApplyHotkey2(HotkeySpec spec)
        {
            if (spec == null) return false;
            ActiveHotkey2 = spec;
            hotkey2Held = false;
            Program.Log(dataDir, "command hotkey changed: " + spec.Label);
            WriteHotkeyFiles(spec, "hotkey2");
            return true;
        }

        private void WriteHotkeyFiles(HotkeySpec spec, string baseName)
        {
            try
            {
                File.WriteAllText(Path.Combine(dataDir, baseName + ".txt"),
                    spec.ToString() + Environment.NewLine, new UTF8Encoding(false));
            }
            catch { /* ignore */ }
            try
            {
                File.WriteAllText(Path.Combine(dataDir, baseName + "-active.txt"),
                    spec.ToString() + Environment.NewLine, new UTF8Encoding(false));
            }
            catch { /* ignore */ }
        }

        private string ReadHotkeyFile(string fileName)
        {
            try
            {
                string path = Path.Combine(dataDir, fileName);
                if (!File.Exists(path)) return null;
                return File.ReadAllText(path, Encoding.UTF8).Trim();
            }
            catch { return null; }
        }

        protected override void WndProc(ref Message m)
        {
            /* Dragging finished — remember the place for the Custom mode. */
            if (m.Msg == 0x0232 /* WM_EXITSIZEMOVE */ && positionMode == "custom")
            {
                customLocation = Location;
                SaveShellState();
            }
            base.WndProc(ref m);
        }

        /* --- process lifetime --- */

        private void CheckAlive()
        {
            if (selfTest) return;
            try
            {
                /* Reuse the shared refresh (it disposes every Process it
                   creates; the old inline call leaked the array). */
                RefreshPremierePids();
                if (premierePids.Count == 0)
                {
                    Program.Log(dataDir, "Premiere closed — exiting");
                    Application.Exit();
                    return;
                }

                string alive = Path.Combine(dataDir, "launcher-alive.txt");
                if (File.Exists(alive))
                {
                    double age = (DateTime.UtcNow - File.GetLastWriteTimeUtc(alive)).TotalSeconds;
                    if (age > 180)
                    {
                        Program.Log(dataDir, "launcher silent for " + (int)age + " s — exiting");
                        Application.Exit();
                    }
                }
            }
            catch { /* ignore */ }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                try { if (keyboardHook != IntPtr.Zero) UnhookWindowsHookEx(keyboardHook); } catch { /* ignore */ }
                keyboardHook = IntPtr.Zero;
                try { responseTimer.Stop(); responseTimer.Dispose(); } catch { /* ignore */ }
                try { watchdog.Stop(); watchdog.Dispose(); } catch { /* ignore */ }
                try { pidTimer.Stop(); pidTimer.Dispose(); } catch { /* ignore */ }
                try { webView.Dispose(); } catch { /* ignore */ }
            }
            base.Dispose(disposing);
        }

        /* Mini JSON parser: flat string/number fields only. */
        private static string JsonField(string json, string field)
        {
            if (string.IsNullOrEmpty(json)) return null;
            string needle = "\"" + field + "\"";
            int index = json.IndexOf(needle, StringComparison.Ordinal);
            if (index < 0) return null;
            index = json.IndexOf(':', index + needle.Length);
            if (index < 0) return null;
            index++;
            while (index < json.Length && char.IsWhiteSpace(json[index])) index++;
            if (index >= json.Length) return null;

            if (json[index] == '"')
            {
                index++;
                var sb = new StringBuilder();
                while (index < json.Length)
                {
                    char ch = json[index];
                    if (ch == '\\' && index + 1 < json.Length)
                    {
                        char next = json[index + 1];
                        if (next == 'n') sb.Append('\n');
                        else if (next == 'r') sb.Append('\r');
                        else if (next == 't') sb.Append('\t');
                        else if (next == '"') sb.Append('"');
                        else if (next == '\\') sb.Append('\\');
                        else if (next == 'u' && index + 5 < json.Length)
                        {
                            int code;
                            if (int.TryParse(json.Substring(index + 2, 4), NumberStyles.HexNumber,
                                CultureInfo.InvariantCulture, out code))
                            {
                                sb.Append((char)code);
                                index += 4;
                            }
                        }
                        else sb.Append(next);
                        index += 2;
                        continue;
                    }
                    if (ch == '"') break;
                    sb.Append(ch);
                    index++;
                }
                return sb.ToString();
            }

            int start = index;
            while (index < json.Length && json[index] != ',' && json[index] != '}') index++;
            return json.Substring(start, index - start).Trim();
        }
    }
}
