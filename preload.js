/* =====================================================================
   e2e Remote Helper - preload
   Version    : 1.0.0  (08-Dec-2026)
   Changelog  :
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
    notify: (title, body) => ipcRenderer.send("h:notify", String(title || ""), String(body || "")),
    onStop: (cb) => { ipcRenderer.on("h:stop", () => { try { cb(); } catch (e) { /* ignore */ } }); }
  });
} else if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("e2eLocal", {
    choose: (r) => ipcRenderer.send("local:choose", String(r)),
    stop: () => ipcRenderer.send("local:stop")
  });
}
