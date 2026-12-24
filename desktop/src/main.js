// Vyuham for Windows: the whole app on this computer, no servers needed.
// Starts two programs in the background, both listening on 127.0.0.1 only:
//   resources/api/vyuham-api.exe  the Python API (migrates the local SQLite database first)
//   resources/web/server.js       the Next.js site, on the Node.js shipped in resources/node
// and shows the site in a window. Everything is kept in %APPDATA%\Vyuham (userData): vyuham.db (SQLite, shared
// by the API and sign-in), data\ (uploaded datasets), config.json (generated secrets) and logs\.
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { app, BrowserWindow, Menu, ipcMain, safeStorage, session, shell } = require("electron");

// Fixed: the site's /api rewrite is baked in at build time (scripts/build.mjs, frontend/next.config.ts).
const WEB_PORT = 47820;
const API_PORT = 47821;
const ORIGIN = `http://127.0.0.1:${WEB_PORT}`;
const API = `http://127.0.0.1:${API_PORT}`;

const USER_DATA = app.getPath("userData");
const LOGS = path.join(USER_DATA, "logs");
const DB_FILE = path.join(USER_DATA, "vyuham.db");
const STATE_FILE = path.join(USER_DATA, "window.json");
const CONFIG_FILE = path.join(USER_DATA, "config.json");
const SETTINGS_FILE = path.join(USER_DATA, "settings.json");
const RESOURCES = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..", "resources");

/** @type {BrowserWindow | null} */
let main = null;
/** @type {import("node:child_process").ChildProcess[]} */
let children = [];
let starting = false;
let quitting = false;

// ---------- Helpers ----------

/** Opens a link in the user's browser: web and mail links only, so a page can't launch other programs. */
function openOutside(url) {
  try {
    const { protocol } = new URL(url);
    if (protocol === "https:" || protocol === "http:" || protocol === "mailto:") shell.openExternal(url);
  } catch {
    /* not a URL: ignore */
  }
}

const sameOrigin = (url) => {
  try {
    return new URL(url).origin === ORIGIN;
  } catch {
    return false;
  }
};

/** Secrets made on first run and kept, encrypted with Windows' own data protection when it's available. */
function secrets() {
  const make = () => ({
    SIGNING_SECRET: crypto.randomBytes(48).toString("base64url"),
    BETTER_AUTH_SECRET: crypto.randomBytes(48).toString("base64url"),
    // A Fernet key: 32 random bytes, URL-safe base64 with padding. It encrypts saved database passwords.
    CONNECTIONS_KEY: crypto.randomBytes(32).toString("base64").replace(/\+/g, "-").replace(/\//g, "_"),
  });
  const encrypt = safeStorage.isEncryptionAvailable();
  try {
    const saved = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    const raw = saved.encrypted ? safeStorage.decryptString(Buffer.from(saved.secrets, "base64")) : saved.secrets;
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch (err) {
    if (fs.existsSync(CONFIG_FILE)) {
      // Never silently replace existing secrets: saved database passwords would become unreadable.
      throw new Error(`Can't read ${CONFIG_FILE} (${err.message}).`);
    }
  }
  const fresh = make();
  const body = encrypt
    ? { encrypted: true, secrets: safeStorage.encryptString(JSON.stringify(fresh)).toString("base64") }
    : { encrypted: false, secrets: fresh };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(body, null, 2), { mode: 0o600 });
  return fresh;
}

/** User settings. `analytics`: send anonymous usage and errors to the Vyuham team (Help menu); on by default. */
function readSettings() {
  try {
    return { analytics: true, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")) };
  } catch {
    return { analytics: true };
  }
}

function writeSettings(settings) {
  fs.mkdirSync(USER_DATA, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

function portFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer().once("error", () => resolve(false));
    probe.once("listening", () => probe.close(() => resolve(true))).listen(port, "127.0.0.1");
  });
}

async function waitFor(url, child, seconds) {
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    if (child.exitCode !== null) return false;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/** Starts a background program with its output appended to logs\<name>.log (restarted when over 5 MB). */
function startChild(name, command, args, env, cwd) {
  const logFile = path.join(LOGS, `${name}.log`);
  try {
    if (fs.statSync(logFile).size > 5 * 1024 * 1024) fs.rmSync(logFile);
  } catch {
    /* no log yet */
  }
  const out = fs.openSync(logFile, "a");
  fs.writeSync(out, `\n----- ${new Date().toISOString()} starting ${name} -----\n`);
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", out, out], windowsHide: true });
  child.once("exit", (code) => {
    fs.closeSync(out);
    children = children.filter((c) => c !== child);
    if (!quitting && !starting) showError(`The ${name === "api" ? "data service" : "web service"} stopped (exit code ${code}).`, logFile);
  });
  children.push(child);
  return { child, logFile };
}

function stopChildren() {
  for (const c of children) c.kill();
  children = [];
}

// ---------- Start the two programs ----------

async function startServices() {
  starting = true;
  stopChildren();
  fs.mkdirSync(LOGS, { recursive: true });
  const keys = secrets();
  for (const port of [WEB_PORT, API_PORT]) {
    if (!(await portFree(port))) {
      throw Object.assign(new Error(`Port ${port} on this computer is in use by another program, or Vyuham is already running. Close it and try again.`), { log: "" });
    }
  }
  const base = { ...process.env, NO_COLOR: "1" };

  const api = startChild(
    "api",
    path.join(RESOURCES, "api", "vyuham-api.exe"),
    [],
    {
      ...base,
      VYUHAM_API_PORT: String(API_PORT),
      DATABASE_URL: `sqlite:///${DB_FILE.replace(/\\/g, "/")}`,
      DATA_DIR: path.join(USER_DATA, "data"),
      SIGNING_SECRET: keys.SIGNING_SECRET,
      CONNECTIONS_KEY: keys.CONNECTIONS_KEY,
      APP_URL: ORIGIN,
      PRINT_BASE_URL: ORIGIN,
      PDF_CHROMIUM_FALLBACK: "false",
      PYTHONIOENCODING: "utf-8",
    },
    USER_DATA,
  );
  // The first start creates and migrates the database, so allow it a while.
  if (!(await waitFor(`${API}/health/ready`, api.child, 180))) {
    throw Object.assign(new Error("The data service didn't start."), { log: api.logFile });
  }

  const webDir = path.join(RESOURCES, "web");
  const web = startChild(
    "web",
    path.join(RESOURCES, "node", "node.exe"),
    [path.join(webDir, "server.js")],
    {
      ...base,
      NODE_ENV: "production",
      PORT: String(WEB_PORT),
      HOSTNAME: "127.0.0.1",
      SQLITE_PATH: DB_FILE,
      BACKEND_URL: API,
      BETTER_AUTH_URL: ORIGIN,
      BETTER_AUTH_SECRET: keys.BETTER_AUTH_SECRET,
      NEXT_TELEMETRY_DISABLED: "1",
    },
    webDir,
  );
  if (!(await waitFor(`${ORIGIN}/login`, web.child, 90))) {
    throw Object.assign(new Error("The web service didn't start."), { log: web.logFile });
  }
  starting = false;
}

function showError(message, log) {
  if (!main) return;
  main.loadFile(path.join(__dirname, "status.html"), { query: { error: message, log: log || "" } });
}

async function boot() {
  if (!main) return;
  main.loadFile(path.join(__dirname, "status.html"));
  try {
    await startServices();
    main.loadURL(`${ORIGIN}/home`);
  } catch (err) {
    starting = false;
    stopChildren();
    showError(err.message, err.log);
  }
}

// ---------- One app ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!main) return;
    if (main.isMinimized()) main.restore();
    main.focus();
  });
}

// ---------- Window ----------

function readState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return typeof s.width === "number" && typeof s.height === "number" ? s : null;
  } catch {
    return null;
  }
}

function saveState(win) {
  if (win.isMinimized()) return;
  const maximized = win.isMaximized();
  const b = win.getNormalBounds();
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify({ ...b, maximized }));
  } catch {
    /* not worth failing over */
  }
}

function createWindow() {
  const state = readState();
  main = new BrowserWindow({
    width: state?.width ?? 1360,
    height: state?.height ?? 860,
    x: state?.x,
    y: state?.y,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#0c0a09",
    title: "Vyuham",
    icon: path.join(__dirname, "..", "build", "icon.png"),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  if (state?.maximized) main.maximize();
  main.once("ready-to-show", () => main?.show());
  main.on("close", () => main && saveState(main));
  main.on("closed", () => {
    main = null;
  });

  // Only the app's own pages (and its status page) load in the window; other links open in the browser.
  main.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: "deny" };
  });
  main.webContents.on("will-navigate", (event, url) => {
    if (sameOrigin(url) || url.startsWith("file:")) return;
    event.preventDefault();
    openOutside(url);
  });
  main.webContents.setUserAgent(`${main.webContents.getUserAgent()} VyuhamDesktop/${app.getVersion()}`);
}

// ---------- App menu ----------

function buildMenu() {
  const dev = !app.isPackaged;
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "File",
        submenu: [
          { label: "Open data folder", click: () => shell.openPath(USER_DATA) },
          { label: "Open logs", click: () => shell.openPath(LOGS) },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          { role: "reload" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
          ...(dev ? [{ role: "toggleDevTools" }] : []),
        ],
      },
      { role: "windowMenu" },
      {
        label: "Help",
        submenu: [
          // The profile page's feedback card: feedback is also sent to the Vyuham team (frontend/src/lib/cloud-feedback.ts).
          { label: "Send feedback", click: () => main && !starting && main.loadURL(`${ORIGIN}/profile#feedback`) },
          {
            label: "Send anonymous usage data",
            type: "checkbox",
            checked: readSettings().analytics,
            click: (item) => {
              writeSettings({ ...readSettings(), analytics: item.checked });
              if (main && sameOrigin(main.webContents.getURL())) main.webContents.reload();
            },
          },
          { type: "separator" },
          { label: `Vyuham ${app.getVersion()}`, enabled: false },
        ],
      },
    ]),
  );
}

// ---------- Start ----------

app.whenReady().then(() => {
  // Camera, microphone, location, notifications and the like: the app needs none of them.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ipcMain.on("open-external", (_event, url) => openOutside(String(url)));
  // Read by preload.js when a page loads: is usage data on? (frontend/src/instrumentation-client.ts)
  ipcMain.on("get-analytics", (event) => {
    event.returnValue = readSettings().analytics !== false;
  });
  ipcMain.on("retry", () => {
    if (!starting) boot();
  });
  buildMenu();
  createWindow();
  boot();

  if (app.isPackaged) {
    try {
      const { autoUpdater } = require("electron-updater");
      autoUpdater.checkForUpdatesAndNotify().catch(() => {});
    } catch {
      /* updates are optional */
    }
  }
});

app.on("before-quit", () => {
  quitting = true;
  stopChildren();
});
app.on("window-all-closed", () => app.quit());
