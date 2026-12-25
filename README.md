# Quilto

Quilto makes a collage of your photos: a handful, or a thousand at once. Your photos never leave your device.

![The Quilto window: a collage of 26 drawings with a blurred background, and presets below it](docs/collage.jpg)

- **Arrange:** choose a layout, such as a grid, rows, a honeycomb or a large picture formed by your photos. In Freeform you move, resize and turn each photo yourself.
- **Style:** start from a preset, or set the background, frames, shadows and colors. Add text, captions and stickers.
- **Tidy up:** crop, swap or replace photos, look at all of them in a list, and undo what you don’t like.
- **Save:** as a PNG or JPEG, to share or to print. You can also save the collage itself as one file and go on with it later or on another device.

![The same window with 1,000 drawings in one collage](docs/1000-photos.jpg)

This is a preview, so expect some rough edges.

## Install it

The apps are on the [releases page](https://github.com/ArnabChatterjee20k/quilto/releases), under “Assets”. They appear there a while after the release itself. If there is none yet, use Quilto in the browser.

| Your computer | File | Has anyone tried it? |
|---|---|---|
| Linux, Ubuntu 24.04 or newer | `.deb` or `.AppImage` | Yes |
| Mac | `.dmg` | Not yet, only built |
| Windows | `.exe` | Not yet, only built |

The apps aren’t signed. Windows and macOS warn about that, and macOS may refuse to open the app. If you try one on a Mac or Windows, [tell us how it went](https://github.com/ArnabChatterjee20k/quilto/issues).

## Use it in the browser

There is no website with Quilto yet, so it runs from your own computer. You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.18 or newer. Then type in a terminal:

```bash
git clone https://github.com/ArnabChatterjee20k/quilto.git
cd quilto
npm install
npm run dev -w @quilto/web
```

Open the address that it shows. The browser has to be Safari 16.4, Firefox 125, Chrome 111, Edge 111, or a newer one.

## Where your photos stay

The browser keeps your collages, so they are there again next time: the photos, small copies of them, your settings, and where in each photo the faces are, so nobody's head is cut off. That is a box around each face and nothing else, not who it is. All of it stays on your device, and it is deleted along with the photo. “New” starts another collage and lists the earlier ones, where you can open or delete them.

A private window forgets the collage when you close it. To be safe, keep your original photos, and save a collage that matters to you as a file: “Export”, then “Save as a file…”.

## For developers

[AGENTS.md](AGENTS.md) has the layout of the code and the commands. The [desktop app](apps/desktop/README.md) has its own page.
