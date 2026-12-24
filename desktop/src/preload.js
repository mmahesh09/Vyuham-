// Runs in every page of the app window, isolated from the page. Exposes a tiny API as window.vyuhamDesktop
// (typed in frontend/src/lib/desktop.ts): the page can tell it's in the desktop app and ask for the browser.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("vyuhamDesktop", {
  // main.js adds "VyuhamDesktop/<version>" to the user agent.
  version: navigator.userAgent.match(/VyuhamDesktop\/([\d.]+)/)?.[1] ?? "",
  openExternal: (url) => ipcRenderer.send("open-external", String(url)),
  // "Send anonymous usage data" in the Help menu (frontend/src/instrumentation-client.ts opts out when false).
  analytics: ipcRenderer.sendSync("get-analytics"),
  // The "Try again" button on the start-up error screen (status.html). Ignored while Vyuham is starting.
  retry: () => ipcRenderer.send("retry"),
});
