# cawfeeBooru

A Chrome extension that adds one-click, original-quality download buttons to booru sites.

- A Download button on the image of every post
- A small button on every thumbnail
- Live download percentage, and a green check on posts you already have
- On posts with several images (Pixiv, Nijie, X), a menu to save them all or pick just one
- Turns Pixiv animations into `.webm` videos
- Custom file names and optional sorting into folders (click the toolbar icon)
- Every setting, such as the button position and size, works for all sites at once or for each site

## Install

1. Download or clone this repository and keep the folder somewhere permanent.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the folder.

To update, replace the files, click the reload arrow on the extension's card, and refresh any open tabs.

## Supported sites

Pixiv, Danbooru, Gelbooru, Safebooru, rule34.xxx, rule34.us, rule34vault, rule34.paheal, yande.re,
Konachan, Sakugabooru, e621, e926, e6ai, blep.art, Nijie, Sankaku, X (Twitter)

## Files

| File | What it does |
|---|---|
| `content.js` | Site rules and the buttons |
| `x-page.js` | Notes the photo and video links that X pages receive |
| `worker.js` | Fetches files and converts Pixiv animations |
| `background.js` | Saves files to Downloads |
| `settings.html`, `settings.js`, `defaults.js` | The settings popup |

To add a site that runs the same software as a supported one, add it to `SITES` in `content.js`,
`SITE_LIST` in `defaults.js`, `REFERERS` in `background.js`, and both site lists in `manifest.json`.

## Credits

Site lookup rules are based on [Pixiv Downloader](https://greasyfork.org/scripts/432150) by ruaruarua (MIT).
Bundled libraries: [JSZip](https://github.com/Stuk/jszip) 3.9.1 (MIT) and
[webm-muxer](https://github.com/Vanilagy/webm-muxer) 5.0.3 (MIT).
