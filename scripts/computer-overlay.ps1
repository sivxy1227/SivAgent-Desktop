param(
  [Parameter(Mandatory = $true)][string]$StatePath,
  [Parameter(Mandatory = $true)][string]$PidPath,
  [Parameter(Mandatory = $true)][string]$ErrorPath,
  [Parameter(Mandatory = $true)][ValidatePattern('^[A-Za-z0-9-]+$')][string]$SessionToken,
  [ValidateRange(0, 2147483647)][int]$OwnerPid = 0,
  [ValidateRange(1, 1440)][int]$LeaseMinutes = 15
)

$ErrorActionPreference = 'Stop'

try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing

  $source = @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public sealed class SivAgentOverlayForm : Form
{
    private readonly bool _showHeader;
    private readonly string _errorPath;
    private Bitmap _buffer;
    private Graphics _bufferGraphics;
    private float _phase;
    private bool _pushFailureReported;

    private const int WS_EX_TRANSPARENT = 0x00000020;
    private const int WS_EX_LAYERED = 0x00080000;
    private const int WS_EX_TOOLWINDOW = 0x00000080;
    private const int WS_EX_NOACTIVATE = 0x08000000;
    private const int ULW_ALPHA = 0x00000002;
    private const byte AC_SRC_OVER = 0x00;
    private const byte AC_SRC_ALPHA = 0x01;

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct BlendFunction
    {
        public byte BlendOp;
        public byte BlendFlags;
        public byte SourceConstantAlpha;
        public byte AlphaFormat;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct LayerSize { public int Width; public int Height; }

    [StructLayout(LayoutKind.Sequential)]
    private struct LayerPoint { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct BitmapInfoHeader
    {
        public uint Size;
        public int Width;
        public int Height;
        public ushort Planes;
        public ushort BitCount;
        public uint Compression;
        public uint SizeImage;
        public int XPelsPerMeter;
        public int YPelsPerMeter;
        public uint ColorsUsed;
        public uint ColorsImportant;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BitmapInfo
    {
        public BitmapInfoHeader Header;
        public uint Colors;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UpdateLayeredWindow(IntPtr handle, IntPtr screenDc, ref LayerPoint destination,
        ref LayerSize size, IntPtr memoryDc, ref LayerPoint source, int colorKey, ref BlendFunction blend, int flags);
    [DllImport("gdi32.dll")] private static extern IntPtr CreateCompatibleDC(IntPtr hdc);
    [DllImport("gdi32.dll")] private static extern IntPtr CreateDIBSection(IntPtr hdc, ref BitmapInfo info, uint usage, out IntPtr bits, IntPtr section, uint offset);
    [DllImport("gdi32.dll")] private static extern IntPtr SelectObject(IntPtr hdc, IntPtr objectHandle);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr objectHandle);
    [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr hdc);
    [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr handle);
    [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr handle, IntPtr hdc);

    public SivAgentOverlayForm(Rectangle bounds, bool showHeader, string errorPath)
    {
        _showHeader = showHeader;
        _errorPath = errorPath;
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint |
                 ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        Bounds = bounds;
        TopMost = true;
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    protected override CreateParams CreateParams
    {
        get
        {
            // A per-pixel alpha layered window keeps the desktop visible through
            // the glow; the other bits make it click-through and unfocusable.
            CreateParams cp = base.CreateParams;
            cp.ExStyle |= WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
            return cp;
        }
    }

    // The layered surface is pushed with UpdateLayeredWindow, so WM_PAINT must not
    // paint an opaque background over it.
    protected override void OnPaintBackground(PaintEventArgs e) { }
    protected override void OnPaint(PaintEventArgs e) { }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            if (_bufferGraphics != null) { _bufferGraphics.Dispose(); _bufferGraphics = null; }
            if (_buffer != null) { _buffer.Dispose(); _buffer = null; }
        }
        base.Dispose(disposing);
    }

    public void Advance(float phase)
    {
        _phase = phase;
        if (!IsHandleCreated || Width <= 0 || Height <= 0) return;
        Render();
    }

    private void Render()
    {
        if (_buffer == null || _buffer.Width != Width || _buffer.Height != Height)
        {
            if (_bufferGraphics != null) _bufferGraphics.Dispose();
            if (_buffer != null) _buffer.Dispose();
            _buffer = new Bitmap(Width, Height, PixelFormat.Format32bppArgb);
            _bufferGraphics = Graphics.FromImage(_buffer);
        }

        Graphics g = _bufferGraphics;
        g.Clear(Color.Transparent);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.CompositingQuality = CompositingQuality.HighQuality;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;

        DrawScreenFrame(g);
        if (_showHeader) DrawHeader(g);

        Premultiply(_buffer);
        PushToScreen(_buffer);
    }

    // UpdateLayeredWindow with AC_SRC_ALPHA expects premultiplied pixels.
    private static void Premultiply(Bitmap bitmap)
    {
        BitmapData data = bitmap.LockBits(new Rectangle(0, 0, bitmap.Width, bitmap.Height),
            ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
        try
        {
            int length = Math.Abs(data.Stride) * bitmap.Height;
            byte[] pixels = new byte[length];
            Marshal.Copy(data.Scan0, pixels, 0, length);
            for (int index = 0; index < length; index += 4)
            {
                int alpha = pixels[index + 3];
                if (alpha >= 255) continue;
                if (alpha == 0)
                {
                    pixels[index] = 0;
                    pixels[index + 1] = 0;
                    pixels[index + 2] = 0;
                    continue;
                }
                pixels[index] = (byte)(pixels[index] * alpha / 255);
                pixels[index + 1] = (byte)(pixels[index + 1] * alpha / 255);
                pixels[index + 2] = (byte)(pixels[index + 2] * alpha / 255);
            }
            Marshal.Copy(pixels, 0, data.Scan0, length);
        }
        finally
        {
            bitmap.UnlockBits(data);
        }
    }

    private void TryReportError(string message)
    {
        if (String.IsNullOrEmpty(_errorPath)) return;
        try { File.AppendAllText(_errorPath, "overlay: " + message + Environment.NewLine); } catch { }
    }

    private static void CopyPixels(Bitmap bitmap, IntPtr destination)
    {
        BitmapData data = bitmap.LockBits(new Rectangle(0, 0, bitmap.Width, bitmap.Height),
            ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            int rowBytes = bitmap.Width * 4;
            byte[] row = new byte[rowBytes];
            for (int y = 0; y < bitmap.Height; y++)
            {
                Marshal.Copy(IntPtr.Add(data.Scan0, y * data.Stride), row, 0, rowBytes);
                Marshal.Copy(row, 0, IntPtr.Add(destination, y * rowBytes), rowBytes);
            }
        }
        finally
        {
            bitmap.UnlockBits(data);
        }
    }

    private void PushToScreen(Bitmap bitmap)
    {
        IntPtr screenDc = GetDC(IntPtr.Zero);
        IntPtr memoryDc = CreateCompatibleDC(screenDc);
        IntPtr bitmapHandle = IntPtr.Zero;
        IntPtr previous = IntPtr.Zero;
        try
        {
            // A DIB section keeps the premultiplied alpha exactly as drawn; a
            // GDI+ bitmap converted with GetHbitmap is not a reliable alpha source.
            BitmapInfo info = new BitmapInfo();
            info.Header.Size = (uint)Marshal.SizeOf(typeof(BitmapInfoHeader));
            info.Header.Width = bitmap.Width;
            info.Header.Height = -bitmap.Height;
            info.Header.Planes = 1;
            info.Header.BitCount = 32;
            info.Header.Compression = 0;
            IntPtr pixels;
            bitmapHandle = CreateDIBSection(screenDc, ref info, 0, out pixels, IntPtr.Zero, 0);
            if (bitmapHandle == IntPtr.Zero)
            {
                if (!_pushFailureReported)
                {
                    _pushFailureReported = true;
                    TryReportError("CreateDIBSection failed with error " + Marshal.GetLastWin32Error());
                }
                return;
            }
            CopyPixels(bitmap, pixels);
            previous = SelectObject(memoryDc, bitmapHandle);
            LayerSize size = new LayerSize { Width = bitmap.Width, Height = bitmap.Height };
            LayerPoint source = new LayerPoint { X = 0, Y = 0 };
            LayerPoint destination = new LayerPoint { X = Left, Y = Top };
            BlendFunction blend = new BlendFunction
            {
                BlendOp = AC_SRC_OVER,
                BlendFlags = 0,
                SourceConstantAlpha = 255,
                AlphaFormat = AC_SRC_ALPHA
            };
            if (!UpdateLayeredWindow(Handle, screenDc, ref destination, ref size, memoryDc, ref source, 0, ref blend, ULW_ALPHA))
            {
                if (!_pushFailureReported)
                {
                    _pushFailureReported = true;
                    TryReportError("UpdateLayeredWindow failed with error " + Marshal.GetLastWin32Error());
                }
            }
        }
        finally
        {
            if (previous != IntPtr.Zero) SelectObject(memoryDc, previous);
            if (bitmapHandle != IntPtr.Zero) DeleteObject(bitmapHandle);
            if (memoryDc != IntPtr.Zero) DeleteDC(memoryDc);
            if (screenDc != IntPtr.Zero) ReleaseDC(IntPtr.Zero, screenDc);
        }
    }

    private void DrawScreenFrame(Graphics g)
    {
        float inset = 17f;
        RectangleF frame = new RectangleF(inset, inset, Math.Max(10, Width - inset * 2), Math.Max(10, Height - inset * 2));
        using (GraphicsPath path = RoundedPath(frame, 28f))
        {
            float pulse = (float)(0.5 + 0.5 * Math.Sin(_phase));
            using (Pen outer = new Pen(Color.FromArgb((int)(7 + pulse * 5), 28, 112, 255), 17f))
                g.DrawPath(outer, path);
            using (Pen mid = new Pen(Color.FromArgb((int)(13 + pulse * 9), 28, 132, 255), 10f))
                g.DrawPath(mid, path);
            using (Pen inner = new Pen(Color.FromArgb((int)(24 + pulse * 15), 48, 162, 255), 5f))
                g.DrawPath(inner, path);
            using (Pen edge = new Pen(Color.FromArgb((int)(145 + pulse * 55), 64, 171, 255), 1.7f))
                g.DrawPath(edge, path);
        }

        // A restrained moving highlight makes the frame feel active without flashing.
        float travel = (float)((_phase * 44f) % Math.Max(1, Width - 170));
        using (Pen sweepGlow = new Pen(Color.FromArgb(28, 84, 184, 255), 8f))
        using (Pen sweep = new Pen(Color.FromArgb(175, 113, 204, 255), 1.5f))
        {
            g.DrawLine(sweepGlow, travel + 30, 17, travel + 105, 17);
            g.DrawLine(sweep, travel + 30, 17, travel + 105, 17);
        }

        // Small corner markers give the frame a custom hardware-status treatment.
        using (Pen marker = new Pen(Color.FromArgb(155, 67, 166, 255), 2.2f))
        {
            float left = 18f, top = 18f, right = Width - 18f, bottom = Height - 18f;
            g.DrawLine(marker, left + 28, top, left, top); g.DrawLine(marker, left, top, left, top + 28);
            g.DrawLine(marker, right - 28, top, right, top); g.DrawLine(marker, right, top, right, top + 28);
            g.DrawLine(marker, left + 28, bottom, left, bottom); g.DrawLine(marker, left, bottom, left, bottom - 28);
            g.DrawLine(marker, right - 28, bottom, right, bottom); g.DrawLine(marker, right, bottom, right, bottom - 28);
        }
    }

    private void DrawHeader(Graphics g)
    {
        float panelWidth = Math.Min(560f, Math.Max(340f, Width - 56f));
        const float panelHeight = 88f;
        float x = (Width - panelWidth) / 2f;
        const float y = 27f;
        RectangleF panel = new RectangleF(x, y, panelWidth, panelHeight);

        using (GraphicsPath path = RoundedPath(panel, 22f))
        using (LinearGradientBrush fill = new LinearGradientBrush(panel,
            Color.FromArgb(246, 8, 20, 43), Color.FromArgb(238, 9, 32, 65), 0f))
        using (Pen glow = new Pen(Color.FromArgb(65, 35, 133, 255), 7f))
        using (Pen edge = new Pen(Color.FromArgb(205, 73, 158, 255), 1.2f))
        {
            g.DrawPath(glow, path);
            g.FillPath(fill, path);
            g.DrawPath(edge, path);
        }

        // Brand monogram.
        RectangleF icon = new RectangleF(x + 19f, y + 20f, 48f, 48f);
        using (LinearGradientBrush iconFill = new LinearGradientBrush(icon,
            Color.FromArgb(50, 132, 255), Color.FromArgb(17, 75, 190), 45f))
        using (Pen iconEdge = new Pen(Color.FromArgb(175, 145, 205, 255), 1f))
        using (Font monogram = new Font("Segoe UI Semibold", 12f, FontStyle.Bold, GraphicsUnit.Point))
        using (SolidBrush white = new SolidBrush(Color.White))
        using (StringFormat centered = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
        {
            g.FillEllipse(iconFill, icon);
            g.DrawEllipse(iconEdge, icon);
            g.DrawString("SA", monogram, white, icon, centered);
        }

        float textX = x + 82f;
        float textWidth = panelWidth - 112f;
        using (Font eyebrow = new Font("Segoe UI Semibold", 8.6f, FontStyle.Bold, GraphicsUnit.Point))
        using (Font title = new Font("Segoe UI Semibold", 18f, FontStyle.Bold, GraphicsUnit.Point))
        using (SolidBrush labelBrush = new SolidBrush(Color.FromArgb(192, 190, 214, 245)))
        using (SolidBrush titleBrush = new SolidBrush(Color.FromArgb(250, 248, 251, 255)))
        {
            g.DrawString("HARNESS / AGENT IS CONTROLLING YOUR COMPUTER", eyebrow, labelBrush,
                new RectangleF(textX, y + 17f, textWidth, 17f));
            g.DrawString("SivAgent Computer", title, titleBrush,
                new RectangleF(textX, y + 36f, textWidth, 31f));
        }

        float dotPulse = (float)(0.58 + 0.42 * Math.Sin(_phase * 1.5f));
        RectangleF dot = new RectangleF(x + panelWidth - 25f, y + 17f, 7f, 7f);
        using (SolidBrush dotGlow = new SolidBrush(Color.FromArgb((int)(35 + dotPulse * 45), 55, 155, 255)))
        using (SolidBrush dotFill = new SolidBrush(Color.FromArgb((int)(150 + dotPulse * 105), 92, 190, 255)))
        {
            g.FillEllipse(dotGlow, new RectangleF(dot.X - 5f, dot.Y - 5f, 17f, 17f));
            g.FillEllipse(dotFill, dot);
        }

        using (Pen underline = new Pen(Color.FromArgb(120, 70, 153, 255), 1f))
            g.DrawLine(underline, textX, y + 73f, x + panelWidth - 22f, y + 73f);
    }

    private static GraphicsPath RoundedPath(RectangleF r, float radius)
    {
        float d = radius * 2f;
        GraphicsPath p = new GraphicsPath();
        p.AddArc(r.X, r.Y, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure();
        return p;
    }
}

public sealed class SivAgentOverlayContext : ApplicationContext
{
    private readonly string _statePath;
    private readonly string _pidPath;
    private readonly string _errorPath;
    private readonly string _sessionToken;
    private readonly int _ownerPid;
    private readonly TimeSpan _lease;
    private readonly List<SivAgentOverlayForm> _forms = new List<SivAgentOverlayForm>();
    private readonly System.Windows.Forms.Timer _timer = new System.Windows.Forms.Timer();
    private DateTime _lastValidState = DateTime.UtcNow;
    private float _phase;
    private int _ownerTicks;
    private Mutex _mutex;

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    public SivAgentOverlayContext(string statePath, string pidPath, string errorPath, string sessionToken, int ownerPid, int leaseMinutes)
    {
        _statePath = statePath;
        _errorPath = errorPath;
        _pidPath = pidPath;
        _sessionToken = sessionToken;
        _ownerPid = ownerPid;
        _lease = TimeSpan.FromMinutes(leaseMinutes);

        bool createdNew;
        _mutex = new Mutex(true, MutexName(statePath), out createdNew);
        if (!createdNew)
        {
            _mutex.Dispose();
            _mutex = null;
            _timer.Dispose();
            throw new InvalidOperationException("Another overlay instance already owns this state file.");
        }

        try
        {
            try { SetProcessDPIAware(); } catch { }
            foreach (Screen screen in Screen.AllScreens)
                _forms.Add(new SivAgentOverlayForm(screen.Bounds, screen.Primary, errorPath));
            foreach (SivAgentOverlayForm form in _forms) form.Show();
            WriteOwnerFile();
            _timer.Interval = 65;
            _timer.Tick += OnTick;
            _timer.Start();
        }
        catch
        {
            Cleanup();
            throw;
        }
    }

    private static string MutexName(string statePath)
    {
        using (SHA256 sha = SHA256.Create())
        {
            byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(Path.GetFullPath(statePath).ToLowerInvariant()));
            StringBuilder name = new StringBuilder("Local\\SivAgentComputer.");
            for (int index = 0; index < 16; index++) name.Append(hash[index].ToString("x2"));
            return name.ToString();
        }
    }

    private void WriteOwnerFile()
    {
        string temporary = _pidPath + "." + _sessionToken + ".tmp";
        try
        {
            string contents = "pid=" + System.Diagnostics.Process.GetCurrentProcess().Id + "\n" +
                "ownerPid=" + _ownerPid + "\n" +
                "token=" + _sessionToken + "\n";
            File.WriteAllText(temporary, contents);
            if (File.Exists(_pidPath)) File.Replace(temporary, _pidPath, null);
            else File.Move(temporary, _pidPath);
        }
        finally
        {
            try { if (File.Exists(temporary)) File.Delete(temporary); } catch { }
        }
    }

    private string ReadState()
    {
        using (FileStream stream = new FileStream(_statePath, FileMode.Open, FileAccess.Read,
            FileShare.ReadWrite | FileShare.Delete))
        using (StreamReader reader = new StreamReader(stream))
            return reader.ReadToEnd().Trim();
    }

    private bool OwnerIsRunning()
    {
        if (_ownerPid <= 0) return true;
        try
        {
            using (System.Diagnostics.Process owner = System.Diagnostics.Process.GetProcessById(_ownerPid))
                return !owner.HasExited;
        }
        catch { return false; }
    }

    private void OnTick(object sender, EventArgs e)
    {
        DateTime now = DateTime.UtcNow;
        bool healthy = false;
        string state = null;
        try { state = ReadState(); } catch { }

        if (String.Equals(state, "inactive", StringComparison.OrdinalIgnoreCase))
        {
            ExitThread();
            return;
        }

        if (String.Equals(state, "active", StringComparison.OrdinalIgnoreCase))
        {
            try { healthy = now - File.GetLastWriteTimeUtc(_statePath) <= _lease; } catch { }
        }
        if (healthy) _lastValidState = now;
        else if (now - _lastValidState > TimeSpan.FromSeconds(5))
        {
            ExitThread();
            return;
        }

        if (++_ownerTicks >= 20)
        {
            _ownerTicks = 0;
            if (!OwnerIsRunning())
            {
                ExitThread();
                return;
            }
        }

        _phase += 0.055f;
        foreach (SivAgentOverlayForm form in _forms) form.Advance(_phase);
    }

    private void DeleteOwnedPidFile()
    {
        try
        {
            string contents = File.ReadAllText(_pidPath);
            string[] lines = contents.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            foreach (string line in lines)
            {
                if (String.Equals(line, "token=" + _sessionToken, StringComparison.Ordinal))
                {
                    File.Delete(_pidPath);
                    return;
                }
            }
        }
        catch { }
    }

    private void Cleanup()
    {
        try { _timer.Stop(); _timer.Dispose(); } catch { }
        foreach (SivAgentOverlayForm form in _forms)
        {
            try { form.Close(); form.Dispose(); } catch { }
        }
        DeleteOwnedPidFile();
        if (_mutex != null)
        {
            try { _mutex.ReleaseMutex(); } catch { }
            try { _mutex.Dispose(); } catch { }
            _mutex = null;
        }
    }

    protected override void ExitThreadCore()
    {
        Cleanup();
        base.ExitThreadCore();
    }
}
'@

  Add-Type -TypeDefinition $source -ReferencedAssemblies @('System.Windows.Forms', 'System.Drawing')
  [System.Windows.Forms.Application]::EnableVisualStyles()
  [System.Windows.Forms.Application]::Run([SivAgentOverlayContext]::new($StatePath, $PidPath, $ErrorPath, $SessionToken, $OwnerPid, $LeaseMinutes))
}
catch {
  try { $_ | Out-String | Add-Content -LiteralPath $ErrorPath -Encoding UTF8 } catch { }
  exit 1
}
