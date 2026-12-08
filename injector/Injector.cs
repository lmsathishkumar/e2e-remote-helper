// =====================================================================
// e2e Remote Helper - injector.exe
// Version    : 1.0.0  (08-Dec-2026)
// Changelog  :
//   1.0.0 08-Dec-2026  Initial version. Started by the Helper only while a
//                      remote session is on. Reads one command per line on
//                      stdin and passes it to Windows (SendInput):
//                        M x y     move mouse, x / y 0..65535 on the main screen
//                        D b / U b mouse button down / up (0 left, 1 middle, 2 right)
//                        W d / H d wheel up-down / left-right (120 = one notch)
//                        K vk 1|0  key down / up (Windows virtual-key code)
//                        R         release every key and button still held
//                      Also watches the real keyboard: Esc pressed twice
//                      within 0.8 s on this PC writes "ESC2" (the Helper
//                      then stops the session). Anything held is released
//                      when stdin closes.
// =====================================================================
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

static class Injector
{
    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct HARDWAREINPUT { public uint uMsg; public ushort wParamL; public ushort wParamH; }
    [StructLayout(LayoutKind.Explicit)]
    struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct INPUT { public uint type; public InputUnion u; }

    [StructLayout(LayoutKind.Sequential)]
    struct KBDLLHOOKSTRUCT { public uint vkCode; public uint scanCode; public uint flags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int ptX; public int ptY; }

    delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int idHook, HookProc fn, IntPtr hMod, uint threadId);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);

    const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    const uint MOVE = 0x0001, LDOWN = 0x0002, LUP = 0x0004, RDOWN = 0x0008, RUP = 0x0010, MDOWN = 0x0020, MUP = 0x0040;
    const uint WHEEL = 0x0800, HWHEEL = 0x01000, ABSOLUTE = 0x8000;
    const uint KEYUP = 0x0002, EXTENDED = 0x0001;

    static readonly object Lock = new object();
    static readonly HashSet<int> KeysDown = new HashSet<int>();
    static readonly HashSet<int> ButtonsDown = new HashSet<int>();
    static HookProc hookProc;               // kept alive so the GC does not collect it
    static long lastEsc = 0;

    static void Send(INPUT inp)
    {
        SendInput(1, new INPUT[] { inp }, Marshal.SizeOf(typeof(INPUT)));
    }
    static void Mouse(uint flags, int x, int y, int data)
    {
        INPUT i = new INPUT();
        i.type = INPUT_MOUSE;
        i.u.mi.dx = x; i.u.mi.dy = y; i.u.mi.mouseData = unchecked((uint)data); i.u.mi.dwFlags = flags;
        Send(i);
    }
    static bool IsExtended(int vk)
    {
        switch (vk)
        {
            case 0x21: case 0x22: case 0x23: case 0x24: case 0x25: case 0x26: case 0x27: case 0x28:   // PgUp PgDn End Home arrows
            case 0x2D: case 0x2E:                   // Insert Delete
            case 0x5B: case 0x5C: case 0x5D:        // Win keys, Menu
            case 0x6F: case 0x90:                   // Num / , NumLock
            case 0xA3: case 0xA5:                   // right Ctrl, right Alt
            case 0x2C:                              // PrintScreen
                return true;
        }
        return false;
    }
    static void Key(int vk, bool down)
    {
        INPUT i = new INPUT();
        i.type = INPUT_KEYBOARD;
        i.u.ki.wVk = (ushort)vk;
        i.u.ki.wScan = (ushort)MapVirtualKey((uint)vk, 0);
        i.u.ki.dwFlags = (down ? 0u : KEYUP) | (IsExtended(vk) ? EXTENDED : 0u);
        Send(i);
    }
    static uint ButtonFlag(int b, bool down)
    {
        if (b == 2) return down ? RDOWN : RUP;
        if (b == 1) return down ? MDOWN : MUP;
        return down ? LDOWN : LUP;
    }
    static void ReleaseAll()
    {
        lock (Lock)
        {
            foreach (int vk in new List<int>(KeysDown)) Key(vk, false);
            KeysDown.Clear();
            foreach (int b in new List<int>(ButtonsDown)) Mouse(ButtonFlag(b, false), 0, 0, 0);
            ButtonsDown.Clear();
        }
    }
    static int Clamp(int v, int lo, int hi) { return v < lo ? lo : (v > hi ? hi : v); }

    static void Handle(string line)
    {
        string[] p = line.Trim().Split(' ');
        if (p.Length == 0 || p[0].Length == 0) return;
        int a = 0, b = 0;
        if (p.Length > 1) int.TryParse(p[1], out a);
        if (p.Length > 2) int.TryParse(p[2], out b);
        lock (Lock)
        {
            switch (p[0])
            {
                case "M": Mouse(MOVE | ABSOLUTE, Clamp(a, 0, 65535), Clamp(b, 0, 65535), 0); break;
                case "D": a = Clamp(a, 0, 2); Mouse(ButtonFlag(a, true), 0, 0, 0); ButtonsDown.Add(a); break;
                case "U": a = Clamp(a, 0, 2); Mouse(ButtonFlag(a, false), 0, 0, 0); ButtonsDown.Remove(a); break;
                case "W": Mouse(WHEEL, 0, 0, Clamp(a, -1200, 1200)); break;
                case "H": Mouse(HWHEEL, 0, 0, Clamp(a, -1200, 1200)); break;
                case "K":
                    a = Clamp(a, 1, 254);
                    Key(a, b == 1);
                    if (b == 1) KeysDown.Add(a); else KeysDown.Remove(a);
                    break;
            }
        }
        if (p[0] == "R") ReleaseAll();
    }

    static IntPtr OnKey(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0 && (wParam == (IntPtr)0x0100 || wParam == (IntPtr)0x0104))   // WM_KEYDOWN / WM_SYSKEYDOWN
        {
            KBDLLHOOKSTRUCT k = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
            bool injected = (k.flags & 0x10) != 0;
            if (k.vkCode == 0x1B && !injected)
            {
                long now = Stopwatch.GetTimestamp();
                if (lastEsc != 0 && (now - lastEsc) * 1000 / Stopwatch.Frequency < 800)
                {
                    try { Console.Out.WriteLine("ESC2"); Console.Out.Flush(); } catch { }
                    lastEsc = 0;
                }
                else lastEsc = now;
            }
        }
        return CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
    }
    static void HookThread()
    {
        hookProc = OnKey;
        SetWindowsHookEx(13, hookProc, GetModuleHandle(null), 0);   // WH_KEYBOARD_LL
        MSG msg;
        while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) { }
    }

    [STAThread]
    static void Main()
    {
        Thread t = new Thread(HookThread);
        t.IsBackground = true;
        t.Start();
        try
        {
            string line;
            while ((line = Console.In.ReadLine()) != null)
            {
                try { Handle(line); } catch { }
            }
        }
        catch { }
        ReleaseAll();
    }
}
