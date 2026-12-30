// =====================================================================
// e2e Remote Helper - e2e-watchdog.exe
// Version    : 1.0.0  (30-Dec-2026)
// Changelog  :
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

    static void Main()
    {
        bool created;
        using (var mutex = new Mutex(true, "Local\\e2eRemoteHelperWatchdog", out created))
        {
            if (!created) return; // another copy is already watching

            string resourcesDir = AppDomain.CurrentDomain.BaseDirectory;
            string installRoot = Directory.GetParent(resourcesDir.TrimEnd('\\', '/')).FullName;
            string helperExe = Path.Combine(installRoot, "e2e Remote Helper.exe");

            while (true)
            {
                try
                {
                    if (!IsRunning(HelperProcessName) && File.Exists(helperExe))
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
}
