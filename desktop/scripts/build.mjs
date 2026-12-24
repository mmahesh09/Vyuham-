// Builds the two programs the desktop app runs, into desktop/resources/ (packaged by electron-builder):
//   node scripts/build.mjs api   PyInstaller: backend → resources/api/vyuham-api.exe   (needs backend/.venv)
//   node scripts/build.mjs web   Next.js standalone: frontend → resources/web/server.js, plus Node.js → resources/node
// Ports are fixed: the site's /api rewrite is baked in at build time (frontend/next.config.ts).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const WEB_PORT = 47820;
export const API_PORT = 47821;
// The site runs on this Node.js, shipped with the app. Not Electron's own Node: better-sqlite3 doesn't compile
// against Electron 45's V8, but has ready-made binaries for Node LTS.
const NODE_VERSION = "24.24.0";

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(desktop, "..");
const backend = join(root, "backend");
const frontend = join(root, "frontend");
const resources = join(desktop, "resources");

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32", ...opts });

function buildApi() {
  const python = join(backend, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  if (!existsSync(python)) throw new Error(`No backend virtualenv at ${python}: create it and install requirements.txt first.`);
  run(python, ["-m", "pip", "install", "-q", "pyinstaller==6.16.0"]);
  rmSync(join(resources, "api"), { recursive: true, force: true });
  run(python, ["-m", "PyInstaller", "--noconfirm", "--log-level", "WARN", "--distpath", resources,
    "--workpath", join(desktop, ".build", "pyinstaller"), join(desktop, "api", "vyuham-api.spec")], { cwd: backend });
}

async function buildWeb() {
  const env = {
    ...process.env,
    VYUHAM_DESKTOP: "1",
    BACKEND_URL: `http://127.0.0.1:${API_PORT}`,
    BETTER_AUTH_URL: `http://127.0.0.1:${WEB_PORT}`,
    // Feedback, errors and anonymous usage go to PostHog (the public phc_ token from frontend/.env.local or the
    // environment); users can turn usage off in the Help menu. Tells the site it's the desktop build.
    NEXT_PUBLIC_VYUHAM_DESKTOP: "1",
    NEXT_TELEMETRY_DISABLED: "1",
  };
  // Start clean: a build that was stopped halfway can leave a cache Turbopack chokes on.
  rmSync(join(frontend, ".next-desktop"), { recursive: true, force: true });
  // `next build` adds .next-desktop/types to tsconfig.json; put the file back so the repo doesn't change.
  const tsconfig = join(frontend, "tsconfig.json");
  const tsconfigBefore = readFileSync(tsconfig);
  try {
    // next/font downloads the Google fonts during the build, and that download sometimes fails: try a few times.
    for (let attempt = 1; ; attempt++) {
      try {
        run("npx", ["next", "build", "--turbopack"], { cwd: frontend, env });
        break;
      } catch (err) {
        if (attempt === 3) throw err;
        console.warn(`\nBuild attempt ${attempt} failed; retrying (Google Fonts downloads can be flaky).\n`);
      }
    }
  } finally {
    writeFileSync(tsconfig, tsconfigBefore);
  }
  const out = join(frontend, ".next-desktop");
  const standalone = join(out, "standalone");
  const web = join(resources, "web");
  rmSync(web, { recursive: true, force: true });
  cpSync(standalone, web, { recursive: true, dereference: true });
  cpSync(join(out, "static"), join(web, ".next-desktop", "static"), { recursive: true });
  cpSync(join(frontend, "public"), join(web, "public"), { recursive: true });
  // Secrets from the developer's machine never ship: the app passes its own settings at start.
  for (const f of readdirSync(web)) if (f.startsWith(".env")) rmSync(join(web, f));
  await bundleNode();
}

/** The shipped Node.js, and the native SQLite module built for it (`node scripts/build.mjs node` redoes just this). */
async function bundleNode() {
  // The module must match the shipped Node, not whichever Node ran this build.
  run("npx", ["--yes", "prebuild-install@7.1.3", "--runtime", "node", "--target", NODE_VERSION, "--arch", "x64"],
    { cwd: join(resources, "web", "node_modules", "better-sqlite3") });
  await downloadNode();
}

/** node.exe from nodejs.org, checked against the release's published SHA-256 list. */
async function downloadNode() {
  const base = `https://nodejs.org/dist/v${NODE_VERSION}`;
  const sums = await (await fetch(`${base}/SHASUMS256.txt`)).text();
  const expected = sums.split("\n").find((l) => l.endsWith(" win-x64/node.exe"))?.split(/\s+/)[0];
  if (!expected) throw new Error(`No checksum for win-x64/node.exe in ${base}/SHASUMS256.txt`);
  const res = await fetch(`${base}/win-x64/node.exe`);
  if (!res.ok) throw new Error(`Downloading node.exe failed: HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== expected) throw new Error(`node.exe checksum mismatch: expected ${expected}, got ${actual}`);
  const dir = join(resources, "node");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "node.exe"), bytes);
  console.log(`Node.js ${NODE_VERSION} → ${dir} (sha256 verified)`);
}

const what = process.argv[2];
if (what === "api") buildApi();
else if (what === "web") await buildWeb();
else if (what === "node") await bundleNode();
else {
  console.error("usage: node scripts/build.mjs api|web|node");
  process.exit(2);
}
