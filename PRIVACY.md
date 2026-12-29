# privacy policy

last updated: december 29, 2026

the short version: stipple doesn't collect anything. there's no account, no tracking, no ads and no server of mine. i can't see what you download, or even that you use it.

## what stays on your computer

stipple saves these in chrome's own storage for extensions:

- **your settings**, like file names, folders, button position and switches
- **which posts you already downloaded**, as the site's name and the post's id. this is what turns the button green
- **your video volume**, only if you turn on "remember video volume"

chrome doesn't sync any of this to your other devices, and stipple doesn't encrypt it, so someone who can use your computer could find it.

two small things last only as long as the tab: the list of posts you came from (if you use the arrow keys switch) and the last reddit image you opened (if you use "open images directly").

the files you save go to your downloads folder. chrome also keeps its own download history, like with any other download.

## what it can see

stipple only runs on the sites listed in [the readme](README.md#supported-sites), plus a few others listed in [the manifest](manifest.json). on those sites it reads the page to find images, videos and post details like the artist's name.

on x, onlyfans and fansly, it also reads the data the site sends to your own browser, because that's where the file links are. on onlyfans and fansly that can include messages with photos or videos in them. it only remembers what it needs to find a file, like links, ids, sizes and usernames, and forgets it when you close or reload the page.

when you open the settings, it checks which site your current tab is on, so it can show that site first. that isn't saved.

## what it sends, and to who

stipple talks to the site you're on and the servers that site uses, mostly to look up a post and download its files. a few things to know:

- **your login:** requests can include your cookies for that site, the same as when you browse it. on sankaku, it also uses the site's login token, and only sends it to sankaku's own server. stipple never saves your logins or sees your passwords
- **where requests come from:** some file servers only answer their own site, so stipple's downloads tell them the request came from that site
- **bluesky:** it asks bluesky's public server about the post. to get the original file, it also looks up where the artist's account is hosted, usually in a public address book called `plc.directory`, then downloads from that host
- **without a click:** three switches make requests by themselves. "full size original" loads the original when you open a post, "dim ai works" asks pixiv about the works on your page, and "load more posts while scrolling" presses patreon's own load more button

those sites have their own privacy policies, and they can see these requests like any other visit.

## what it never does

- send your data to me, advertisers or anyone else
- sell or share anything
- load or run code from the internet

## what the permissions are for

| permission | why |
|---|---|
| `downloads` | saves the files |
| `storage` | remembers the things listed above |
| `activeTab` | checks which site you're on when you open the settings |
| `offscreen` | a hidden page that downloads files and converts animations and gifs |
| `declarativeNetRequestWithHostAccess` | sets the "came from this site" part of downloads, and opens reddit images directly |
| access to the listed sites | shows the buttons and gets the files |

## deleting your data

removing stipple from `chrome://extensions` deletes everything it saved. your downloaded files stay where they are.

## changes and questions

if this policy changes, the new version goes here with a new date, and you can see every older version in the file's history on github.

questions? [open an issue](https://github.com/CawfeeInTheMorning/stipple/issues). issues are public, so leave out anything private.
