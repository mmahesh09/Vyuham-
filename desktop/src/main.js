// Vyuham for Windows: the live Vyuham web app in its own window.
// The app needs its servers (sign-in runs in Next.js, data in the FastAPI backend), so this window loads the hosted
// site; every web release shows up here at once. What the shell adds: an installer and icon, a remembered window,
// a vyuham:// link for the browser sign-in handoff, an offline screen and automatic updates.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, Menu, ipcMain, session, shell } = require("electron");

// VYUHAM_URL points a development run at a local server (http://localhost:3000). A packaged app always uses production.
const APP_URL = (!app.isPackaged && process.env.VYUHAM_URL) || "https://vyuham-six.vercel.app";
const ORIGIN = new URL(APP_URL).origin;
const PROTOCOL = "vyuham";
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;
const STATE_FILE = path.join(app.getPath("userData"), "window.json");

/** @type {BrowserWindow | null} */
let main = null;
let pendingDeepLink = null;

const sameOrigin = (url) => {
  try {
    return new URL(url).origin === ORIGIN;
  } catch {
    return false;
  }
};

/** Opens a link in the user's browser: web and mail links only, so a page can't launch other programs. */
function openOutside(url) {
  try {
    const { protocol } = new URL(url);
    if (protocol === "https:" || protocol === "http:" || protocol === "mailto:") shell.openExternal(url);
  } catch {
    /* not a URL: ignore */
  }
}

// ---------- One app, and the vyuham:// link ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    // Windows starts a second copy for a vyuham:// link; this copy handles it and the second one quits.
    const link = argv.find((a) => a.startsWith(`${PROTOCOL}://`));
    if (link) handleDeepLink(link);
    if (main) {
      if (main.isMinimized()) main.restore();
      main.focus();
    }
  });
}

if (process.defaultApp && process.argv.length >= 2) {
  // `electron .` in development: register this script so Windows can start it for vyuham:// links.
  app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}

/** vyuham://auth?token=… from /desktop/handoff: redeem the token in the app window at /desktop/finish. */
function handleDeepLink(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    return;
  }
  const token = url.searchParams.get("token");
  if (url.hostname !== "auth" || !token || !TOKEN.test(token)) return;
  const target = `${ORIGIN}/desktop/finish?token=${encodeURIComponent(token)}`;
  if (main) main.loadURL(target);
  else pendingDeepLink = target;
}

// ---------- Window ----------

function readState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    if (Number.isFinite(s.width) && Number.isFinite(s.height)) return s;
  } catch {
    /* first run */
  }
  return { width: 1360, height: 860 };
}

function saveState(win) {
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(STATE_FILE, JSON.stringify({ ...bounds, maximized }));
  } catch {
    /* not worth failing over */
  }
}

const webPreferences = {
  preload: path.join(__dirname, "preload.js"),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  spellcheck: true,
};

function guard(win) {
  const contents = win.webContents;
  // Leaving the app's site happens in the browser, never in this window.
  contents.on("will-navigate", (event, url) => {
    if (sameOrigin(url) || url.startsWith("file:")) return;
    event.preventDefault();
    openOutside(url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (sameOrigin(url)) {
      return { action: "allow", overrideBrowserWindowOptions: { width: 1200, height: 800, backgroundColor: "#0c0a09", webPreferences } };
    }
    openOutside(url);
    return { action: "deny" };
  });
  contents.on("did-create-window", (child) => guard(child));
}

function createWindow() {
  const state = readState();
  main = new BrowserWindow({
    ...state,
    minWidth: 960,
    minHeight: 600,
    title: "Vyuham",
    backgroundColor: "#0c0a09",
    show: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, "..", "build", "icon.png"),
    webPreferences,
  });
  if (state.maximized) main.maximize();
  guard(main);

  main.once("ready-to-show", () => main && main.show());
  main.on("close", () => main && saveState(main));
  main.on("closed", () => {
    main = null;
  });

  // No connection (or the site is down): show the offline screen, which retries the app.
  main.webContents.on("did-fail-load", (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* aborted by a newer navigation */ || !sameOrigin(url)) return;
    main.loadFile(path.join(__dirname, "offline.html"), { query: { url } });
  });

  main.loadURL(pendingDeepLink || `${APP_URL}/home`);
  pendingDeepLink = null;
}

// ---------- App menu ----------

function buildMenu() {
  const template = [
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }]),
      ],
    },
    {
      label: "Help",
      submenu: [
        { label: "Documentation", click: () => openOutside(`${ORIGIN}/docs`) },
        { label: "System status", click: () => openOutside(`${ORIGIN}/status`) },
        { label: "Help center", click: () => openOutside(`${ORIGIN}/help`) },
        { type: "separator" },
        { label: `Version ${app.getVersion()}`, enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- Start ----------

app.whenReady().then(() => {
  const ses = session.defaultSession;
  ses.setUserAgent(`${ses.getUserAgent()} VyuhamDesktop/${app.getVersion()}`);
  // The app only needs notifications, fullscreen and the clipboard; refuse camera, microphone, location and the rest.
  ses.setPermissionRequestHandler((contents, permission, callback) => {
    const allowed = ["notifications", "fullscreen", "clipboard-sanitized-write"];
    callback(allowed.includes(permission) && sameOrigin(contents.getURL()));
  });

  // The page asks the shell to open the browser (Google/Apple sign-in). Only pages of the app's own site may be opened.
  ipcMain.on("open-external", (event, url) => {
    if (typeof url === "string" && sameOrigin(event.senderFrame?.url ?? "") && sameOrigin(url)) openOutside(url);
  });

  buildMenu();
  const coldLink = process.argv.find((a) => a.startsWith(`${PROTOCOL}://`));
  if (coldLink) handleDeepLink(coldLink);
  createWindow();

  if (app.isPackaged) {
    // Updates come from the GitHub releases of this repository (package.json → build.publish).
    try {
      require("electron-updater").autoUpdater.checkForUpdatesAndNotify();
    } catch {
      /* offline or no release yet */
    }
  }
});

app.on("window-all-closed", () => app.quit());
