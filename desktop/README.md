# Vyuham for Windows

An Electron window for the live Vyuham web app (https://vyuham-six.vercel.app). The app needs its servers, so this
shell loads the hosted site and every web release shows up here straight away. On top of the website it adds:

- an installer, a Start-menu and desktop shortcut, and the Vyuham icon;
- a window that remembers its size and position;
- a `vyuham://` link so Google and Apple sign-in can finish in your browser (Google blocks embedded sign-in windows);
- an offline screen that retries when the connection comes back;
- automatic updates from this repository's GitHub releases.

This folder is not part of the Vercel build (its Root Directory is `frontend`).

## Run it

```sh
cd desktop
npm install
npm start                                   # against production
VYUHAM_URL=http://localhost:3000 npm start  # against `next dev` (PowerShell: $env:VYUHAM_URL="http://localhost:3000"; npm start)
```

`VYUHAM_URL` only works in development; an installed app always opens production.

## Build the installer

```sh
npm run dist     # → dist/Vyuham-Setup-<version>.exe
```

The installer isn't code-signed yet, so Windows SmartScreen shows "unknown publisher" the first time. Signing needs
a code-signing certificate (set `CSC_LINK` and `CSC_KEY_PASSWORD` before `npm run dist`).

## Release an update

1. Bump `version` in `package.json`.
2. `GH_TOKEN=<token with repo scope> npm run release`. This builds the installer and uploads it, with `latest.yml`,
   to a GitHub release.
3. Installed apps find the new version on their next start and install it when they quit.

## How Google and Apple sign-in work

1. In the app, the Google button opens `/desktop/start?provider=google` in your browser.
2. After Google, `/desktop/handoff` creates a single-use token (3 minutes, stored hashed) and opens
   `vyuham://auth?token=…`.
3. Windows hands the link to the app, which loads `/desktop/finish` in its window; that redeems the token and sets
   the app's own session cookie.

Email and password, two-factor codes and passkeys work inside the app window as usual.

## Security

- The page runs with context isolation and the sandbox on, and no Node.js access.
- The window only shows the app's own site; every other link opens in your browser.
- The page can only ask the shell to open the app's own pages in the browser, through `window.vyuhamDesktop`.
- Camera, microphone, location and other permissions are refused.
