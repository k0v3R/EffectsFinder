// EffectsFinder — standalone installer of the command pack (Windows, .NET Framework 4.x).
//
// Why: commands (.jsx) must be updatable without reinstalling the plugin. This exe
// embeds the pack (base64, byte-exact with BOM) and installs it into the per-user
// folder %APPDATA%\EffectsFinder\commands — the only writable location that is safe
// over a signed ZXP install (the extension folder must never be written to). A user
// file with the same name overrides the built-in command (EF_collectCommands in
// jsx\ppro.jsx dedupes by name), so the list never duplicates; commands are re-read
// on every window open — no Premiere restart is needed.
//
// Build: scripts\build-commands-installer.ps1 (csc.exe + a generated payload file
// with the embedded .jsx pack; this source alone does not compile).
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
//
// Usage:  double-click — GUI
//         EffectsFinder-Commands-<ver>.exe --install            console install
//         EffectsFinder-Commands-<ver>.exe --uninstall          console remove
//         --data <folder>   install into a custom data folder (testing/support)

using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

/* Win32 version metadata (exe Properties → Details): the creator/company is
   "Effects Finder" and the file version is 1.0.0.1 — file metadata only,
   never shown in the UI, CLI or the filename (the no-version rule). */
[assembly: AssemblyCompany("Effects Finder")]
[assembly: AssemblyProduct("Effects Finder")]
/* NB: the title uses an ASCII hyphen — csc mangles the em-dash in the
   VERSIONINFO resource it auto-generates. */
[assembly: AssemblyTitle("Effects Finder - Command Pack")]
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
            bool help = false;
            string dataDir = null;

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i].ToLowerInvariant();
                if (a == "--install") { cli = true; uninstall = false; }
                else if (a == "--uninstall") { cli = true; uninstall = true; }
                else if (a == "--help" || a == "-h" || a == "/?") { cli = true; help = true; }
                else if (a == "--data" && i + 1 < args.Length) { dataDir = args[i + 1]; i++; }
                else
                {
                    Console.Error.WriteLine("Unknown argument: " + args[i]);
                    return 2;
                }
            }

            Installer.DataDirOverride = dataDir;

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
                Application.Run(new InstallerForm());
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
                    MessageBox.Show(ex.Message, "Effects Finder — Commands",
                        MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                return 1;
            }
        }

        private static void PrintUsage()
        {
            Console.WriteLine("EffectsFinder Commands — command-pack installer");
            Console.WriteLine();
            Console.WriteLine("Usage:");
            Console.WriteLine("  " + Path.GetFileName(Application.ExecutablePath) + "                 window (double-click)");
            Console.WriteLine("  ... --install              install the pack (console)");
            Console.WriteLine("  ... --uninstall            remove the pack files (console)");
            Console.WriteLine("  ... --data <folder>        target data folder instead of %APPDATA%\\EffectsFinder");
            Console.WriteLine();
            Console.WriteLine("Install target: " + Installer.CommandsDir());
            Console.WriteLine("No Premiere restart needed — commands are re-read on every window open.");
        }

        /* Console output colored with the design-system status colors (nearest
           Consolepalette equivalents — the OEM console has no #22C55E). */
        private static void WriteColor(string text, ConsoleColor color)
        {
            ConsoleColor old = Console.ForegroundColor;
            try { Console.ForegroundColor = color; Console.WriteLine(text); }
            finally { Console.ForegroundColor = old; }
        }

        private static int RunConsole(bool uninstall)
        {
            Console.WriteLine("Effects Finder — command pack");
            Console.WriteLine("Folder: " + Installer.CommandsDir());
            Console.WriteLine();

            List<string> roots = Installer.FindPluginRoots();
            if (roots.Count == 0)
            {
                WriteColor("WARNING: the Effects Finder plugin was not found — the commands will only work after the plugin is installed.",
                    ConsoleColor.Yellow);
            }
            else
            {
                Console.WriteLine("Plugin found: " + roots[0]);
            }
            Console.WriteLine();

            List<Installer.FileResult> results = uninstall
                ? Installer.Uninstall(Payload.Files)
                : Installer.Install(Payload.Files);

            int errors = 0;
            foreach (Installer.FileResult r in results)
            {
                string line = "  " + r.Name + " — " + r.StatusText + r.NoteSuffix;
                if (r.Kind == "error") { WriteColor(line, ConsoleColor.Red); errors++; }
                else if (r.Kind == "unchanged" || r.Kind == "absent") { WriteColor(line, ConsoleColor.DarkGray); }
                else { WriteColor(line, ConsoleColor.Green); }
            }
            Console.WriteLine();
            Console.WriteLine("Done. " + (uninstall ? "Removal finished" : "Install finished") +
                (errors > 0 ? " (errors: " + errors + ")" : " (no errors)") + ".");
            return errors > 0 ? 1 : 0;
        }
    }

    /* One embedded command file. Instances live in the generated Payload class. */
    internal sealed class CommandFile
    {
        public readonly string Name;    /* file name with the .jsx extension */
        public readonly string Desc;    /* first // line — shown in the UI list */
        public readonly string Base64;  /* exact file bytes (BOM included) */

        private byte[] _bytes;

        public CommandFile(string name, string desc, string base64)
        {
            Name = name;
            Desc = desc;
            Base64 = base64;
        }

        /* Command name as the plugin UI shows it — the extension is stripped
           (same as the .replace(/\.jsx$/i, '') in EF_collectCommands). */
        public string DisplayName
        {
            get
            {
                string n = Name;
                if (n.EndsWith(".jsx", StringComparison.OrdinalIgnoreCase))
                {
                    n = n.Substring(0, n.Length - 4);
                }
                return n;
            }
        }

        public byte[] GetBytes()
        {
            if (_bytes == null) _bytes = Convert.FromBase64String(Base64);
            return _bytes;
        }
    }

    internal static class Installer
    {
        /* Set from --data; null = %APPDATA%\EffectsFinder. */
        internal static string DataDirOverride;

        internal static string DataDir()
        {
            if (!string.IsNullOrEmpty(DataDirOverride)) return DataDirOverride;
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "EffectsFinder");
        }

        internal static string CommandsDir()
        {
            return Path.Combine(DataDir(), "commands");
        }

        /* The same roots + marker EF_extFolder() probes in jsx\ppro.jsx. */
        internal static List<string> FindPluginRoots()
        {
            List<string> roots = new List<string>();
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string[] candidates = new string[] {
                Path.Combine(appData, @"Adobe\CEP\extensions\com.effectsfinder"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonProgramFiles),
                    @"Adobe\CEP\extensions\com.effectsfinder"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonProgramFilesX86),
                    @"Adobe\CEP\extensions\com.effectsfinder")
            };
            foreach (string root in candidates)
            {
                if (File.Exists(Path.Combine(root, @"jsx\ppro.jsx"))) roots.Add(root);
            }
            return roots;
        }

        internal sealed class FileResult
        {
            public readonly string Name;
            public readonly string Kind;   /* installed|updated|unchanged|removed|absent|error */
            public readonly string Note;   /* backup folder for "updated", message for "error" */

            public FileResult(string name, string kind, string note)
            {
                Name = name;
                Kind = kind;
                Note = note == null ? "" : note;
            }

            public string StatusText
            {
                get
                {
                    switch (Kind)
                    {
                        case "installed": return "installed";
                        case "updated": return "updated";
                        case "unchanged": return "unchanged";
                        case "removed": return "removed";
                        case "absent": return "not found";
                        default: return "ERROR" + (Note.Length > 0 ? ": " + Note : "");
                    }
                }
            }

            /* Parenthesized note for report lines ("(backup: …)"). */
            public string NoteSuffix
            {
                get
                {
                    if (Kind == "updated" && Note.Length > 0) return "  (backup: " + Note + ")";
                    return "";
                }
            }
        }

        /*
         * Install the given files into the user commands folder. An existing file with
         * different bytes is backed up to commands-backup\<stamp> before being replaced —
         * the user's own edits must never be lost. Identical files are left untouched.
         */
        internal static List<FileResult> Install(IEnumerable<CommandFile> files)
        {
            string dir = CommandsDir();
            Directory.CreateDirectory(dir);

            string backupDir = null;
            List<FileResult> results = new List<FileResult>();
            foreach (CommandFile f in files)
            {
                string target = Path.Combine(dir, f.Name);
                try
                {
                    if (File.Exists(target))
                    {
                        if (SameBytes(File.ReadAllBytes(target), f.GetBytes()))
                        {
                            results.Add(new FileResult(f.Name, "unchanged", null));
                            continue;
                        }
                        if (backupDir == null)
                        {
                            backupDir = Path.Combine(DataDir(), "commands-backup",
                                DateTime.Now.ToString("yyyy-MM-dd HH.mm.ss"));
                            Directory.CreateDirectory(backupDir);
                        }
                        File.Copy(target, Path.Combine(backupDir, f.Name), true);
                        File.WriteAllBytes(target, f.GetBytes());
                        results.Add(new FileResult(f.Name, "updated",
                            "commands-backup\\" + Path.GetFileName(backupDir)));
                    }
                    else
                    {
                        File.WriteAllBytes(target, f.GetBytes());
                        results.Add(new FileResult(f.Name, "installed", null));
                    }
                }
                catch (Exception ex)
                {
                    results.Add(new FileResult(f.Name, "error", ex.Message));
                }
            }
            return results;
        }

        /* Remove only the pack's own file names from the user commands folder. */
        internal static List<FileResult> Uninstall(IEnumerable<CommandFile> files)
        {
            string dir = CommandsDir();
            List<FileResult> results = new List<FileResult>();
            foreach (CommandFile f in files)
            {
                string target = Path.Combine(dir, f.Name);
                try
                {
                    if (File.Exists(target))
                    {
                        File.Delete(target);
                        results.Add(new FileResult(f.Name, "removed", null));
                    }
                    else
                    {
                        results.Add(new FileResult(f.Name, "absent", null));
                    }
                }
                catch (Exception ex)
                {
                    results.Add(new FileResult(f.Name, "error", ex.Message));
                }
            }
            return results;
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

        /* Fonts are immutable and handed out everywhere — paint loops included —
           so they are cached by (family, size, style) and shared. Callers must
           NOT dispose what Sans/Mono return: disposing a cache entry poisons
           every later call (DrawText/MeasureText throw on a disposed Font).
           Sharing stays safe through Control.Font too: WinForms never disposes
           a font assigned to a control. */
        private static readonly Dictionary<string, Font> FontCache =
            new Dictionary<string, Font>();

        private static Font CachedFont(string key, FontFamily family, float px, bool bold)
        {
            Font f;
            if (!FontCache.TryGetValue(key, out f))
            {
                /* px (96dpi) → pt, so WinForms scales text with the DPI-aware manifest. */
                f = new Font(family, px * 0.75f, bold ? FontStyle.Bold : FontStyle.Regular);
                FontCache[key] = f;
            }
            return f;
        }

        internal static Font Sans(float px, bool bold)
        {
            return CachedFont("s" + (int)Math.Round(px * 100) + (bold ? "b" : "r"),
                SansFamily, px, bold);
        }

        internal static Font Mono(float px)
        {
            return CachedFont("m" + (int)Math.Round(px * 100) + "r", MonoFamily, px, false);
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
         * App mark: dark rounded square with the command-mode backslash (the `\`
         * lead glyph from the search bar, see promo\assets\cmd4.png). Drawn as a
         * vector at any size — the exe icon is generated by the same recipe at
         * build time (scripts\build-commands-installer.ps1).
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
            using (Pen pen = new Pen(ColorTranslator.FromHtml("#B4B4B4"),
                Math.Max(1.6f, r.Width * 0.11f)))
            {
                pen.StartCap = LineCap.Round;
                pen.EndCap = LineCap.Round;
                g.DrawLine(pen,
                    r.X + r.Width * 0.31f, r.Y + r.Height * 0.31f,
                    r.X + r.Width * 0.69f, r.Y + r.Height * 0.69f);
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
     * Command list — rows directly on the field (the plugin list has no card,
     * css\style.css .list), 64px rows: 18px checkbox, name 12.5px text + a
     * two-line description 11px dim (word-wrapped, ellipsis on the second line).
     * Hover is the only highlight (gray --row-hover) — no blue selection, no
     * persistent post-click fill (user requests 2026-11-12). Arrows + Space
     * work from the keyboard.
     */
    internal sealed class DsCheckList : Control
    {
        private sealed class Row
        {
            public readonly CommandFile File;
            public bool Checked = true;
            public bool Expanded;
            public bool HasOverflow;   /* desc needs more than the 2-line clamp */
            public int FullDescH;      /* wrapped desc height at the display width */

            public Row(CommandFile file) { File = file; }
        }

        private readonly List<Row> _rows = new List<Row>();
        private readonly List<int> _tops = new List<int>();
        private int _hover = -1;
        private bool _hoverChevron;
        private int _focusIndex = -1;
        private int _scroll;
        private int _measuredW = -1;
        private int _clampH = -1;       /* exactly two rendered desc lines */

        public DsCheckList()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw |
                ControlStyles.Selectable, true);
            Cursor = Cursors.Hand;
            TabStop = true;
        }

        public void AddRange(IEnumerable<CommandFile> files)
        {
            foreach (CommandFile f in files) _rows.Add(new Row(f));
            Invalidate();
        }

        public List<CommandFile> SelectedFiles()
        {
            List<CommandFile> sel = new List<CommandFile>();
            foreach (Row r in _rows)
            {
                if (r.Checked) sel.Add(r.File);
            }
            return sel;
        }

        /* Geometry (logical px go through Ds.S). */
        private int CardPad { get { return Ds.S(12); } }
        private int NameTop { get { return Ds.S(7); } }
        private int DescTop { get { return Ds.S(26); } }
        private int RowHCollapsed { get { return Ds.S(64); } }
        private int ChevBox { get { return Ds.S(13); } }   /* small mark, bottom-right corner */
        /* Full-height hit strip along the right edge: 7px margin + 13px glyph
           + 7px margin (user request 2026-11-12: equal 7px on both sides). */
        private int ChevHit { get { return Ds.S(27); } }
        private int TextX { get { return CardPad + Ds.S(8) + Ds.S(18) + Ds.S(8); } }

        /* Horizontal space the bottom-right chevron takes from the text. */
        private int ChevReserve()
        {
            return ChevBox + Ds.S(10);
        }

        private int RowH(Row r)
        {
            return r.Expanded && r.HasOverflow ? DescTop + r.FullDescH + Ds.S(10) : RowHCollapsed;
        }

        /* Measure descs once per width, then stack the row offsets. MeasureText
           can render a line taller than it reports, so the expanded height is
           rounded UP to whole lines + a small pad — a clipped half-line fragment
           must never be visible. */
        private void EnsureLayout()
        {
            int fullTextW = Width - CardPad * 2 - TextX - Ds.S(8);
            int chevTextW = fullTextW - ChevReserve();
            if (_measuredW != fullTextW)
            {
                /* shared cached font from Ds — never dispose it here */
                Font f = Ds.Sans(11f, false);
                /* True DrawText line advance, measured with the same engine
                   that renders (Font.Height can differ — a fixed clamp once
                   let a clipped 3rd line peek through). */
                Size l1 = TextRenderer.MeasureText("Ag", f,
                    new Size(int.MaxValue / 2, int.MaxValue / 2), TextFormatFlags.NoPrefix);
                Size l2 = TextRenderer.MeasureText("Ag\nAg", f,
                    new Size(int.MaxValue / 2, int.MaxValue / 2), TextFormatFlags.NoPrefix);
                int lineH = l2.Height - l1.Height;
                if (lineH < Ds.S(8)) lineH = Ds.S(8);
                /* exactly two line boxes: line 2 renders in full, line 3
                   starts at the rect bottom and gets zero visible pixels */
                _clampH = lineH * 2;
                foreach (Row r in _rows)
                {
                    r.HasOverflow = false;
                    r.FullDescH = 0;
                    if (r.File.Desc.Length == 0) continue;
                    Size full = TextRenderer.MeasureText(r.File.Desc, f,
                        new Size(Math.Max(40, fullTextW - Ds.S(2)), 100000),
                        TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix);
                    if (full.Height > _clampH)
                    {
                        r.HasOverflow = true;
                        Size clipped = TextRenderer.MeasureText(r.File.Desc, f,
                            new Size(Math.Max(40, chevTextW - Ds.S(2)), 100000),
                            TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix);
                        int lines = (int)Math.Ceiling(clipped.Height / (float)lineH);
                        r.FullDescH = lines * lineH + Ds.S(2);
                    }
                }
                _measuredW = fullTextW;
            }
            _tops.Clear();
            int y = CardPad;
            foreach (Row r in _rows)
            {
                _tops.Add(y);
                y += RowH(r);
            }
        }

        /* Full content height — the form grows/shrinks the window for it. */
        public int ContentHeight
        {
            get
            {
                EnsureLayout();
                if (_rows.Count == 0) return CardPad * 2;
                return _tops[_rows.Count - 1] + RowH(_rows[_rows.Count - 1]) + CardPad;
            }
        }

        private int MaxScroll { get { return Math.Max(0, ContentHeight - Height); } }

        private void ClampScroll()
        {
            int m = MaxScroll;
            if (_scroll > m) _scroll = m;
            if (_scroll < 0) _scroll = 0;
        }

        /* Keep the expanded row fully visible (after a window-capped relayout). */
        public void RevealExpanded()
        {
            EnsureLayout();
            for (int i = 0; i < _rows.Count; i++)
            {
                if (!_rows[i].Expanded) continue;
                int top = _tops[i];
                int bottom = top + RowH(_rows[i]);
                if (top < _scroll) _scroll = top;
                else if (bottom > _scroll + Height) _scroll = bottom - Height;
            }
            ClampScroll();
        }

        internal bool HandleWheel(int delta)
        {
            if (MaxScroll <= 0) return false;
            int lines = SystemInformation.MouseWheelScrollLines;
            if (lines <= 0) lines = 3;
            _scroll -= (delta / 120) * lines * Ds.S(16);
            ClampScroll();
            Invalidate();
            return true;
        }

        private Rectangle RowRect(int i)
        {
            return new Rectangle(CardPad, _tops[i] - _scroll, Width - CardPad * 2, RowH(_rows[i]));
        }

        private int RowAt(int y)
        {
            EnsureLayout();
            int yy = y + _scroll;
            for (int i = 0; i < _rows.Count; i++)
            {
                if (yy >= _tops[i] && yy < _tops[i] + RowH(_rows[i])) return i;
            }
            return -1;
        }

        /* Full-height strip along the right edge — the hover/click zone for
           expand/collapse (the whole strip lights up on hover); inset 8px,
           mirroring the checkbox margin on the left. */
        private Rectangle ChevHitRect(Rectangle row)
        {
            return new Rectangle(row.Right - Ds.S(8) - ChevHit,
                row.Y + Ds.S(2), ChevHit, row.Height - Ds.S(4));
        }

        /* The 13px glyph at the bottom of the strip, centered — 7px hit margin
           on both sides. */
        private Rectangle ChevRect(Rectangle row)
        {
            Rectangle h = ChevHitRect(row);
            return new Rectangle(h.Left + (h.Width - ChevBox) / 2,
                row.Bottom - Ds.S(5) - ChevBox, ChevBox, ChevBox);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Parent != null ? Parent.BackColor : Ds.BgPrimary);

            /* no card — the rows sit directly on the field, like the plugin list */

            EnsureLayout();
            for (int i = 0; i < _rows.Count; i++)
            {
                Row r = _rows[i];
                Rectangle row = RowRect(i);
                if (row.Bottom < 0 || row.Top > Height) continue;

                /* hover is the ONLY highlight: it resets when the mouse leaves
                   the row — a clicked row does not keep the fill (user request
                   2026-11-12) */
                bool hot = i == _hover;
                if (hot)
                {
                    using (GraphicsPath p = new GraphicsPath())
                    {
                        Ds.Round(p, row, Ds.S(3));
                        using (SolidBrush b = new SolidBrush(Ds.BgTile)) { g.FillPath(b, p); }
                    }
                }

                /* checkbox: 18px rounded square, aligned with the name line;
                   checked = ink fill + dark check */
                int cb = Ds.S(18);
                Rectangle box = new Rectangle(row.X + Ds.S(8), row.Y + NameTop, cb, cb);
                using (GraphicsPath p = new GraphicsPath())
                {
                    Ds.Round(p, box, Ds.S(4));
                    if (r.Checked)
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
                        using (Pen pen = new Pen(Ds.IconRest, 1.5f * Ds.Scale)) { g.DrawPath(pen, p); }
                    }
                }

                /* name + description; overflowing rows reserve the chevron zone */
                int chevReserve = r.HasOverflow ? ChevReserve() : 0;
                int textW = row.Right - Ds.S(8) - TextX - chevReserve;
                Rectangle nameRect = new Rectangle(TextX, row.Y + NameTop, textW, Ds.S(18));
                TextRenderer.DrawText(g, r.File.DisplayName, Ds.Sans(12.5f, false),
                    nameRect, Ds.TextPrimary,
                    TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
                if (r.File.Desc.Length > 0)
                {
                    bool open = r.Expanded && r.HasOverflow;
                    Rectangle descRect = new Rectangle(TextX, row.Y + DescTop, textW,
                        open ? r.FullDescH : _clampH);
                    TextFormatFlags flags = TextFormatFlags.Left | TextFormatFlags.NoPrefix |
                        TextFormatFlags.WordBreak;
                    if (!open) flags |= TextFormatFlags.EndEllipsis;
                    TextRenderer.DrawText(g, r.File.Desc, Ds.Sans(11f, false),
                        descRect, Ds.TextSecondary, flags);
                }

                /* chevron button (bottom-right corner) on overflowing rows:
                   down = expand, up = collapse; hover lights the whole hit zone */
                if (r.HasOverflow)
                {
                    Rectangle hit = ChevHitRect(row);
                    Rectangle chev = ChevRect(row);
                    bool chevHot = i == _hover && _hoverChevron;
                    if (chevHot)
                    {
                        using (GraphicsPath p = new GraphicsPath())
                        {
                            Ds.Round(p, hit, hit.Width / 2);
                            using (SolidBrush b = new SolidBrush(Ds.BgTile)) { g.FillPath(b, p); }
                        }
                    }
                    using (Pen pen = new Pen(chevHot ? Ds.IconHover : Ds.IconRest, 1.6f * Ds.Scale))
                    {
                        pen.StartCap = LineCap.Round;
                        pen.EndCap = LineCap.Round;
                        pen.LineJoin = LineJoin.Round;
                        float s = chev.Width;
                        PointF c = new PointF(chev.Left + s / 2f, chev.Top + s / 2f);
                        float dx = s * 0.22f, dy = s * 0.14f;
                        PointF[] pts = r.Expanded
                            ? new PointF[] {
                                new PointF(c.X - dx, c.Y + dy), new PointF(c.X, c.Y - dy), new PointF(c.X + dx, c.Y + dy) }
                            : new PointF[] {
                                new PointF(c.X - dx, c.Y - dy), new PointF(c.X, c.Y + dy), new PointF(c.X + dx, c.Y - dy) };
                        g.DrawLines(pen, pts);
                    }
                }
            }

            /* thin scroll indicator when the list is capped by the window
               (plugin scrollbar thumb #3c3c40) */
            if (MaxScroll > 0)
            {
                int trackH = Height - CardPad * 2;
                int thumbH = Math.Max(Ds.S(24), trackH * Height / ContentHeight);
                int thumbY = CardPad + (trackH - thumbH) * _scroll / MaxScroll;
                using (SolidBrush b = new SolidBrush(Ds.BgTileHover))
                {
                    g.FillRectangle(b, Width - Ds.S(6), thumbY, Ds.S(3), thumbH);
                }
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            int h = RowAt(e.Location.Y);
            bool chev = h >= 0 && _rows[h].HasOverflow && ChevHitRect(RowRect(h)).Contains(e.Location);
            if (h != _hover || chev != _hoverChevron) { _hover = h; _hoverChevron = chev; Invalidate(); }
            base.OnMouseMove(e);
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            if (_hover != -1 || _hoverChevron) { _hover = -1; _hoverChevron = false; Invalidate(); }
            base.OnMouseLeave(e);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            Focus();
            int i = RowAt(e.Location.Y);
            if (i >= 0)
            {
                _focusIndex = i;
                Row r = _rows[i];
                if (r.HasOverflow && ChevHitRect(RowRect(i)).Contains(e.Location))
                {
                    ToggleExpand(i);
                    return;
                }
                r.Checked = !r.Checked;
                Invalidate();
            }
            base.OnMouseDown(e);
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            HandleWheel(e.Delta);
            base.OnMouseWheel(e);
        }

        protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
        protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }

        private void ToggleExpand(int i)
        {
            _rows[i].Expanded = !_rows[i].Expanded;
            /* the window never re-fits — the list scrolls internally instead */
            EnsureLayout();
            RevealExpanded();
            Invalidate();
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            if (_rows.Count == 0) { base.OnKeyDown(e); return; }
            if (e.KeyCode == Keys.Down || e.KeyCode == Keys.Right)
            {
                _focusIndex = _focusIndex < 0 ? 0 : Math.Min(_focusIndex + 1, _rows.Count - 1);
                Invalidate();
                e.Handled = true;
            }
            else if (e.KeyCode == Keys.Up || e.KeyCode == Keys.Left)
            {
                _focusIndex = _focusIndex < 0 ? _rows.Count - 1 : Math.Max(_focusIndex - 1, 0);
                Invalidate();
                e.Handled = true;
            }
            else if (e.KeyCode == Keys.Space && _focusIndex >= 0)
            {
                _rows[_focusIndex].Checked = !_rows[_focusIndex].Checked;
                Invalidate();
                e.Handled = true;
            }
            else if (e.KeyCode == Keys.Enter && _focusIndex >= 0 && _rows[_focusIndex].HasOverflow)
            {
                ToggleExpand(_focusIndex);
                e.Handled = true;
            }
            base.OnKeyDown(e);
        }

        protected override bool IsInputKey(Keys keyData)
        {
            if (keyData == Keys.Down || keyData == Keys.Up || keyData == Keys.Space ||
                keyData == Keys.Enter) return true;
            return base.IsInputKey(keyData);
        }
    }

    /* GUI: dark design-system window — check the commands, run, see a status line. */
    internal sealed class InstallerForm : Form
    {
        private TitleBar _title;
        private DsCheckList _list;
        private Label _status;
        private DsButton _installBtn;
        private DsButton _uninstallBtn;
        private DsButton _closeBtn;
        private bool _pluginMissing;

        public InstallerForm()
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

            _pluginMissing = Installer.FindPluginRoots().Count == 0;

            _title = new TitleBar();
            _title.Text = "Effects Finder — Command Pack";
            _title.CloseClicked += delegate { Close(); };
            Controls.Add(_title);

            _list = new DsCheckList();
            _list.AddRange(Payload.Files);
            Controls.Add(_list);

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
            _installBtn.Click += delegate { Run(false); };
            Controls.Add(_installBtn);

            /* red like the plugin installer's Uninstall — the one palette
               exception; it still uninstalls the CHECKED commands */
            _uninstallBtn = new DsButton("Uninstall", DsButton.Variant.Danger);
            _uninstallBtn.Click += delegate { Run(true); };
            Controls.Add(_uninstallBtn);

            _closeBtn = new DsButton("Close", DsButton.Variant.Ghost);
            _closeBtn.Click += delegate { Close(); };
            Controls.Add(_closeBtn);

            Relayout();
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
            _list.Focus();
            base.OnShown(e);
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            _list.HandleWheel(e.Delta);
            base.OnMouseWheel(e);
        }

        /* Manual layout, re-run on every expand/collapse: the window grows for
           the expanded row, capped at the work area — the list then scrolls.
           Header heights here MUST stay in sync with OnPaint (title row 24 + 4,
           banner 30 + 4, path 18 + 18). */
        private void Relayout()
        {
            int w = Ds.S(520);
            int x = Ds.S(24);

            _title.Bounds = new Rectangle(0, 0, w, Ds.S(46));
            int y = Ds.S(46) + Ds.S(20);
            y += Ds.S(24) + Ds.S(4);                     /* header title row */
            if (_pluginMissing) y += Ds.S(30) + Ds.S(4); /* warning banner */
            y += Ds.S(18) + Ds.S(18);                    /* target path row + gap */

            /* status row + buttons block below the list (gaps included) */
            int belowH = Ds.S(12) + Ds.S(18) + Ds.S(12) + Ds.S(32) + Ds.S(24);

            int listH = _list.ContentHeight;
            int wanted = y + listH + belowH;
            Rectangle wa = Screen.FromControl(this).WorkingArea;
            int maxH = wa.Height - Ds.S(48);
            if (wanted > maxH)
            {
                wanted = maxH;
                listH = Math.Max(RowHeightMin(), wanted - y - belowH);
            }

            _list.Bounds = new Rectangle(x, y, w - x * 2, listH);
            y = _list.Bottom + Ds.S(12);

            _status.SetBounds(x, y, w - x * 2, Ds.S(18));
            y = _status.Bottom + Ds.S(12);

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

            ClientSize = new Size(w, wanted);
            _list.RevealExpanded();
        }

        /* Two collapsed rows is the smallest usable list. */
        private static int RowHeightMin()
        {
            return Ds.S(12) * 2 + Ds.S(64) * 2;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            int x = Ds.S(24);
            int w = ClientSize.Width - x * 2;

            /* header block sits between the title bar and the list — painted here
               because it is static text (cheaper than three more labels) */
            int y = Ds.S(46) + Ds.S(20);
            /* shared cached fonts from Ds — never dispose them here */
            Font titleFont = Ds.Sans(13.5f, true);
            Font bannerFont = Ds.Sans(11f, false);
            Font pathFont = Ds.Mono(11f);

            TextRenderer.DrawText(g, "Command Pack", titleFont,
                new Rectangle(x, y, w, Ds.S(24)), Ds.TextPrimary,
                TextFormatFlags.Left | TextFormatFlags.NoPrefix);
            y += Ds.S(24) + Ds.S(4);

            if (_pluginMissing)
            {
                /* flat field + 1px border (no filled inset — the plugin theme
                   is one field with separators) */
                using (GraphicsPath p = new GraphicsPath())
                {
                    Ds.Round(p, new Rectangle(x, y, w, Ds.S(30)), Ds.S(5));
                    using (Pen pen = new Pen(Ds.Border)) { g.DrawPath(pen, p); }
                }
                TextRenderer.DrawText(g,
                    "The Effects Finder plugin was not found — the commands will only work after the plugin is installed.",
                    bannerFont, new Rectangle(x + Ds.S(10), y, w - Ds.S(20), Ds.S(30)),
                    Ds.Warning, TextFormatFlags.VerticalCenter | TextFormatFlags.Left |
                    TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
                y += Ds.S(30) + Ds.S(4);
            }
            TextRenderer.DrawText(g, Installer.CommandsDir(), pathFont,
                new Rectangle(x, y, w, Ds.S(18)), Ds.TextMuted,
                TextFormatFlags.Left | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);

            /* the plugin's separators: a line above the list (.list border-top)
               and above the status line (.status border-top) */
            using (Pen pen = new Pen(Ds.Border))
            {
                g.DrawLine(pen, 0, _list.Top - Ds.S(8), Width, _list.Top - Ds.S(8));
            }
            using (Pen pen = new Pen(Ds.BorderStatus))
            {
                g.DrawLine(pen, 0, _status.Top - Ds.S(6), Width, _status.Top - Ds.S(6));
            }

            base.OnPaint(e);
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.Escape) { Close(); return true; }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        private void Run(bool uninstall)
        {
            List<CommandFile> sel = _list.SelectedFiles();
            if (sel.Count == 0)
            {
                SetStatus("Check at least one command (click a row or press Space).", Ds.Warning);
                return;
            }

            List<Installer.FileResult> results = uninstall
                ? Installer.Uninstall(sel)
                : Installer.Install(sel);

            int installed = 0, updated = 0, unchanged = 0, removed = 0, absent = 0, errors = 0;
            foreach (Installer.FileResult r in results)
            {
                switch (r.Kind)
                {
                    case "installed": installed++; break;
                    case "updated": updated++; break;
                    case "removed": removed++; break;
                    case "unchanged": unchanged++; break;
                    case "absent": absent++; break;
                    default: errors++; break;
                }
            }

            string summary = uninstall
                ? "Removed " + removed + ", not found " + absent
                : "Installed " + installed + ", updated " + updated + ", unchanged " + unchanged;
            if (errors > 0) summary += ", " + errors + " errors";
            SetStatus(summary + ".  No Premiere restart needed.",
                errors > 0 ? Ds.Error : Ds.TextSecondary);
        }

        private void SetStatus(string text, Color color)
        {
            _status.Text = text;
            _status.ForeColor = color;
        }
    }
}
