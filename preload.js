/* =====================================================================
   e2e Remote Helper - preload
   Version    : 1.1.0  (30-Dec-2026)
   Changelog  :
     1.1.0 30-Dec-2026  Stage B: notify() now also takes an optional "chat"
                        (kind + id) so a clicked pop-up can jump straight to
                        that conversation; new badge() reports how many new
                        items just arrived, for the tray/taskbar unread
                        count. No existing function changed.
     1.0.0 08-Dec-2026  Initial version. Gives the E.Revive helper page
                        (and only that site) a small, fixed set of helper
                        functions; gives the app's own local windows
                        (request pop-up, stop bar) their buttons.
   ===================================================================== */
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
const BASE = "https://e2e.erevive.cloud";

if (location.origin === BASE) {
  contextBridge.exposeInMainWorld("e2eHelper", {
    info: () => ipcRenderer.invoke("h:info"),
    consent: (name, mode) => ipcRenderer.invoke("h:consent", String(name || ""), mode === "View" ? "View" : "Control"),
    session: (on, text, control) => ipcRenderer.invoke("h:session", !!on, String(text || ""), !!control),
    input: (e) => ipcRenderer.send("h:input", e),
    show: () => ipcRenderer.send("h:show"),
    notify: (title, body, chat) => ipcRenderer.send("h:notify", String(title || ""), String(body || ""),
      (chat && typeof chat === "object" && chat.id) ? { kind: chat.kind === "group" ? "group" : "user", id: String(chat.id).slice(0, 140) } : null),
    badge: (delta) => ipcRenderer.send("h:badge", Number(delta) || 0),
    onStop: (cb) => { ipcRenderer.on("h:stop", () => { try { cb(); } catch (e) { /* ignore */ } }); }
  });
} else if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("e2eLocal", {
    choose: (r) => ipcRenderer.send("local:choose", String(r)),
    stop: () => ipcRenderer.send("local:stop")
  });
}
