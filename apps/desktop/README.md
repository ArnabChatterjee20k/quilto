# Quilto as a desktop app

A window made with [Tauri](https://tauri.app) that shows the built web app. The web app has no code for it: `src-tauri/src/page.js` gives the page a `saveFile`, which `apps/web/src/save-file.ts` uses when it is there.

So far the app was only started on Linux. The installers for Mac and Windows were built, but nobody has opened the app on either yet.

The page can do four things more than in a browser: write one file, a picture or a collage, where the person picked in the system's dialog, read the one collage file that the person opened with the app, ask how much room the disk has for photos, and keep small copies of photos in the app's own folder, along with where the faces in them are, so that the same photos open faster. Those take at most 100 MB and can be removed in the app. Quilto leaves 5% of the disk free, but at least 2 GB and at most 10 GB. On Linux it also tells the window when its first picture shows, because until then the window says that Quilto is starting. Its rules don't let it or its workers open another site or reach the network, which `test/window.ts` checks on Linux. The rules are in `src-tauri/capabilities/main.json` and in `csp` in `src-tauri/tauri.conf.json`.

## Collage files

"Save as a file…" in Export writes the whole collage with its photos to one `.quilto` file (`apps/web/src/collage-file.ts`). Opening one copies it among the kept collages, so the file itself is never changed. It opens with a double click, dropped on the window or the app's icon, or with "Open a collage file". The app itself only reads a file that the system handed it, never one that the page names (`src-tauri/src/collage_file.rs`). On Linux, only the `.deb` package tells the system about the ending.

## Build it

On Ubuntu or Debian, first `sudo apt install libwebkit2gtk-4.1-dev librsvg2-dev`. WebKitGTK must be 2.42 or later. Then:

```
npm run build -w @quilto/desktop
xvfb-run npm run check:window -w @quilto/desktop   # Linux only, needs webkit2gtk-driver and xvfb
```

The result is in `src-tauri/target/release/bundle`. For all three systems, run the Desktop workflow on GitHub's Actions page, or publish a release: the installers are attached to it.

## Signing

Nothing is signed yet, so a Mac and Windows warn before the first start. Only the owner of the project can get the certificates.

**Mac.** Needs a paid membership in the Apple Developer Program.

1. Create a "Developer ID Application" certificate and export it as a `.p12` file with a password.
2. Create an app-specific password for the Apple account, for notarization.
3. Add these secrets to the repo: `APPLE_CERTIFICATE` (the `.p12` in base64), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`.
4. In `.github/workflows/desktop.yml`, give the build step an `env` with these six. Tauri then signs and notarizes by itself.

**Windows.** Needs a code signing certificate, or an account with a signing service such as Azure Artifact Signing.

1. Add the certificate's or the service's credentials to the repo's secrets.
2. Set `bundle.windows.signCommand` in `tauri.conf.json` to the command that signs one file, and give the build step the secrets as `env`.

Tauri describes both at <https://tauri.app/distribute/sign/>. Linux packages show no warning.
