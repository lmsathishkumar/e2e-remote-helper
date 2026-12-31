// =====================================================================
// e2e Remote Helper - e2e-watchdog.exe
// Version    : 1.1.0  (31-Dec-2026)
// Changelog  :
//   1.1.0 31-Dec-2026  Hold off during a silent self-update. The Helper
//                      (v1.5.0+) drops a short-lived "updating.flag" in its
//                      user-data folder just before it quits to install a
//                      new version. While that flag is present and fresh
//                      (under 120 s old) the watchdog does NOT relaunch the
//                      Helper, so it never races the installer that is busy
//                      swapping the Helper's files. A stale flag (older than
//                      120 s, e.g. left by a crash) is ignored, so the
//                      watchdog can never be wedged off permanently. No
//                      other change.
//   1.0.0 30-Dec-2026  Initial version. Starts with Windows (registry Run
//                      key, added/removed by the installer). No window, no
//                      tray icon of its own - just a loop, every 5 seconds,
//                      that checks whether "e2e Remote Helper.exe" is
//                      running for this user and, if not, starts it again
//                      (hidden, same as a normal Windows boot). This is so
//                      the Helper comes back within a few seconds if it is
//                      closed or crashes, instead of staying off until the
//                      PC is next restarted.
//                      A single Mutex keeps only one copy of this watchdog
//                      running per user even if it is somehow started
//                      twice. It only ever launches the Helper's own
//                      signed .exe from this same install folder - nothing
//                      else, and nothing it does not already do on a
//                      normal login.
//                      Note: this is a convenience, not a lock - it runs
//                      under the signed-in user's own Windows account, so
//                      that user (or an administrator) can always end it,
//                      the same as any other process they own. Windows
//                      does not let ordinary software remove that.
// =====================================================================
using System;
using System.Diagnostics;
using System.IO;
using System.Threading;

static class Watchdog
{
    const string HelperProcessName = "e2e Remote Helper"; // Process.ProcessName has no ".exe"
    const int CheckEveryMs = 5000;
    const int UpdateFlagFreshSec = 120; // ignore an "updating" flag older than this (stale / crashed)

    static void Main()
    {
        bool created;
        using (var mutex = new Mutex(true, "Local\\e2eRemoteHelperWatchdog", out created))
        {
            if (!created) return; // another copy is already watching

            string resourcesDir = AppDomain.CurrentDomain.BaseDirectory;
            string installRoot = Directory.GetParent(resourcesDir.TrimEnd('\\', '/')).FullName;
            string helperExe = Path.Combine(installRoot, "e2e Remote Helper.exe");
            // same location Electron uses for app.getPath("userData"): %APPDATA%\e2e Remote Helper
            string updatingFlag = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "e2e Remote Helper", "updating.flag");

            while (true)
            {
                try
                {
                    if (!IsRunning(HelperProcessName) && File.Exists(helperExe) && !UpdateInProgress(updatingFlag))
                    {
                        var psi = new ProcessStartInfo(helperExe, "--hidden") { UseShellExecute = true };
                        Process.Start(psi);
                    }
                }
                catch { /* a transient error here must never stop the watch loop */ }
                Thread.Sleep(CheckEveryMs);
            }
        }
    }

    static bool IsRunning(string name)
    {
        foreach (var p in Process.GetProcessesByName(name))
        {
            p.Dispose();
            return true;
        }
        return false;
    }

    static bool UpdateInProgress(string flagPath)
    {
        try
        {
            if (!File.Exists(flagPath)) return false;
            var age = DateTime.UtcNow - File.GetLastWriteTimeUtc(flagPath);
            return age.TotalSeconds >= 0 && age.TotalSeconds < UpdateFlagFreshSec;
        }
        catch { return false; }
    }
}
