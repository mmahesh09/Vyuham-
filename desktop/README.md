# Vyuham for Windows

The whole Vyuham workspace on your computer. It needs no internet and no servers, and your workspace data never
leaves the PC. Only feedback and anonymous usage are sent (see [What reaches the Vyuham team](#what-reaches-the-vyuham-team)).

## What runs

Opening Vyuham starts two programs in the background, both reachable only from this computer (127.0.0.1):

| Program | What it is | Port |
|---|---|---|
| `resources/api/vyuham-api.exe` | The Python API (FastAPI, DuckDB), bundled with PyInstaller. It updates the database first. | 47821 |
| `resources/web/server.js` | The Next.js site and sign-in, run by the bundled Node.js 24 LTS (`resources/node/node.exe`). | 47820 |

The window opens once both answer. Quitting Vyuham stops them. If a port is taken, for example by a second copy of
Vyuham, the window says so and offers **Try again**.

## Your data

Everything lives in `%APPDATA%\Vyuham`. **File → Open data folder** in the app goes there.

- `vyuham.db`: one SQLite database for the API and sign-in (accounts, workspaces, dashboards, saved queries)
- `data\`: uploaded datasets as Parquet files
- `config.json`: secrets made on first start, encrypted with Windows' data protection. **Don't delete it:** saved
  database passwords can't be read without it.
- `logs\api.log`, `logs\web.log`: where to look when something won't start (**File → Open logs**)

To back up, quit Vyuham and copy the folder. Uninstalling keeps it.

## What reaches the Vyuham team

Your workspace data (datasets, queries, dashboards, account) never leaves the PC. Three things are sent to PostHog
so the team can learn from testers without running servers for them:

- **Feedback** you write on Profile → *How are we doing?* (also under **Help → Send feedback**): the rating, the
  comment and the app version, tagged with a random install id rather than your name or email. Written offline,
  it waits and goes out on the next start (`frontend/src/lib/cloud-feedback.ts`).
- **Anonymous usage**: pages opened and clicks, tagged `app: desktop`, never identified by email or name.
- **Errors** in the app window.

**Help → Send anonymous usage data** turns off usage and errors. Feedback is still sent, because you send it on
purpose. The setting lives in `settings.json`.

## Sign-in

Sign-in is email and password, stored on this PC. No email is sent, so email confirmation and password-reset
emails don't arrive. Google and Apple sign-in, AI features and the Chromium PDF fallback are off.

## Build

You need `backend/.venv` with `backend/requirements.txt` installed, and `npm install` run in `frontend/` and here.

```sh
cd desktop
npm install
npm run build:api   # PyInstaller → resources/api      (a few minutes)
npm run build:web   # Next.js standalone → resources/web (needs internet for fonts)
npm start           # run it from source
npm run dist        # → dist/Vyuham-Setup-<version>.exe
```

`build:web` builds the frontend with `VYUHAM_DESKTOP=1` into `frontend/.next-desktop`. That's standalone output,
with no type or lint gate (CI runs those) and no analytics. It never touches the `.next` folder that `next dev` uses.
The ports are fixed because the `/api` rewrite is baked in at build time.

The installer isn't code-signed, so Windows SmartScreen shows "unknown publisher" the first time. Click
**More info → Run anyway**. Signing needs a code-signing certificate (`CSC_LINK`, `CSC_KEY_PASSWORD`).

## Release an update

1. Bump `version` in `package.json`.
2. `GH_TOKEN=<token with repo scope> npm run release`. This builds the installer and uploads it, with `latest.yml`,
   to a GitHub release.
3. Installed apps find the new version on their next start and install it when they quit.

## Security

- The page runs with context isolation and the sandbox on, and with no Node.js access.
- The window only shows Vyuham's own local pages. Every other link opens in your browser.
- Camera, microphone, location and other permissions are refused.
- The API and the site listen on 127.0.0.1 only, so other computers on the network can't reach them.
