<img src="icons/icon.svg" width="72" alt="">

# cawfeeBooru

a little chrome extension that puts a download button on images, so you can grab the original quality with one click.

i made it for myself because the script i was using broke. now it does a lot more than that one did!

## what it does

- puts a download button in the corner of images and videos
- always goes for the original file, not the shrunken preview
- shows a dithered loading bar while it downloads, then turns green on stuff you already have
- opens a small menu on posts with more than one image, so you can save them all or just pick one
- turns pixiv animations into `.webm` videos
- lets you change file names, sort into folders, and move or resize the button, for every site at once or one at a time

## supported sites

**boorus:** danbooru, gelbooru, safebooru, rule34.xxx, rule34.us, rule34vault, rule34 paheal, yande.re, konachan, sakugabooru, sankaku, e621, e926, e6ai, blep.art, zerochan, derpibooru, furbooru, e-shuushuu, aibooru

**art sites:** pixiv, nijie, artstation, behance, wallhaven

**social:** x (twitter), bluesky, reddit, pinterest

**subscriptions:** patreon, subscribestar, onlyfans, fansly

**archives:** pawchive

the subscription sites only work with what your own account can already open. locked posts and copy-protected videos get skipped, so you'll need to actually be subscribed. please don't repost what you save, support the people making it!

## how to install

1. download this repo (code button in the top right, then **download zip**) and unzip it somewhere
2. go to `chrome://extensions` and turn on **developer mode** in the top right
3. click **load unpacked** and pick the folder

that's it! click the coffee cup in your toolbar to open the settings.

**to update:** replace the files, hit the reload arrow on the extension's card, then refresh any tabs you had open.

## if something's not working

- refresh the page first, that fixes most things after an update
- some sites only show certain posts when you're logged in
- sites change their layout all the time, so if a button goes missing, open an issue and tell me which site it was

## what's in here

| file | what it does |
|---|---|
| `content.js` | the site rules and the buttons |
| `page-media.js` | remembers the photo and video links on x, onlyfans and fansly |
| `worker.js` | downloads the files and converts pixiv animations |
| `background.js` | saves everything to your downloads folder |
| `settings.html`, `settings.js`, `defaults.js` | the settings menu |

want to add a site that runs on the same software as one of these? add it to `SITES` in `content.js`, `SITE_LIST` in `defaults.js`, `REFERERS` in `background.js`, and both site lists in `manifest.json`.

nothing you do gets sent to me or anyone else, it only talks to the sites you're downloading from.

## credits

- the first site rules came from [pixiv downloader](https://greasyfork.org/scripts/432150) by ruaruarua (mit)
- [jszip](https://github.com/Stuk/jszip) 3.9.1 (mit)
- [webm-muxer](https://github.com/Vanilagy/webm-muxer) 5.0.3 (mit)

## license

[mit](LICENSE), so do whatever you like with it, just keep the license note in there.
