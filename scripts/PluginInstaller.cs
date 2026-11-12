// EffectsFinder — standalone installer of the plugin itself (Windows, .NET Framework 4.x).
//
// Why: the plugin (the com.effectsfinder CEP extension) was deployed by hand —
// scripts\install.ps1 or a signed ZXP. This exe embeds the whole extension tree
// (byte-exact, BOM included, EXCEPT commands\*.jsx — those belong to the command
// pack installer, dist\EffectsFinder-Commands.exe) and installs it into
// %APPDATA%\Adobe\CEP\extensions\com.effectsfinder with three operations:
//   Install  — fresh deploy (kills the running hotkey helper first — its exe
//              lives inside the tree and would be locked),
//   Update   — an OLDER version is installed (compared by ExtensionBundleVersion
//              from CSXS\manifest.xml); differing files are overwritten with a
//              timestamped backup, stale files no longer in the tree are removed,
//   Repair   — the SAME version: byte-compare, only differing/missing files are
//              rewritten (backup kept), so user edits are never lost silently.
// Uninstall removes the extension folder (optionally also %APPDATA%\EffectsFinder
// user data via the checkbox / --purge). PlayerDebugMode (HKCU CSXS.9..14) is set
// on install like scripts\install.ps1 and deliberately NOT touched on uninstall
// (shared with other unsigned extensions).
//
// Build: scripts\build-plugin-installer.ps1 (csc.exe + a generated payload file
// with the embedded tree; this source alone does not compile).
//
// UI: the plugin's own theme (com.effectsfinder\css\style.css — one dark #191919
// field, text #b4b4b4, dim #8a8a8a, the Premiere accent #005cc8 only on the
// primary action and the checked box, rows #333335 on hover, 1px separators
// #2e2e31 instead of filled tiles, radius 3–5, status #3fb950/#d9b25c/#f14c4c)
// translated to WinForms/GDI+ — tokens live in the Ds class below. The one
// exception is the Uninstall/Danger button: it stays red (--err). Fonts:
// Segoe UI (the plugin's body font), JetBrains Mono → Consolas for paths
// (fonts are never bundled). Web hovers are approximated with instant states;
// alpha colors (--hl, --hl-border) are pre-blended solids. The window is
// DPI-aware (PerMonitorV2 manifest), all pixel constants go through Ds.S().
// The installer shows no version of its own; the PLUGIN's installed version
// appears in status text as data only.
//
// Usage:  double-click — GUI
//         EffectsFinder-Plugin.exe --install              console install
//         EffectsFinder-Plugin.exe --uninstall            console remove
//         --purge           also remove user data (with --uninstall)
//         --data <folder>   custom data folder (testing/support)
//         --ext-root <dir>  custom CEP extensions root (testing — also skips
//                           the PlayerDebugMode registry write)

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Microsoft.Win32;

/* Win32 version metadata (exe Properties → Details): the creator/company is
   "Effects Finder" and the file version is 1.0.0.1 — file metadata only,
   never shown in the UI, CLI or the filename (the no-version rule). */
[assembly: AssemblyCompany("Effects Finder")]
[assembly: AssemblyProduct("Effects Finder")]
/* NB: the title uses an ASCII hyphen — csc mangles the em-dash in the
   VERSIONINFO resource it auto-generates. */
[assembly: AssemblyTitle("Effects Finder - Plugin")]
[assembly: AssemblyVersion("1.0.0.1")]
[assembly: AssemblyFileVersion("1.0.0.1")]

namespace EffectsFinder
{
    internal static class Program
    {
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AttachConsole(uint dwProcessId);
        private const uint AttachParentProcess = 0xFFFFFFFF;

        [STAThread]
        private static int Main(string[] args)
        {
            bool cli = false;
            bool uninstall = false;
            bool purge = false;
            bool help = false;
            string dataDir = null;
            string extRoot = null;

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i].ToLowerInvariant();
                if (a == "--install") { cli = true; uninstall = false; }
                else if (a == "--uninstall") { cli = true; uninstall = true; }
                else if (a == "--purge") { purge = true; }
                else if (a == "--help" || a == "-h" || a == "/?") { cli = true; help = true; }
                else if (a == "--data" && i + 1 < args.Length) { dataDir = args[i + 1]; i++; }
                else if (a == "--ext-root" && i + 1 < args.Length) { extRoot = args[i + 1]; i++; }
                else
                {
                    Console.Error.WriteLine("Unknown argument: " + args[i]);
                    return 2;
                }
            }

            Installer.DataDirOverride = dataDir;
            Installer.ExtRootOverride = extRoot;
            Installer.Purge = purge;

            try
            {
                if (cli)
                {
                    /* A winexe has no console of its own — attach to the caller's. */
                    AttachConsole(AttachParentProcess);
                    if (help) { PrintUsage(); return 0; }
                    return RunConsole(uninstall);
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new PluginForm());
                return 0;
            }
            catch (Exception ex)
            {
                if (cli)
                {
                    Console.WriteLine("ERROR: " + ex.Message);
                }
                else
                {
                    MessageBox.Show(ex.Message, "Effects Finder — Plugin",
                        MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                return 1;
            }
        }

        private static void PrintUsage()
        {
            Console.WriteLine("EffectsFinder Plugin — plugin installer");
            Console.WriteLine();
            Console.WriteLine("Usage:");
            Console.WriteLine("  " + Path.GetFileName(Application.ExecutablePath) + "                 window (double-click)");
            Console.WriteLine("  ... --install              install / update / repair the plugin (console)");
            Console.WriteLine("  ... --uninstall            remove the plugin (console)");
            Console.WriteLine("  ... --purge                with --uninstall: also remove user data");
            Console.WriteLine("  ... --data <folder>        data folder instead of %APPDATA%\\EffectsFinder");
            Console.WriteLine("  ... --ext-root <folder>    CEP extensions root instead of %APPDATA%\\Adobe\\CEP\\extensions");
            Console.WriteLine();
            Console.WriteLine("Install target: " + Installer.ExtDir());
            Console.WriteLine("An older installed version is updated (files differing by bytes are backed up first);");
            Console.WriteLine("the same version is repaired (only differing/missing files are rewritten).");
            Console.WriteLine("Premiere must be restarted for extension changes to take effect.");
        }

        /* Console output colored with the design-system status colors (nearest
           console palette equivalents — the OEM console has no #22C55E). */
        private static void WriteColor(string text, ConsoleColor color)
        {
            ConsoleColor old = Console.ForegroundColor;
            try { Console.ForegroundColor = color; Console.WriteLine(text); }
            finally { Console.ForegroundColor = old; }
        }

        private static int RunConsole(bool uninstall)
        {
            Console.WriteLine("Effects Finder — plugin");
            Console.WriteLine("Folder: " + Installer.ExtDir());
            Console.WriteLine();

            List<string> others = Installer.FindOtherRootInstalls();
            if (others.Count > 0)
            {
                foreach (string p in others)
                {
                    WriteColor("NOTE: another install found (not managed here): " + p, ConsoleColor.Yellow);
                }
                Console.WriteLine();
            }

            if (uninstall)
            {
                Installer.KillShellProcesses();
                Installer.RemoveResult r = Installer.Uninstall();
                if (r.Removed) WriteColor("Extension removed: " + Installer.ExtDir(), ConsoleColor.Green);
                else WriteColor("The plugin was not installed.", ConsoleColor.DarkGray);
                if (r.DataRemoved) WriteColor("User data removed: " + Installer.DataDir(), ConsoleColor.Green);
                else Console.WriteLine("User data kept: " + Installer.DataDir());
                return r.Error == null ? 0 : 1;
            }

            string installed = Installer.InstalledVersion();
            if (installed == null) Console.WriteLine("Installed: not found — fresh install.");
            else if (Installer.IsOlder(installed)) Console.WriteLine("Installed: " + installed + " — updating to " + Payload.Version + ".");
            else Console.WriteLine("Installed: " + installed + " — same/newer, repairing by byte comparison.");
            Console.WriteLine();

            Installer.KillShellProcesses();
            List<Installer.FileResult> results = Installer.Install();

            int errors = 0;
            foreach (Installer.FileResult r in results)
            {
                if (r.Kind == "error") { WriteColor("  " + r.Name + " — ERROR: " + r.Note, ConsoleColor.Red); errors++; }
                else if (r.Kind == "updated") { WriteColor("  " + r.Name + " — updated" + r.NoteSuffix, ConsoleColor.Green); }
                else if (r.Kind == "removed") { WriteColor("  " + r.Name + " — removed (not in this package)", ConsoleColor.Green); }
                else if (r.Kind == "installed") { /* fresh installs are the bulk — summarized below */ }
            }
            Console.WriteLine(Installer.Summarize(results) + "  Restart Premiere Pro.");
            return errors > 0 ? 1 : 0;
        }
    }

    /* One embedded plugin file. Instances live in the generated Payload class. */
    internal sealed class PayloadFile
    {
        public readonly string RelPath;   /* relative path inside com.effectsfinder, e.g. js\main.js */
        public readonly string Base64;    /* exact file bytes (BOM included) */

        private byte[] _bytes;

        public PayloadFile(string relPath, string base64)
        {
            RelPath = relPath;
            Base64 = base64;
        }

        public byte[] GetBytes()
        {
            if (_bytes == null) _bytes = Convert.FromBase64String(Base64);
            return _bytes;
        }
    }

    internal static class Installer
    {
        /* Set from --data / --ext-root / --purge; null = real locations. */
        internal static string DataDirOverride;
        internal static string ExtRootOverride;
        internal static bool Purge;

        internal static string DataDir()
        {
            if (!string.IsNullOrEmpty(DataDirOverride)) return DataDirOverride;
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "EffectsFinder");
        }

        internal static string ExtRoot()
        {
            if (!string.IsNullOrEmpty(ExtRootOverride)) return ExtRootOverride;
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                @"Adobe\CEP\extensions");
        }

        internal static string ExtDir()
        {
            return Path.Combine(ExtRoot(), "com.effectsfinder");
        }

        /* Extension marker — same file FindPluginRoots() in CommandsInstaller.cs
           and EF_extFolder() in jsx\ppro.jsx probe. */
        private static bool IsInstall(string dir)
        {
            return File.Exists(Path.Combine(dir, @"jsx\ppro.jsx"));
        }

        /* Existing installs in the machine-level roots (not managed by this
           installer — per-user copy wins nothing over them; CEP prefers the
           machine-level folder, so we only report them). */
        internal static List<string> FindOtherRootInstalls()
        {
            List<string> found = new List<string>();
            if (!string.IsNullOrEmpty(ExtRootOverride)) return found; /* tests: no probing */
            string[] candidates = new string[] {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonProgramFiles),
                    @"Adobe\CEP\extensions\com.effectsfinder"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonProgramFilesX86),
                    @"Adobe\CEP\extensions\com.effectsfinder")
            };
            foreach (string c in candidates)
            {
                if (IsInstall(c)) found.Add(c);
            }
            return found;
        }

        /* ExtensionBundleVersion from the installed CSXS\manifest.xml, null if absent. */
        internal static string InstalledVersion()
        {
            string manifest = Path.Combine(ExtDir(), @"CSXS\manifest.xml");
            if (!File.Exists(manifest)) return null;
            try
            {
                Match m = Regex.Match(File.ReadAllText(manifest),
                    @"ExtensionBundleVersion=""([0-9.]+)""");
                return m.Success ? m.Groups[1].Value : null;
            }
            catch { return null; }
        }

        /* True when the installed version is strictly older than the payload's. */
        internal static bool IsOlder(string installedVersion)
        {
            Version a, b;
            if (!Version.TryParse(installedVersion, out a)) return true;
            if (!Version.TryParse(Payload.Version, out b)) return false;
            return a < b;
        }

        internal sealed class FileResult
        {
            public readonly string Name;
            public readonly string Kind;   /* installed|updated|unchanged|removed|error */
            public readonly string Note;   /* backup folder for "updated", message for "error" */

            public FileResult(string name, string kind, string note)
            {
                Name = name;
                Kind = kind;
                Note = note == null ? "" : note;
            }

            public string NoteSuffix
            {
                get
                {
                    if (Kind == "updated" && Note.Length > 0) return "  (backup: " + Note + "\\" + Name + ")";
                    return "";
                }
            }
        }

        internal static string Summarize(List<FileResult> results)
        {
            int installed = 0, updated = 0, unchanged = 0, removed = 0, errors = 0;
            foreach (FileResult r in results)
            {
                switch (r.Kind)
                {
                    case "installed": installed++; break;
                    case "updated": updated++; break;
                    case "removed": removed++; break;
                    case "unchanged": unchanged++; break;
                    default: errors++; break;
                }
            }
            string s = "Installed " + installed + ", updated " + updated +
                ", unchanged " + unchanged + ", removed " + removed;
            if (errors > 0) s += ", " + errors + " errors";
            return s + ".";
        }

        /*
         * Install / update / repair the embedded tree into ExtDir. An existing
         * file with different bytes is backed up to plugin-backup\<stamp>\<relpath>
         * before being replaced — user edits must never be lost. Files present in
         * ExtDir but not in the payload (e.g. removed in a new version) are
         * deleted so the tree mirrors the package. PlayerDebugMode is set for
         * CSXS.9..14 exactly like scripts\install.ps1 — but never when --ext-root
         * redirects the target (tests must not touch the real registry).
         */
        internal static List<FileResult> Install()
        {
            List<FileResult> results = new List<FileResult>();

            HashSet<string> payloadPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            string backupDir = null;
            foreach (PayloadFile f in Payload.Files) payloadPaths.Add(f.RelPath);

            foreach (PayloadFile f in Payload.Files)
            {
                string target = Path.Combine(ExtDir(), f.RelPath);
                try
                {
                    string dir = Path.GetDirectoryName(target);
                    if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);

                    if (File.Exists(target))
                    {
                        if (SameBytes(File.ReadAllBytes(target), f.GetBytes()))
                        {
                            results.Add(new FileResult(f.RelPath, "unchanged", null));
                            continue;
                        }
                        if (backupDir == null)
                        {
                            backupDir = Path.Combine(DataDir(), "plugin-backup",
                                DateTime.Now.ToString("yyyy-MM-dd HH.mm.ss"));
                        }
                        string backup = Path.Combine(backupDir, f.RelPath);
                        Directory.CreateDirectory(Path.GetDirectoryName(backup));
                        File.Copy(target, backup, true);
                        File.WriteAllBytes(target, f.GetBytes());
                        results.Add(new FileResult(f.RelPath, "updated",
                            "plugin-backup\\" + Path.GetFileName(backupDir)));
                    }
                    else
                    {
                        File.WriteAllBytes(target, f.GetBytes());
                        results.Add(new FileResult(f.RelPath, "installed", null));
                    }
                }
                catch (Exception ex)
                {
                    results.Add(new FileResult(f.RelPath, "error", ex.Message));
                }
            }

            /* Stale files: present in ExtDir but not in the payload. Only ever
               touched inside com.effectsfinder itself. */
            if (Directory.Exists(ExtDir()))
            {
                string root = ExtDir();
                foreach (string file in Directory.GetFiles(root, "*", SearchOption.AllDirectories))
                {
                    string rel = file.Substring(root.Length + 1);
                    if (payloadPaths.Contains(rel)) continue;
                    try
                    {
                        File.Delete(file);
                        results.Add(new FileResult(rel, "removed", null));
                    }
                    catch (Exception ex)
                    {
                        results.Add(new FileResult(rel, "error", ex.Message));
                    }
                }
                PruneEmptyDirs(root);
            }

            SetPlayerDebugMode();
            return results;
        }

        /* Remove empty directories left after stale-file deletion (never the root). */
        private static void PruneEmptyDirs(string root)
        {
            foreach (string dir in Directory.GetDirectories(root, "*", SearchOption.AllDirectories))
            {
                if (Directory.GetFileSystemEntries(dir).Length == 0)
                {
                    try { Directory.Delete(dir); } catch { }
                }
            }
        }

        internal sealed class RemoveResult
        {
            public bool Removed;
            public bool DataRemoved;
            public string Error;
        }

        /* Remove the extension folder (marker-guarded) and, with --purge / the
           checkbox, the user data folder too. PlayerDebugMode is left alone —
           it is shared with other unsigned extensions (same as uninstall.ps1). */
        internal static RemoveResult Uninstall()
        {
            RemoveResult r = new RemoveResult();
            try
            {
                string dir = ExtDir();
                if (Directory.Exists(dir))
                {
                    Directory.Delete(dir, true);
                    r.Removed = true;
                }
                if (Purge && Directory.Exists(DataDir()))
                {
                    Directory.Delete(DataDir(), true);
                    r.DataRemoved = true;
                }
            }
            catch (Exception ex)
            {
                r.Error = ex.Message;
            }
            return r;
        }

        /* The hotkey helper exe lives inside the tree — it must be stopped or
           the files under hotkey\ are locked (the gap scripts\install.ps1 has). */
        internal static void KillShellProcesses()
        {
            string[] names = new string[] { "EffectsFinderShell", "EffectsFinderHotkey" };
            foreach (string name in names)
            {
                try
                {
                    foreach (Process p in Process.GetProcessesByName(name))
                    {
                        try { p.Kill(); p.WaitForExit(5000); }
                        catch { }
                        p.Dispose();
                    }
                }
                catch { }
            }
        }

        /* PlayerDebugMode='1' for every CEP version in use (Premiere 2020 = CSXS 9
           ... Premiere 2026 = CSXS 12+), exactly like scripts\install.ps1. */
        private static void SetPlayerDebugMode()
        {
            if (!string.IsNullOrEmpty(ExtRootOverride)) return; /* tests: skip the registry */
            for (int v = 9; v <= 14; v++)
            {
                try
                {
                    using (RegistryKey k = Registry.CurrentUser.CreateSubKey("Software\\Adobe\\CSXS." + v))
                    {
                        if (k != null) k.SetValue("PlayerDebugMode", "1", RegistryValueKind.String);
                    }
                }
                catch { }
            }
        }

        private static bool SameBytes(byte[] a, byte[] b)
        {
            if (a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++)
            {
                if (a[i] != b[i]) return false;
            }
            return true;
        }
    }

    /*
     * Design tokens — the plugin's own theme (com.effectsfinder\css\style.css)
     * translated to WinForms: one dark #191919 field, 1px separators instead of
     * filled tiles, the Premiere accent #005cc8 (only the primary action and the
     * checked box use it), rows #333335 on hover. Alpha colors (--hl, --hl-border)
     * are pre-blended over #191919 into solids — GDI+ has no per-pixel alpha.
     * The Uninstall/Danger button is the one exception: it stays red (--err).
     */
    internal static class Ds
    {
        /* Surfaces: the field, row hover (--row-hover), scrollbar thumb (#3c3c40). */
        internal static readonly Color BgPrimary = ColorTranslator.FromHtml("#191919");
        internal static readonly Color BgTile = ColorTranslator.FromHtml("#333335");
        internal static readonly Color BgTileHover = ColorTranslator.FromHtml("#3C3C40");

        /* Text: --text / --dim / --faint. Icons: --icon / --icon-hover. */
        internal static readonly Color TextPrimary = ColorTranslator.FromHtml("#B4B4B4");
        internal static readonly Color TextSecondary = ColorTranslator.FromHtml("#8A8A8A");
        internal static readonly Color TextMuted = ColorTranslator.FromHtml("#6A6A6A");
        internal static readonly Color IconRest = ColorTranslator.FromHtml("#A9A9A9");
        internal static readonly Color IconHover = ColorTranslator.FromHtml("#CFCFCF");

        /* Premiere accent (--accent) + hover/press steps (no focus rings —
           the user removed them). */
        internal static readonly Color Accent = ColorTranslator.FromHtml("#005CC8");
        internal static readonly Color AccentHover = ColorTranslator.FromHtml("#1668D1");
        internal static readonly Color AccentPress = ColorTranslator.FromHtml("#004EA6");

        /* Separators: .list #2e2e31, shell list #2b2b2e, .status #333,
           shell window #303030. */
        internal static readonly Color Border = ColorTranslator.FromHtml("#2E2E31");
        internal static readonly Color BorderSubtle = ColorTranslator.FromHtml("#2B2B2E");
        internal static readonly Color BorderStatus = ColorTranslator.FromHtml("#333333");
        internal static readonly Color ShellBorder = ColorTranslator.FromHtml("#303030");

        /* Status: --ok / --busy / --err. Danger stays red (the Uninstall button). */
        internal static readonly Color Success = ColorTranslator.FromHtml("#3FB950");
        internal static readonly Color Warning = ColorTranslator.FromHtml("#D9B25C");
        internal static readonly Color Error = ColorTranslator.FromHtml("#F14C4C");
        internal static readonly Color DangerHover = ColorTranslator.FromHtml("#F45E5E");
        internal static readonly Color DangerPress = ColorTranslator.FromHtml("#D64242");

        /* The plugin's font is Segoe UI (style.css body); mono stays for paths. */
        internal static readonly FontFamily SansFamily = new FontFamily("Segoe UI");
        internal static readonly FontFamily MonoFamily = LoadFamily("JetBrains Mono", "Consolas");

        /* px (96dpi) → pt, so WinForms scales text with the DPI-aware manifest. */
        internal static Font Sans(float px, bool bold)
        {
            return new Font(SansFamily, px * 0.75f, bold ? FontStyle.Bold : FontStyle.Regular);
        }

        internal static Font Mono(float px)
        {
            return new Font(MonoFamily, px * 0.75f, FontStyle.Regular);
        }

        private static FontFamily LoadFamily(string preferred, string fallback)
        {
            try { return new FontFamily(preferred); }
            catch { return new FontFamily(fallback); }
        }

        /* DPI scale factor (set once from the form); pixel constants go via S(). */
        internal static float Scale = 1f;
        internal static int S(int px) { return (int)Math.Round(px * Scale); }

        /* Rounded-rectangle path (design radii 4–16px). */
        internal static void Round(GraphicsPath path, Rectangle r, int radius)
        {
            int d = radius * 2;
            if (d > r.Width) d = r.Width;
            if (d > r.Height) d = r.Height;
            path.AddArc(r.X, r.Y, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
        }

        /*
         * App mark: dark rounded square with the search-bar magnifier (the lead
         * glyph from the plugin's index.html, .lead-mag — 24×24 viewBox: circle
         * r6 at (10.5,10.5) + handle to (20.7,20.7), stroke 2). Drawn as a vector
         * at any size — the exe icon is generated by the same recipe at build
         * time (scripts\build-plugin-installer.ps1).
         */
        internal static void DrawAppIcon(Graphics g, Rectangle r)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath p = new GraphicsPath())
            {
                int radius = Math.Max(3, (int)Math.Round(r.Width * 0.22f));
                Round(p, r, radius);
                using (SolidBrush b = new SolidBrush(ColorTranslator.FromHtml("#191919")))
                {
                    g.FillPath(b, p);
                }
            }
            float s = r.Width;
            using (Pen pen = new Pen(ColorTranslator.FromHtml("#B4B4B4"),
                Math.Max(1.4f, s * (2f / 24f))))
            {
                pen.StartCap = LineCap.Round;
                pen.EndCap = LineCap.Round;
                float rad = s * (6f / 24f);
                float cx = r.X + s * (10.5f / 24f);
                float cy = r.Y + s * (10.5f / 24f);
                g.DrawEllipse(pen, cx - rad, cy - rad, rad * 2f, rad * 2f);
                g.DrawLine(pen,
                    r.X + s * (15.2f / 24f), r.Y + s * (15.2f / 24f),
                    r.X + s * (20.7f / 24f), r.Y + s * (20.7f / 24f));
            }
        }
    }

    /* 46px title band: identity text, drag region, 28px round close (Lucide ×). */
    internal sealed class TitleBar : Control
    {
        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();
        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
        private const int WmNclButtonDown = 0xA1;
        private const int HtCaption = 0x2;

        public event EventHandler CloseClicked;

        private Rectangle _closeRect;
        private bool _closeHot;
        private bool _closePressed;

        public TitleBar()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            Cursor = Cursors.Default;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Ds.BgPrimary);

            if (_closeRect.Width == 0)
            {
                /* first paint can run before OnLayout */
                int size = Ds.S(28);
                _closeRect = new Rectangle(Width - size - Ds.S(10), (Height - size) / 2, size, size);
            }

            /* app mark + identity — text-secondary 13px */
            int iconSize = Ds.S(20);
            Ds.DrawAppIcon(g, new Rectangle(Ds.S(14), (Height - iconSize) / 2, iconSize, iconSize));
            TextRenderer.DrawText(g, Text, Ds.Sans(13f, false),
                new Rectangle(Ds.S(14) + iconSize + Ds.S(10), 0,
                    Width - _closeRect.Width - Ds.S(14) - iconSize - Ds.S(10), Height),
                Ds.IconRest, TextFormatFlags.VerticalCenter | TextFormatFlags.Left |
                TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);

            /* close: 28px round icon button, hot = row hover (plugin .icon hover) */
            if (_closeHot)
            {
                using (GraphicsPath p = new GraphicsPath())
                {
                    Ds.Round(p, _closeRect, _closeRect.Width / 2);
                    using (SolidBrush b = new SolidBrush(_closePressed ? Ds.BgTileHover : Ds.BgTile))
                    {
                        g.FillPath(b, p);
                    }
                }
            }
            using (Pen pen = new Pen(_closeHot ? Ds.IconHover : Ds.IconRest, Math.Max(1.5f, 2f * Ds.Scale)))
            {
                pen.StartCap = LineCap.Round;
                pen.EndCap = LineCap.Round;
                int c = Ds.S(9);
                Point m = new Point(_closeRect.Left + _closeRect.Width / 2,
                    _closeRect.Top + _closeRect.Height / 2);
                g.DrawLine(pen, m.X - c / 2, m.Y - c / 2, m.X + c / 2, m.Y + c / 2);
                g.DrawLine(pen, m.X + c / 2, m.Y - c / 2, m.X - c / 2, m.Y + c / 2);
            }

            /* bottom edge — border-subtle */
            using (Pen pen = new Pen(Ds.BorderSubtle))
            {
                g.DrawLine(pen, 0, Height - 1, Width, Height - 1);
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            bool hot = _closeRect.Contains(e.Location);
            if (hot != _closeHot) { _closeHot = hot; Invalidate(); Refresh(); }
            if (!hot) _closePressed = false;
            base.OnMouseMove(e);
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            if (_closeHot) { _closeHot = false; _closePressed = false; Invalidate(); }
            base.OnMouseLeave(e);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            if (_closeRect.Contains(e.Location)) { _closePressed = true; Invalidate(); return; }
            Focus();
            /* drag the borderless window */
            ReleaseCapture();
            SendMessage(Parent.Handle, WmNclButtonDown, (IntPtr)HtCaption, IntPtr.Zero);
            base.OnMouseDown(e);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            if (_closePressed && _closeRect.Contains(e.Location))
            {
                EventHandler h = CloseClicked;
                if (h != null) h(this, EventArgs.Empty);
            }
            _closePressed = false;
            base.OnMouseUp(e);
        }

        protected override void OnLayout(LayoutEventArgs e)
        {
            int size = Ds.S(28);
            _closeRect = new Rectangle(Width - size - Ds.S(10), (Height - size) / 2, size, size);
            base.OnLayout(e);
        }
    }

    /*
     * Button: primary 32px Premiere accent (white text), danger 32px red (the
     * exception), ghost 28px transparent; radius 3; hover/press states only —
     * no focus ring. Web 150ms hover transitions are approximated with instant
     * state changes.
     */
    internal sealed class DsButton : Control
    {
        internal enum Variant { Primary, Secondary, Ghost, Danger }

        private readonly Variant _variant;
        private bool _hot;
        private bool _pressed;

        public DsButton(string text, Variant variant)
        {
            Text = text;
            _variant = variant;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw |
                ControlStyles.Selectable, true);
            Cursor = Cursors.Hand;
            Font = Ds.Sans(12f, _variant == Variant.Primary);
            TabStop = true;
        }

        public void SetText(string text)
        {
            Text = text;
        }

        public override Size GetPreferredSize(Size proposed)
        {
            Size text = TextRenderer.MeasureText(Text, Font);
            int h = Ds.S(_variant == Variant.Ghost ? 28 : 32);
            return new Size(text.Width + Ds.S(24), h);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Parent != null ? Parent.BackColor : Ds.BgPrimary);

            Color bg;
            Color fg;
            switch (_variant)
            {
                case Variant.Primary:
                    bg = _pressed ? Ds.AccentPress : (_hot ? Ds.AccentHover : Ds.Accent);
                    fg = Color.White;
                    break;
                case Variant.Danger:
                    /* the one exception to the plugin palette: uninstall stays red */
                    bg = _pressed ? Ds.DangerPress : (_hot ? Ds.DangerHover : Ds.Error);
                    fg = Color.White;
                    break;
                case Variant.Secondary:
                    bg = _pressed ? Ds.BgPrimary : (_hot ? Ds.BgTileHover : Ds.BgTile);
                    fg = Ds.TextPrimary;
                    break;
                default: /* ghost */
                    bg = _pressed ? Ds.BgTile : (_hot ? Ds.BgTile : Color.Transparent);
                    fg = Ds.IconRest;
                    if (_hot) fg = Ds.IconHover;
                    break;
            }

            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            if (bg != Color.Transparent)
            {
                using (GraphicsPath p = new GraphicsPath())
                {
                    Ds.Round(p, r, Ds.S(3));
                    using (SolidBrush b = new SolidBrush(bg)) { g.FillPath(b, p); }
                }
            }

            TextRenderer.DrawText(g, Text, Font, r, fg,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter |
                TextFormatFlags.NoPrefix);

            /* no focus ring: the user removed both the dark cutout on filled
               buttons and the blue --hl-border ring on the ghost Close
               (user request 2026-11-12) */
        }

        protected override void OnMouseEnter(EventArgs e) { _hot = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hot = false; _pressed = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { _pressed = true; Invalidate(); Focus(); } base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e)
        {
            if (_pressed && ClientRectangle.Contains(e.Location)) OnClick(EventArgs.Empty);
            _pressed = false;
            Invalidate();
            base.OnMouseUp(e);
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Enter || e.KeyCode == Keys.Space)
            {
                OnClick(EventArgs.Empty);
                e.Handled = true;
            }
            base.OnKeyDown(e);
        }

        protected override bool IsInputKey(Keys keyData)
        {
            if (keyData == Keys.Enter || keyData == Keys.Space) return true;
            return base.IsInputKey(keyData);
        }
    }

    /*
     * Design-system checkbox row: 18px rounded-square box + a 12px label, click
     * or Space toggles (the same box rendering as the command-list rows in
     * CommandsInstaller.cs).
     */
    internal sealed class DsCheckBox : Control
    {
        private bool _checked;
        private bool _hot;

        public DsCheckBox(string text)
        {
            Text = text;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw |
                ControlStyles.Selectable, true);
            Cursor = Cursors.Hand;
            Font = Ds.Sans(12f, false);
            TabStop = true;
        }

        public bool Checked
        {
            get { return _checked; }
            set { _checked = value; Invalidate(); }
        }

        public override Size GetPreferredSize(Size proposed)
        {
            Size text = TextRenderer.MeasureText(Text, Font);
            /* +4px vertical pad: the 1.5px box border is drawn centered on the
               path — flush to the control edge it would clip at the bottom. */
            int h = Math.Max(Ds.S(18), text.Height) + Ds.S(4);
            return new Size(Ds.S(8) + Ds.S(18) + Ds.S(10) + text.Width + Ds.S(4), h);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Parent != null ? Parent.BackColor : Ds.BgPrimary);

            int cb = Ds.S(18);
            Rectangle box = new Rectangle(Ds.S(8), (Height - cb) / 2, cb, cb);
            using (GraphicsPath p = new GraphicsPath())
            {
                Ds.Round(p, box, Ds.S(4));
                if (_checked)
                {
                    using (SolidBrush b = new SolidBrush(Ds.Accent)) { g.FillPath(b, p); }
                    using (Pen pen = new Pen(Color.White, 2.2f * Ds.Scale))
                    {
                        pen.StartCap = LineCap.Round;
                        pen.EndCap = LineCap.Round;
                        g.DrawLine(pen,
                            box.X + box.Width * 0.24f, box.Y + box.Height * 0.53f,
                            box.X + box.Width * 0.44f, box.Y + box.Height * 0.72f);
                        g.DrawLine(pen,
                            box.X + box.Width * 0.44f, box.Y + box.Height * 0.72f,
                            box.X + box.Width * 0.78f, box.Y + box.Height * 0.30f);
                    }
                }
                else
                {
                    using (Pen pen = new Pen(_hot ? Ds.IconHover : Ds.IconRest, 1.5f * Ds.Scale))
                    {
                        g.DrawPath(pen, p);
                    }
                }
            }

            TextRenderer.DrawText(g, Text, Font,
                new Rectangle(box.Right + Ds.S(10), 0, Width - box.Right - Ds.S(10), Height),
                _hot ? Ds.TextPrimary : Ds.TextSecondary,
                TextFormatFlags.VerticalCenter | TextFormatFlags.Left |
                TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
        }

        private void Toggle()
        {
            _checked = !_checked;
            Invalidate();
        }

        protected override void OnMouseEnter(EventArgs e) { _hot = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { _hot = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { Focus(); Toggle(); } base.OnMouseDown(e); }
        protected override void OnKeyDown(KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Space) { Toggle(); e.Handled = true; }
            base.OnKeyDown(e);
        }

        protected override bool IsInputKey(Keys keyData)
        {
            if (keyData == Keys.Space) return true;
            return base.IsInputKey(keyData);
        }
    }

    /* GUI: dark design-system window — see the state, install/update/repair, remove. */
    internal sealed class PluginForm : Form
    {
        private TitleBar _title;
        private DsCheckBox _purgeCheck;
        private Label _status;
        private DsButton _installBtn;
        private DsButton _uninstallBtn;
        private DsButton _closeBtn;

        private string _installedVersion;   /* null = not installed */
        private bool _newerInstalled;
        private string _installLabel = "Install";

        public PluginForm()
        {
            /* DPI scale factor for all pixel constants (PMv2 manifest). */
            using (Graphics g = CreateGraphics())
            {
                Ds.Scale = g.DpiX / 96f;
            }

            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Ds.BgPrimary;
            ForeColor = Ds.TextPrimary;
            KeyPreview = true;
            Font = Ds.Sans(12f, false);
            try
            {
                /* exe icon (generated at build time) — taskbar / Alt-Tab */
                Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            RefreshState();

            _title = new TitleBar();
            _title.Text = "Effects Finder — Plugin";
            _title.CloseClicked += delegate { Close(); };
            Controls.Add(_title);

            _purgeCheck = new DsCheckBox("Also remove user data when uninstalling");
            Controls.Add(_purgeCheck);

            /* one-line result of the last operation (no report box) — the plugin
               status style: 10.5px, --dim, border-top drawn in OnPaint */
            _status = new Label();
            _status.AutoEllipsis = true;
            _status.BackColor = Ds.BgPrimary;
            _status.Font = Ds.Sans(10.5f, false);
            _status.ForeColor = Ds.TextSecondary;
            _status.Text = "";
            Controls.Add(_status);

            _installBtn = new DsButton("Install", DsButton.Variant.Primary);
            _installBtn.Click += delegate { RunInstall(); };
            Controls.Add(_installBtn);

            _uninstallBtn = new DsButton("Uninstall", DsButton.Variant.Danger);
            _uninstallBtn.Click += delegate { RunUninstall(); };
            Controls.Add(_uninstallBtn);

            _closeBtn = new DsButton("Close", DsButton.Variant.Ghost);
            _closeBtn.Click += delegate { Close(); };
            Controls.Add(_closeBtn);

            Relayout();
        }

        /* Detect the installed version and refresh the action button label. */
        private void RefreshState()
        {
            _installedVersion = Installer.InstalledVersion();
            _newerInstalled = _installedVersion != null &&
                VersionExt.ParseSafe(_installedVersion) > VersionExt.ParseSafe(Payload.Version);
            _installLabel = CurrentInstallLabel();
            if (_installBtn != null)
            {
                _installBtn.SetText(_installLabel);
                Invalidate();
            }
        }

        protected override void OnLoad(EventArgs e)
        {
            /* explicit centering on the monitor the form landed on —
               StartPosition.CenterScreen alone proved unreliable for the
               borderless window (scattered positions across launches) */
            Screen scr = Screen.FromControl(this);
            Location = new Point(scr.Bounds.Left + (scr.Bounds.Width - Width) / 2,
                scr.Bounds.Top + (scr.Bounds.Height - Height) / 2);
            base.OnLoad(e);
        }

        protected override void OnShown(EventArgs e)
        {
            _installBtn.Focus();
            base.OnShown(e);
        }

        /* Manual layout (no list — fixed heights). Header/card heights here MUST
           stay in sync with OnPaint (title row 24 + 4, banner 30 + 4, card 60 + 12,
           checkbox 20 + 12, status 18 + 12, buttons 32 + 24). */
        private void Relayout()
        {
            int w = Ds.S(520);
            int x = Ds.S(24);

            _title.Bounds = new Rectangle(0, 0, w, Ds.S(46));
            int y = Ds.S(46) + Ds.S(20);
            y += Ds.S(24) + Ds.S(4);                      /* header title row */
            if (_newerInstalled) y += Ds.S(30) + Ds.S(4); /* warning banner */
            y += Ds.S(60) + Ds.S(12);                     /* state card + gap */

            _purgeCheck.Location = new Point(x, y);
            _purgeCheck.Size = _purgeCheck.GetPreferredSize(Size.Empty);
            y = _purgeCheck.Bottom + Ds.S(12);

            _status.SetBounds(x, y, w - x * 2, Ds.S(18));
            y = _status.Bottom + Ds.S(12);

            _installBtn.SetText(_installLabel);
            /* the two action buttons share one size and shape (Close — the
               28px ghost — is the exception, user request 2026-11-12) */
            Size isz = _installBtn.GetPreferredSize(Size.Empty);
            Size usz = _uninstallBtn.GetPreferredSize(Size.Empty);
            int bw = Math.Max(isz.Width, usz.Width);
            _installBtn.Location = new Point(x, y);
            _installBtn.Size = new Size(bw, isz.Height);
            /* 1 device pixel lower — the user's optical alignment fix */
            _uninstallBtn.Location = new Point(_installBtn.Right + Ds.S(8), y + 1);
            _uninstallBtn.Size = new Size(bw, usz.Height);
            _closeBtn.Location = new Point(w - x - _closeBtn.GetPreferredSize(Size.Empty).Width, y);
            _closeBtn.Size = _closeBtn.GetPreferredSize(Size.Empty);

            ClientSize = new Size(w, y + Ds.S(32) + Ds.S(24));
        }

        private string CurrentInstallLabel()
        {
            if (_installedVersion == null) return "Install";
            if (Installer.IsOlder(_installedVersion)) return "Update";
            return "Repair";
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            try
            {
                PaintAll(e.Graphics);
            }
            catch (Exception ex)
            {
                /* paint failures must be visible, not a blank window */
                TextRenderer.DrawText(e.Graphics, "PAINT ERROR: " + ex.Message,
                    Ds.Sans(12f, false), new Rectangle(Ds.S(24), Ds.S(120), ClientSize.Width - Ds.S(48), Ds.S(60)),
                    Ds.Error, TextFormatFlags.Left | TextFormatFlags.WordBreak);
            }
        }

        private void PaintAll(Graphics g)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int x = Ds.S(24);
            int w = ClientSize.Width - x * 2;

            /* header block — painted here because it is static text (cheaper
               than more labels) */
            int y = Ds.S(46) + Ds.S(20);
            using (Font titleFont = Ds.Sans(13.5f, true))
            using (Font bannerFont = Ds.Sans(11f, false))
            using (Font cardFont = Ds.Sans(12f, false))
            using (Font cardMono = Ds.Mono(11f))
            {
                TextRenderer.DrawText(g, "Effects Finder Plugin", titleFont,
                    new Rectangle(x, y, w, Ds.S(24)), Ds.TextPrimary,
                    TextFormatFlags.Left | TextFormatFlags.NoPrefix);
                y += Ds.S(24) + Ds.S(4);

                if (_newerInstalled)
                {
                    /* flat field + 1px border (no filled inset — the plugin theme
                       is one field with separators) */
                    using (GraphicsPath p = new GraphicsPath())
                    {
                        Ds.Round(p, new Rectangle(x, y, w, Ds.S(30)), Ds.S(5));
                        using (Pen pen = new Pen(Ds.Border)) { g.DrawPath(pen, p); }
                    }
                    TextRenderer.DrawText(g,
                        "Newer version " + _installedVersion + " is already installed — this will replace it with " + Payload.Version + ".",
                        bannerFont, new Rectangle(x + Ds.S(10), y, w - Ds.S(20), Ds.S(30)),
                        Ds.Warning, TextFormatFlags.VerticalCenter | TextFormatFlags.Left |
                        TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
                    y += Ds.S(30) + Ds.S(4);
                }

                /* state card: flat field + the shell window border (body.shell
                   #app — #303030, radius 5): status line + target path */
                Rectangle card = new Rectangle(x, y, w, Ds.S(60));
                using (GraphicsPath p = new GraphicsPath())
                {
                    Ds.Round(p, card, Ds.S(5));
                    using (Pen pen = new Pen(Ds.ShellBorder)) { g.DrawPath(pen, p); }
                }
                string state;
                Color stateColor;
                if (_installedVersion == null)
                {
                    state = "Not installed";
                    stateColor = Ds.TextSecondary;
                }
                else if (Installer.IsOlder(_installedVersion))
                {
                    state = "Installed: " + _installedVersion + "  —  older than this package (" + Payload.Version + ")";
                    stateColor = Ds.Warning;
                }
                else if (_newerInstalled)
                {
                    state = "Installed: " + _installedVersion + "  —  newer than this package (" + Payload.Version + ")";
                    stateColor = Ds.Warning;
                }
                else
                {
                    state = "Installed: " + _installedVersion + "  —  up to date";
                    stateColor = Ds.Success;
                }
                TextRenderer.DrawText(g, state, cardFont,
                    new Rectangle(card.X + Ds.S(12), card.Y + Ds.S(12),
                        card.Width - Ds.S(24), Ds.S(18)),
                    stateColor, TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
                TextRenderer.DrawText(g, Installer.ExtDir(), cardMono,
                    new Rectangle(card.X + Ds.S(12), card.Y + Ds.S(38),
                        card.Width - Ds.S(24), Ds.S(18)),
                    Ds.TextMuted, TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
            }

            /* the plugin's status separator (.status border-top #333) */
            using (Pen pen = new Pen(Ds.BorderStatus))
            {
                g.DrawLine(pen, 0, _status.Top - Ds.S(6), Width, _status.Top - Ds.S(6));
            }
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.Escape) { Close(); return true; }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        private void RunInstall()
        {
            Installer.KillShellProcesses();
            List<Installer.FileResult> results = Installer.Install();
            int errors = 0;
            foreach (Installer.FileResult r in results)
            {
                if (r.Kind == "error") errors++;
            }
            SetStatus(Installer.Summarize(results) + "  Restart Premiere Pro.",
                errors > 0 ? Ds.Error : Ds.TextSecondary);
            RefreshState();
        }

        private void RunUninstall()
        {
            Installer.KillShellProcesses();
            Installer.Purge = _purgeCheck.Checked;
            Installer.RemoveResult r = Installer.Uninstall();
            if (r.Error != null)
            {
                SetStatus("ERROR: " + r.Error, Ds.Error);
            }
            else if (r.Removed)
            {
                SetStatus(r.DataRemoved
                    ? "Plugin removed.  User data removed."
                    : "Plugin removed.  User data kept: " + Installer.DataDir(),
                    Ds.TextSecondary);
            }
            else
            {
                SetStatus("The plugin was not installed.", Ds.TextSecondary);
            }
            RefreshState();
        }

        private void SetStatus(string text, Color color)
        {
            _status.Text = text;
            _status.ForeColor = color;
        }
    }

    /* Version.TryParse wrapper — unparsable strings order as "oldest". */
    internal static class VersionExt
    {
        public static Version ParseSafe(string s)
        {
            Version v;
            if (!Version.TryParse(s, out v)) return new Version(0, 0);
            return v;
        }
    }
}
