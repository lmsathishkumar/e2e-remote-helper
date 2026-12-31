/* =====================================================================
   e2e Remote Helper - main process
   Version    : 1.5.0  (31-Dec-2026)
   Changelog  :
     1.5.0 31-Dec-2026  Silent self-update. When a newer version has been
       downloaded it now installs and relaunches on its own, with no
       "update ready / restart now" pop-up - EXCEPT it waits until no remote
       session is running, so it never interrupts someone mid-support. To
       stop the watchdog relaunching the app during the few seconds the
       installer swaps files, the app drops a short-lived "updating.flag" in
       its user-data folder just before quitting to install; e2e-watchdog.exe
       (v1.1.0) skips relaunching while a fresh flag is present, and the app
       clears the flag on next start. (The Windows "unknown publisher"
       warning on a *manual* install is separate - that needs code signing,
       left for later.)
     1.4.0 30-Dec-2026  Self-update now re-checks GitHub every 1 hour instead
       of every 4, so future versions reach all PCs within about an hour.
       (A PC only starts using this 1-hour interval once it is running a
       build that has it - i.e. from the first update onward.)
     1.3.0 30-Dec-2026  "Start with Windows" is now mandatory, not a choice:
       - Removed the tray checkbox; re-asserted (openAtLogin: true) on every
         launch instead of only once on first run, so it cannot be left
         unticked. Pairs with e2e-watchdog.exe (added in 1.2.0), which is
         installed by the setup file to start with Windows too and
         relaunches this app (hidden) within seconds if it's ever closed.
     1.2.0 30-Dec-2026  Added e2e-watchdog.exe: starts with Windows (via the
       installer), checks every 5 seconds whether this app is running, and
       relaunches it (hidden) if not.
     1.1.0 30-Dec-2026  Stage B.
       - Tray / taskbar badge: a small red number on the taskbar icon shows
         how many new chat items have arrived since the window was last
         opened; clears itself when the Helper window is shown.
       - Clicking a message pop-up now opens ERevive Messenger straight into
         that specific chat (https://e2e.erevive.cloud/fileshare?open=...),
         in the default browser, instead of just showing this small window.
       - Self-update: checks GitHub Releases for a newer signed build
         (electron-updater) on startup and every 4 hours, downloads it in
         the background and offers to restart; no admin rights needed.
         Added "Check for updates" to the tray menu.
       - Starting with Windows (added in 1.0.0, first run only) is
         unchanged; still a plain, user-visible, un-elevated login item the
         user can untick in the tray menu at any time.
     1.0.0 08-Dec-2026  Initial version.
       - Runs in the system tray and starts with Windows.
       - Loads its screen from E.Revive (https://e2e.erevive.cloud/remote-helper)
         with the user's own E.Revive sign-in; most changes are made there,
         without a new install.
       - Asks the PC owner every time (Allow control / View only / Deny);
         no unattended access. The question closes by itself after 55 s.
       - While a session is on: red border round the screen and a bar
         "<name> is controlling your PC - Stop". Stop, or Esc pressed twice
         on this PC, ends it at once.
       - Shares the main (primary) screen only.
       - Mouse / keyboard from the helper reach Windows through
         injector.exe (SendInput), only while a "Control" session is on.
   ===================================================================== */
"use strict";
const { app, BrowserWindow, Tray, Menu, ipcMain, desktopCapturer, session, screen, Notification, shell, nativeImage } = require("electron");
const path = require("path");
const os = require("os");
const fs = require("fs");
const { spawn } = require("child_process");
let autoUpdater = null;
try { autoUpdater = require("electron-updater").autoUpdater; } catch (e) { autoUpdater = null; }

const BASE = "https://e2e.erevive.cloud";
const PAGE = BASE + "/remote-helper";
const HIDDEN = process.argv.includes("--hidden");

let win = null, tray = null, border = null, bar = null, consentWin = null, consentDone = null;
let inj = null, quitting = false;
let sess = { on: false, control: false, text: "" };

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on("second-instance", () => showWin());

function ours(url) {
  try { return new URL(url).origin === BASE; } catch (e) { return false; }
}
function helperPage(url) {
  try { const u = new URL(url); return u.origin === BASE && u.pathname.indexOf("/remote-helper") === 0; } catch (e) { return false; }
}
function fromHelper(event) {
  const f = event.senderFrame;
  return !!(f && helperPage(f.url));
}
function fromLocal(event) {
  const f = event.senderFrame;
  return !!(f && f.url && f.url.indexOf("file://") === 0);
}
function icon() { return path.join(__dirname, "assets", "icon.ico"); }

function createWin() {
  win = new BrowserWindow({
    width: 460, height: 620, minWidth: 380, minHeight: 480, show: false,
    title: "e2e Remote Helper", icon: icon(), autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false
    }
  });
  win.removeMenu();
  win.loadURL(PAGE);
  win.webContents.on("will-navigate", (e, url) => { if (!ours(url)) { e.preventDefault(); shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("did-fail-load", (e, code, desc, url, isMain) => {
    if (isMain) setTimeout(() => { if (win && !quitting) win.loadURL(PAGE); }, 15000);
  });
  win.on("close", (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  if (!HIDDEN) win.once("ready-to-show", () => win.show());
}
function showWin() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  setBadge(0);
}

/* ---------- 1.1.0 tray / taskbar unread badge ---------- */
let unread = 0;
function badgeFile(n) {
  if (n <= 0) return null;
  return path.join(__dirname, "assets", "badges", (n > 9 ? "badge-9+.png" : "badge-" + n + ".png"));
}
function setBadge(n) {
  unread = Math.max(0, Number(n) || 0);
  if (!win || win.isDestroyed()) return;
  const f = badgeFile(unread);
  try {
    win.setOverlayIcon(f ? nativeImage.createFromPath(f) : null, f ? (unread > 9 ? "9+ new messages" : unread + " new message" + (unread > 1 ? "s" : "")) : "");
  } catch (e) { /* overlay icons are Windows-only; ignore elsewhere */ }
  if (app.dock && app.dock.setBadge) { try { app.dock.setBadge(unread ? String(unread) : ""); } catch (e) { /* ignore */ } }
}

function setTray(text) {
  if (!tray) return;
  tray.setToolTip("e2e Remote Helper - " + text);
}
function createTray() {
  tray = new Tray(icon());
  setTray("ready");
  const menu = () => Menu.buildFromTemplate([
    { label: "Open e2e Remote Helper", click: showWin },
    { label: "Stop the remote session", enabled: sess.on, click: localStop },
    { type: "separator" },
    { label: "Check for updates", enabled: !!autoUpdater && app.isPackaged, click: checkForUpdates },
    { type: "separator" },
    { label: "Quit", click: () => { quitting = true; endSession(); app.quit(); } }
  ]);
  tray.on("click", showWin);
  tray.on("right-click", () => tray.popUpContextMenu(menu()));
}

/* ---------- consent window (always on top, closes itself) ---------- */
function askConsent(name, mode) {
  return new Promise((resolve) => {
    if (consentWin) { resolve("busy"); return; }
    const d = screen.getPrimaryDisplay().workArea;
    consentWin = new BrowserWindow({
      width: 460, height: 270, x: Math.round(d.x + (d.width - 460) / 2), y: Math.round(d.y + (d.height - 270) / 3),
      frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: false, show: false, icon: icon(),
      title: "e2e Remote Helper - request",
      webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true }
    });
    consentWin.setAlwaysOnTop(true, "screen-saver");
    consentWin.loadFile(path.join(__dirname, "ui", "consent.html"), { query: { name: String(name || "A colleague"), mode: mode === "View" ? "View" : "Control" } });
    consentWin.once("ready-to-show", () => { consentWin.show(); consentWin.focus(); consentWin.flashFrame(true); });
    let done = false;
    consentDone = (r) => {
      if (done) return;
      done = true; consentDone = null;
      if (consentWin) { const w = consentWin; consentWin = null; w.destroy(); }
      resolve(r);
    };
    consentWin.on("closed", () => { consentWin = null; if (consentDone) consentDone("deny"); });
  });
}

/* ---------- red border + stop bar while a session is on ---------- */
function showOverlay(text) {
  hideOverlay();
  const d = screen.getPrimaryDisplay().bounds;
  border = new BrowserWindow({
    x: d.x, y: d.y, width: d.width, height: d.height, frame: false, transparent: true, resizable: false,
    movable: false, focusable: false, skipTaskbar: true, hasShadow: false, show: false,
    webPreferences: { contextIsolation: true, sandbox: true }
  });
  border.setIgnoreMouseEvents(true);
  border.setAlwaysOnTop(true, "screen-saver");
  border.loadFile(path.join(__dirname, "ui", "border.html"));
  border.once("ready-to-show", () => border && border.showInactive());

  const w = 560, h = 46;
  bar = new BrowserWindow({
    x: Math.round(d.x + (d.width - w) / 2), y: d.y + 6, width: w, height: h, frame: false, resizable: false,
    movable: true, skipTaskbar: true, show: false, hasShadow: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true }
  });
  bar.setAlwaysOnTop(true, "screen-saver");
  bar.loadFile(path.join(__dirname, "ui", "bar.html"), { query: { text: text } });
  bar.once("ready-to-show", () => bar && bar.showInactive());
}
function hideOverlay() {
  if (border) { const b = border; border = null; b.destroy(); }
  if (bar) { const b = bar; bar = null; b.destroy(); }
}

/* ---------- input injector (SendInput) ---------- */
function injectorPath() {
  return app.isPackaged ? path.join(process.resourcesPath, "injector.exe") : path.join(__dirname, "native", "injector.exe");
}
function startInjector() {
  stopInjector();
  try {
    inj = spawn(injectorPath(), [], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  } catch (e) { inj = null; return; }
  let buf = "";
  inj.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line === "ESC2") localStop();
    }
  });
  inj.on("exit", () => { inj = null; });
  inj.on("error", () => { inj = null; });
}
function stopInjector() {
  if (!inj) return;
  const p = inj; inj = null;
  try { p.stdin.write("R\n"); p.stdin.end(); } catch (e) { /* ignore */ }
  setTimeout(() => { try { p.kill(); } catch (e) { /* ignore */ } }, 500);
}
function send(line) {
  if (!inj || !sess.on || !sess.control) return;
  try { inj.stdin.write(line + "\n"); } catch (e) { /* ignore */ }
}
function num(v, lo, hi) {
  const n = Number(v);
  if (!isFinite(n)) return null;
  return Math.min(hi, Math.max(lo, n));
}

function startSession(on, text, control) {
  if (on) {
    sess = { on: true, control: !!control, text: text };
    showOverlay(text);
    startInjector();                 // also watches for Esc pressed twice
    setTray(text);
  } else {
    endSession();
  }
}
function endSession() {
  sess = { on: false, control: false, text: "" };
  hideOverlay();
  stopInjector();
  setTray("ready");
  if (updatePending) applyUpdate();   // a held update can now install (no session running)
}
function localStop() {
  if (!sess.on) return;
  endSession();
  if (win) win.webContents.send("h:stop");
}

/* ---------- IPC from the E.Revive helper page / local windows ---------- */
ipcMain.handle("h:info", (event) => {
  if (!fromHelper(event)) return null;
  return { version: app.getVersion(), computer: os.hostname(), winUser: os.userInfo().username, platform: process.platform };
});
ipcMain.handle("h:consent", (event, name, mode) => {
  if (!fromHelper(event)) return "deny";
  return askConsent(name, mode);
});
ipcMain.handle("h:session", (event, on, text, control) => {
  if (!fromHelper(event)) return false;
  startSession(!!on, String(text || "").slice(0, 120), !!control);
  return true;
});
ipcMain.on("h:input", (event, e) => {
  if (!fromHelper(event) || !e || typeof e !== "object") return;
  if (e.t === "m") {
    const x = num(e.x, 0, 1), y = num(e.y, 0, 1);
    if (x === null || y === null) return;
    send("M " + Math.round(x * 65535) + " " + Math.round(y * 65535));
  } else if (e.t === "d" || e.t === "u") {
    const b = num(e.b, 0, 2);
    if (b === null) return;
    send((e.t === "d" ? "D " : "U ") + Math.round(b));
  } else if (e.t === "w") {
    const dy = num(e.dy, -1200, 1200), dx = num(e.dx || 0, -1200, 1200);
    if (dy) send("W " + Math.round(dy));
    if (dx) send("H " + Math.round(dx));
  } else if (e.t === "k") {
    const k = num(e.k, 1, 254);
    if (k === null) return;
    send("K " + Math.round(k) + " " + (e.d ? 1 : 0));
  }
});
ipcMain.on("h:show", (event) => { if (fromHelper(event)) showWin(); });
ipcMain.on("h:notify", (event, title, body, chat) => {
  if (!fromHelper(event) || !Notification.isSupported()) return;
  const n = new Notification({ title: String(title || "e2e Remote Helper"), body: String(body || ""), icon: icon() });
  n.on("click", () => {
    setBadge(0);
    let url = BASE + "/fileshare";
    if (chat && typeof chat === "object" && chat.id) {
      const kind = chat.kind === "group" ? "group" : "user";
      url += "?open=" + kind + ":" + encodeURIComponent(String(chat.id));
    }
    shell.openExternal(url);
  });
  n.show();
});
ipcMain.on("h:badge", (event, delta) => {
  if (!fromHelper(event)) return;
  const d = Number(delta);
  if (!isFinite(d) || d === 0) return;
  setBadge(unread + d);
});
ipcMain.on("local:choose", (event, r) => {
  if (!fromLocal(event)) return;
  if (consentDone) consentDone(["control", "view", "deny", "timeout"].includes(r) ? r : "deny");
});
ipcMain.on("local:stop", (event) => { if (fromLocal(event)) localStop(); });

/* ---------- 1.1.0 self-update (electron-updater + GitHub Releases) ---------- */
// 1.5.0: installs silently and relaunches on its own, but waits for any
// remote session to end first. A short-lived flag file tells the watchdog
// not to relaunch the app while the installer is swapping files.
let updateChecking = false;
let updatePending = false;
function updatingFlagPath() {
  try { return path.join(app.getPath("userData"), "updating.flag"); } catch (e) { return null; }
}
function checkForUpdates(silent) {
  if (!autoUpdater || !app.isPackaged || updateChecking) return;
  updateChecking = true;
  autoUpdater.checkForUpdates().catch(() => { /* no network / no release yet - ignore */ }).finally(() => { updateChecking = false; });
  if (!silent) setTray("checking for updates...");
}
function applyUpdate() {
  // only ever called when no remote session is running
  updatePending = false;
  quitting = true;
  const f = updatingFlagPath();
  if (f) { try { fs.writeFileSync(f, String(Date.now())); } catch (e) { /* ignore */ } }
  stopInjector();
  try { autoUpdater.quitAndInstall(true, true); }   // isSilent, relaunch after
  catch (e) { if (f) { try { fs.unlinkSync(f); } catch (e2) { /* ignore */ } } }
}
function setupAutoUpdate() {
  if (!autoUpdater || !app.isPackaged) return;
  // clear any stale updating flag left by the version we just replaced
  const f0 = updatingFlagPath();
  if (f0) { try { fs.unlinkSync(f0); } catch (e) { /* not there - fine */ } }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;   // fallback: also applies on any ordinary quit
  autoUpdater.on("update-downloaded", () => {
    if (sess.on) { updatePending = true; return; }   // hold until the session ends
    applyUpdate();
  });
  autoUpdater.on("error", () => { /* offline or no release yet - fail quietly, next check retries */ });
  checkForUpdates(true);
  setInterval(() => checkForUpdates(true), 1 * 60 * 60 * 1000); // every 1 hour
}

/* ---------- start ---------- */
app.whenReady().then(() => {
  app.setAppUserModelId("com.e2e.remotehelper");
  // mandatory: start with Windows, re-asserted on every launch (no tray toggle - not a user choice)
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, args: ["--hidden"] });
  // screen capture: always the main screen, no picker; only for the helper page during a session
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    if (!helperPage(request.frame && request.frame.url)) { callback({}); return; }
    desktopCapturer.getSources({ types: ["screen"] }).then((sources) => {
      const prim = String(screen.getPrimaryDisplay().id);
      const src = sources.find((s) => String(s.display_id) === prim) || sources[0];
      callback(src ? { video: src } : {});
    }).catch(() => callback({}));
  });
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    const url = (details && details.requestingUrl) || wc.getURL();
    cb(ours(url) && ["notifications", "display-capture", "media", "clipboard-sanitized-write"].includes(perm));
  });
  createWin();
  createTray();
  setupAutoUpdate();
});
app.on("window-all-closed", (e) => { /* stay in the tray */ });
app.on("before-quit", () => { quitting = true; endSession(); });
