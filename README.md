# Quilto

<a href="https://arnabchatterjee20k.github.io/quilto/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.jpg">
    <img src="docs/banner-light.jpg" alt="Quilto: all your photos, one collage. Open Quilto">
  </picture>
</a>

Quilto makes a collage of your photos: a handful, or a thousand at once. Your photos never leave your device. The website counts visits, which styles are exported and where people stop, without cookies and without anything of yours in it. The desktop app counts nothing, and neither does the website when the browser asks not to be tracked.

![The Quilto window: a collage of 26 drawings with a blurred background, and presets below it](docs/collage.jpg)

- **Arrange:** choose a layout, such as a grid, rows, a honeycomb or a large picture formed by your photos. In Freeform you move, resize and turn each photo yourself.
- **Style:** start from a preset, or set the background, frames, shadows and colors. Add text, captions and stickers.
- **Tidy up:** crop, swap or replace photos, look at all of them in a list, and undo what you don’t like.
- **Save:** as a PNG or JPEG, to share or to print. You can also save the collage itself as one file and go on with it later or on another device.

![The same window with 1,000 drawings in one collage](docs/1000-photos.jpg)

**[Open Quilto in your browser](https://arnabchatterjee20k.github.io/quilto/)**, there is nothing to install. This is a preview, so expect some rough edges.

## Install it

The apps are on the [releases page](https://github.com/ArnabChatterjee20k/quilto/releases), under “Assets”. They appear there a while after the release itself. If there is none yet, use [Quilto in the browser](https://arnabchatterjee20k.github.io/quilto/).

| Your computer | File | Has anyone tried it? |
|---|---|---|
| Linux, Ubuntu 24.04 or newer | `.deb` or `.AppImage` | Yes |
| Mac | `.dmg` | Not yet, only built |
| Windows | `.exe` | Not yet, only built |

**How to start it**

- **Linux, `.deb`:** the better choice of the two, because a double click on a collage file opens it, too. In a terminal, in the folder with the file, type `sudo apt install ./` and the name of the file, for example `sudo apt install ./Quilto_0.1.0_amd64.deb`. Then Quilto is among your programs.
- **Linux, `.AppImage`:** runs without installing, but a downloaded file isn’t allowed to run at first. Type `chmod +x` and the name of the file, then open it.
- **Mac:** open the `.dmg` and pull Quilto into Applications.
- **Windows:** open the `.exe` and follow it.

The apps aren’t signed. Windows and macOS warn about that, and macOS may refuse to open the app. If you try one on a Mac or Windows, [tell us how it went](https://github.com/ArnabChatterjee20k/quilto/issues).

## Use it in the browser

Open **[arnabchatterjee20k.github.io/quilto](https://arnabchatterjee20k.github.io/quilto/)**. It always has the newest version, and your photos stay on your device there, too.

On a phone you can put it on the home screen, and then it opens like an app. In Safari, tap Share, then “Add to Home Screen”. In Chrome, look in the menu. On an iPhone, the Quilto on the home screen keeps its own collages and doesn’t show those from Safari. To take one along, save it as a file. It still needs the internet to start.

The browser has to be Safari 16.4, Firefox 125, Chrome 111, Edge 111, or a newer one.

Export can also make a short video of your collage. That needs a browser that can make H.264 videos: newer versions of Chrome, Edge and Safari can on most devices. Where yours can’t, the choice isn’t there.

## Where your photos stay

The browser keeps your collages, so they are there again next time: the photos, small copies of them, your settings, and where in each photo the faces are, so nobody's head is cut off. That is a box around each face and nothing else, not who it is. All of it stays on your device, and in the browser it is deleted along with the photo. In the apps, thumbnails of your photos stay after you delete a collage, along with where the faces in them are, at most 100 MB, so that the same photos open faster. “Remove the thumbnails” on the start page or at the end of the settings deletes them.

“New” starts another collage and lists the earlier ones, where you can open or delete them.

A private window forgets the collage when you close it. To be safe, keep your original photos, and save a collage that matters to you as a file: “Export”, then “Save as a file…”.

## Anime styles

“Filters and effects”, then “Anime”, draws your photos anew. Soft, 90s and Manga are Quilto's own. The others are AI models by other people, and they run on your device, so your photos stay there. Each is downloaded the first time you choose it.

| In Quilto | Model | By | License |
|---|---|---|---|
| Storybook | AnimeGANv3, Ghibli c1 | [Asher Chan](https://github.com/TachibanaYoshino/AnimeGANv3) | Non-commercial use only |
| Meadow | AnimeGANv3, Hayao | [Asher Chan](https://github.com/TachibanaYoshino/AnimeGANv3) | Non-commercial use only |
| Clear sky | AnimeGANv3, Shinkai | [Asher Chan](https://github.com/TachibanaYoshino/AnimeGANv3) | Non-commercial use only |
| Cool sky | AnimeGANv2, Shinkai | [Xin Chen](https://github.com/TachibanaYoshino/AnimeGANv2) | Non-commercial use only |
| Ink | AnimeGANv3, Portrait sketch | [Asher Chan](https://github.com/TachibanaYoshino/AnimeGANv3) | Non-commercial use only |
| Big eyes | DCT-Net, anime | [Yifang Men and others, Alibaba](https://github.com/menyifang/DCT-Net) | Apache 2.0 |
| Hand-drawn | DCT-Net, hand-drawn | [Yifang Men and others, Alibaba](https://github.com/menyifang/DCT-Net) | Apache 2.0 |

Quilto is free and earns nothing. Whoever wants to earn money with it has to leave the AnimeGAN styles out, or ask their author first.

## For developers

To run Quilto from your own computer you need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.18 or newer. Then type in a terminal, and open the address that it shows:

```bash
git clone https://github.com/ArnabChatterjee20k/quilto.git
cd quilto
npm install
npm run dev -w @quilto/web
```

The AI models of the anime styles aren’t in there. `npm run anime-models -w @quilto/web` downloads them, about 52 MB.

[AGENTS.md](AGENTS.md) has the layout of the code and the commands. The [desktop app](apps/desktop/README.md) has its own page.
