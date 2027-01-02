<img src="icons/icon.svg" width="72" alt="">

# stipple

a little chrome extension i put together that puts a download button on images

i made it for myself because the script i was using broke, lmao

## what it does

- puts a download button in the corner of images and videos
- always goes for the original file, not the shrunken preview
- shows a dithered loading bar while it downloads, then turns green on stuff you already have
- opens a small menu on posts with more than one image, so you can save them all or just pick one
- turns pixiv animations into `.webm` videos, and x gifs back into real `.gif` files if you want
- has quality of life switches for some sites, all off until you want them (list below)
- lets you change file names, sort into folders, pick which corner the button sits in, and move or resize it, for every site at once or one at a time

## supported sites

**boorus:** danbooru, gelbooru, safebooru, rule34.xxx, rule34.us, rule34vault, rule34 paheal, yande.re, konachan, sakugabooru, sankaku, e621, e926, e6ai, blep.art, zerochan, derpibooru, furbooru, e-shuushuu, aibooru

**art sites:** pixiv, nijie, artstation, behance, wallhaven

**photo galleries:** e461

**social:** x (twitter), bluesky, reddit, pinterest

**subscriptions:** patreon, subscribestar, onlyfans, fansly

**archives:** pawchive

the subscription sites only work with what your own account can already open. locked posts and copy-protected videos get skipped, so you'll need to actually be subscribed. please don't repost what you save, support the people making it!

## quality of life switches

find these in the settings after picking the site.

- **boorus:** pick a size for the picture on a post (fit to screen, fit to width, or the full size original), dim posts you already downloaded, and remember the video volume. gelbooru, rule34.xxx, safebooru and zerochan also get arrow keys for previous and next
- **x:** hide the grok, premium, calls, ads, creator studio, articles and money tabs, the logo, "what's happening", "who to follow", "live on x" and the grok and premium offers, block premium popups, open home on "following", and call the history tab "bookmarks" again
- **reddit:** open images directly instead of in reddit's viewer page, and hide games, explore, news, popular, ask / answers, premium, trending searches, recent communities, custom feeds and recent posts
- **pixiv:** dim works marked as ai-generated
- **pinterest:** dim shopping pins
- **patreon:** load more posts while you scroll, and hide the sidebar
- **bluesky:** hide the "suggested for you" boxes

## how to install

1. grab `stipple.zip` from the [latest release](https://github.com/CawfeeInTheMorning/stipple/releases/latest) and unzip it somewhere you'll keep it, since chrome runs it from that folder
2. go to `chrome://extensions` and turn on **developer mode** in the top right
3. click **load unpacked** and pick the `stipple` folder

that's it! click the pixel arrow in your toolbar to open the settings. every site has its own light switch in there, in case you don't want the button on it.

**to update:** download the new zip, replace the files in that same folder (your settings stay), hit the reload arrow on the extension's card, then refresh any tabs you had open.

## if something's not working

- refresh the page first, that fixes most things after an update
- some sites only show certain posts when you're logged in
- sites change their layout all the time, so if a button goes missing, open an issue and tell me which site it was

## what's in here

| file | what it does |
|---|---|
| `content.js` | the site rules and the buttons |
| `page-media.js` | remembers the photo and video links on x, onlyfans and fansly |
| `worker.js`, `gif.js` | downloads the files and converts pixiv animations and x gifs |
| `extras.js` | the quality of life switches: hides, dims and tidies parts of the sites |
| `background.js` | saves everything to your downloads folder |
| `settings.html`, `settings.js`, `defaults.js` | the settings menu |

want to add a site that runs on the same software as one of these? add it to `SITES` in `content.js`, `SITE_LIST` in `defaults.js`, `REFERERS` in `background.js`, and all three site lists in `manifest.json` (both long ones under `content_scripts`, and `host_permissions`).

## privacy

nothing you do gets sent to me. stipple only talks to the sites you use it on and the servers they use. the details are in the [privacy policy](PRIVACY.md).

## credits

- the first site rules came from [pixiv downloader](https://greasyfork.org/scripts/432150) by ruaruarua (mit)
- [jszip](https://github.com/Stuk/jszip) 3.9.1 (mit)
- [webm-muxer](https://github.com/Vanilagy/webm-muxer) 5.0.3 (mit)
- [gifenc](https://github.com/mattdesl/gifenc) 1.0.3 (mit)

## license

[mit](LICENSE), so do whatever you like with it, just keep the license note in there.
