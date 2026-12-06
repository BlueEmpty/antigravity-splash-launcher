using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;

namespace AntigravitySplashLauncher
{
    internal static class WinTracker
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsZoomed(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        private const int SW_RESTORE = 9;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOMOVE = 0x0002;
        private const uint SWP_NOACTIVATE = 0x0010;
        private const uint SWP_SHOWWINDOW = 0x0040;
        private const uint SWP_ASYNCWINDOWPOS = 0x4000;

        private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
        private const int DWMWA_CLOAKED = 14;

        private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);

        private static volatile bool _running = true;
        private static volatile bool _syncOn = false;
        private static volatile bool _prepareRevealRequested = false;

        private static void EnablePerMonitorDpi()
        {
            try
            {
                SetProcessDpiAwarenessContext(new IntPtr(-4));
            }
            catch
            {
                try
                {
                    SetProcessDPIAware();
                }
                catch
                {
                }
            }
        }

        private static bool IsCloaked(IntPtr hWnd)
        {
            try
            {
                int cloaked = 0;
                int hr = DwmGetWindowAttribute(hWnd, DWMWA_CLOAKED, out cloaked, sizeof(int));
                return hr == 0 && cloaked != 0;
            }
            catch
            {
                return false;
            }
        }

        private static bool GetAccurateRect(IntPtr hWnd, out RECT rect)
        {
            rect = new RECT();
            try
            {
                int hr = DwmGetWindowAttribute(hWnd, DWMWA_EXTENDED_FRAME_BOUNDS, out rect, Marshal.SizeOf(typeof(RECT)));
                if (hr == 0 && (rect.Right - rect.Left) > 0 && (rect.Bottom - rect.Top) > 0)
                {
                    return true;
                }
            }
            catch
            {
            }
            return GetWindowRect(hWnd, out rect);
        }

        private static void FindTargetWindow(
            string targetProcessName,
            IntPtr excludeHwnd,
            int ownPid,
            out bool processAlive,
            out IntPtr bestHwnd,
            out RECT bestRect,
            out IntPtr minimizedHwnd)
        {
            HashSet<int> pids = new HashSet<int>();
            try
            {
                Process[] procs = Process.GetProcessesByName(targetProcessName);
                for (int i = 0; i < procs.Length; i++)
                {
                    pids.Add(procs[i].Id);
                    procs[i].Dispose();
                }
            }
            catch
            {
            }

            processAlive = pids.Count > 0;
            IntPtr foundBest = IntPtr.Zero;
            long bestArea = -1;
            RECT foundRect = new RECT();
            IntPtr foundMin = IntPtr.Zero;

            if (processAlive)
            {
                EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
                {
                    if (hWnd == excludeHwnd)
                    {
                        return true;
                    }
                    uint pidVal;
                    GetWindowThreadProcessId(hWnd, out pidVal);
                    int pid = (int)pidVal;
                    if (pid == ownPid || !pids.Contains(pid))
                    {
                        return true;
                    }
                    if (!IsWindowVisible(hWnd) || IsCloaked(hWnd))
                    {
                        return true;
                    }
                    if (IsIconic(hWnd))
                    {
                        if (foundMin == IntPtr.Zero)
                        {
                            foundMin = hWnd;
                        }
                        return true;
                    }

                    RECT r;
                    if (!GetAccurateRect(hWnd, out r))
                    {
                        return true;
                    }
                    int rw = r.Right - r.Left;
                    int rh = r.Bottom - r.Top;
                    if (rw < 350 || rh < 250)
                    {
                        return true;
                    }

                    long area = (long)rw * (long)rh;
                    if (area > bestArea)
                    {
                        bestArea = area;
                        foundBest = hWnd;
                        foundRect = r;
                    }
                    return true;
                }, IntPtr.Zero);
            }

            bestHwnd = foundBest;
            bestRect = foundRect;
            minimizedHwnd = foundMin;
        }

        private static void StdinReader()
        {
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                {
                    string cmd = line.Trim();
                    if (cmd == "QUIT")
                    {
                        _running = false;
                        break;
                    }
                    else if (cmd == "SYNC_ON")
                    {
                        _syncOn = true;
                    }
                    else if (cmd == "PREPARE_REVEAL")
                    {
                        _prepareRevealRequested = true;
                    }
                }
            }
            catch
            {
            }
            _running = false;
        }

        private static int Main(string[] args)
        {
            if (args.Length >= 1 && args[0] == "--check")
            {
                Console.WriteLine("OK");
                return 0;
            }

            EnablePerMonitorDpi();
            int ownPid = Process.GetCurrentProcess().Id;

            if (args.Length >= 2 && args[0] == "--find")
            {
                string procName = args[1];
                bool pAlive;
                IntPtr bHwnd;
                RECT bRect;
                IntPtr mHwnd;
                FindTargetWindow(procName, IntPtr.Zero, ownPid, out pAlive, out bHwnd, out bRect, out mHwnd);

                bool foundAny = bHwnd != IntPtr.Zero;
                bool minOnly = !foundAny && (mHwnd != IntPtr.Zero);
                bool maxFlag = foundAny ? IsZoomed(bHwnd) : false;
                int fx = foundAny ? bRect.Left : 0;
                int fy = foundAny ? bRect.Top : 0;
                int fw = foundAny ? (bRect.Right - bRect.Left) : 0;
                int fh = foundAny ? (bRect.Bottom - bRect.Top) : 0;

                Console.WriteLine(string.Format(
                    CultureInfo.InvariantCulture,
                    "{{\"found\":{0},\"minimized\":{1},\"maximized\":{2},\"x\":{3},\"y\":{4},\"w\":{5},\"h\":{6}}}",
                    foundAny ? "true" : "false",
                    minOnly ? "true" : "false",
                    maxFlag ? "true" : "false",
                    fx, fy, fw, fh
                ));
                return 0;
            }

            if (args.Length < 2)
            {
                Console.Error.WriteLine("Usage: win-tracker.exe <targetProcessName> <splashHwndDecimal>");
                return 1;
            }

            string targetProcessName = args[0];
            long hwndVal;
            if (!long.TryParse(args[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out hwndVal))
            {
                Console.Error.WriteLine("Invalid splashHwnd: " + args[1]);
                return 1;
            }
            IntPtr splashHwnd = new IntPtr(hwndVal);

            Thread inputThread = new Thread(new ThreadStart(StdinReader));
            inputThread.IsBackground = true;
            inputThread.Start();

            int lastX = int.MinValue;
            int lastY = int.MinValue;
            int lastW = int.MinValue;
            int lastH = int.MinValue;
            string lastEmit = "";

            while (_running)
            {
                if (!IsWindow(splashHwnd))
                {
                    break;
                }

                bool processAlive;
                IntPtr bestHwnd;
                RECT bestRect;
                IntPtr minimizedHwnd;
                FindTargetWindow(targetProcessName, splashHwnd, ownPid, out processAlive, out bestHwnd, out bestRect, out minimizedHwnd);

                if (_prepareRevealRequested)
                {
                    _prepareRevealRequested = false;
                    IntPtr targetToFront = (bestHwnd != IntPtr.Zero) ? bestHwnd : minimizedHwnd;
                    if (targetToFront != IntPtr.Zero)
                    {
                        if (IsIconic(targetToFront))
                        {
                            ShowWindow(targetToFront, SW_RESTORE);
                        }
                        SetForegroundWindow(targetToFront);

                        // Refresh bounds after possible restore and re-pin splash right on top before fade-out
                        RECT finalRect;
                        if (GetAccurateRect(targetToFront, out finalRect) && (finalRect.Right - finalRect.Left) >= 350)
                        {
                            bool isMaxReveal = IsZoomed(targetToFront);
                            int pad = isMaxReveal ? 0 : 2;
                            int rx = finalRect.Left - pad;
                            int ry = finalRect.Top - pad;
                            int rw = (finalRect.Right - finalRect.Left) + (pad * 2);
                            int rh = (finalRect.Bottom - finalRect.Top) + (pad * 2);
                            SetWindowPos(splashHwnd, HWND_TOPMOST, rx, ry, rw, rh, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                            bestHwnd = targetToFront;
                            bestRect = finalRect;
                        }
                        else
                        {
                            SetWindowPos(splashHwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
                        }
                    }
                    else
                    {
                        SetWindowPos(splashHwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
                    }

                    Console.WriteLine(string.Format(
                        CultureInfo.InvariantCulture,
                        "{{\"event\":\"revealReady\",\"found\":{0}}}",
                        (targetToFront != IntPtr.Zero) ? "true" : "false"
                    ));
                    Console.Out.Flush();
                }

                bool found = bestHwnd != IntPtr.Zero;
                bool minimized = !found && (minimizedHwnd != IntPtr.Zero);
                bool maximized = found ? IsZoomed(bestHwnd) : false;

                int x = found ? bestRect.Left : 0;
                int y = found ? bestRect.Top : 0;
                int w = found ? (bestRect.Right - bestRect.Left) : 0;
                int h = found ? (bestRect.Bottom - bestRect.Top) : 0;

                if (_syncOn && found && !minimized)
                {
                    int pad = maximized ? 0 : 2;
                    int sx = x - pad;
                    int sy = y - pad;
                    int sw = w + (pad * 2);
                    int sh = h + (pad * 2);
                    if ((sx != lastX) || (sy != lastY) || (sw != lastW) || (sh != lastH))
                    {
                        SetWindowPos(splashHwnd, HWND_TOPMOST, sx, sy, sw, sh, SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_ASYNCWINDOWPOS);
                        lastX = sx;
                        lastY = sy;
                        lastW = sw;
                        lastH = sh;
                    }
                }

                string emit = string.Format(
                    CultureInfo.InvariantCulture,
                    "{{\"found\":{0},\"processAlive\":{1},\"minimized\":{2},\"maximized\":{3},\"x\":{4},\"y\":{5},\"w\":{6},\"h\":{7}}}",
                    found ? "true" : "false",
                    processAlive ? "true" : "false",
                    minimized ? "true" : "false",
                    maximized ? "true" : "false",
                    x, y, w, h
                );

                if (emit != lastEmit)
                {
                    lastEmit = emit;
                    Console.WriteLine(emit);
                    Console.Out.Flush();
                }

                Thread.Sleep(30);
            }

            return 0;
        }
    }
}
