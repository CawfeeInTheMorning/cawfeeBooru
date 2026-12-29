# privacy policy

last updated: december 29, 2026

i don't collect anything. there's no account, no tracking, no ads, and i don't even have a server to send stuff to. i have no idea what you download, and honestly i'd like to keep it that way lol

that's pretty much it, but here's everything stipple does if you're curious.

## what it saves

all of this stays on your computer, in chrome's storage for extensions:

- **your settings**
- **which posts you've downloaded**, just the site and the post's id, so the button knows when to turn green
- **your video volume**, but only if you turn on "remember video volume"

it isn't encrypted and it doesn't sync anywhere, so the only person who could dig it up is someone using your computer.

if you use the arrow keys or "open images directly" switches, your tab also remembers the list you came from or the last reddit image you opened. that's gone once you close the tab.

your downloads go in your downloads folder like normal, and they show up in chrome's download history too.

## what it can see

stipple only runs on [the sites it supports](README.md#supported-sites), plus a few extra listed in [the manifest](manifest.json). it looks through the page for images, videos and stuff like the artist's name, so it knows what to download and what to call it.

x, onlyfans and fansly are a bit different. the file links aren't on the page itself, so stipple reads the data those sites send to your browser. on onlyfans and fansly, that can include messages that have photos or videos in them. i know that sounds sketchy, but it only holds onto what it needs to find the files (links, ids, sizes and usernames), and it forgets all of it when you close or reload the page.

opening the settings also checks which site you're on, so it can jump to that one. it doesn't save that.

## who it talks to

just the site you're on and the servers that site uses, to look up posts and grab the files. some things worth knowing:

- **it uses your login.** if you're logged in, downloads use your cookies for that site, same as when you're browsing. sankaku also needs its login token, which only goes to sankaku. stipple never saves your logins, and it never sees your passwords
- **it says it came from the site.** some file servers ignore you otherwise, so downloads get labeled as coming from the site itself
- **bluesky does a lil extra.** it asks bluesky about the post, looks up where the artist's account lives (usually in a public address book called `plc.directory`), then gets the original from there
- **there are three switches that do things without a click.** "full size original" loads the original when you open a post, "dim ai works" asks pixiv about the works on your page, and "load more posts while scrolling" presses patreon's load more button for you. they're all off unless you turn them on

the sites can see these requests like any other visit, and what they do with that is up to their own privacy policies.

## what it'll never do

- send your data to me, advertisers or anyone else
- sell or share anything
- load or run code from the internet

## why it needs those permissions

| permission | what it's for |
|---|---|
| `downloads` | saving your files, kind of the whole point |
| `storage` | remembering the stuff up above |
| `activeTab` | seeing which site you're on when you open the settings |
| `offscreen` | a hidden page that does the downloading and converts animations and gifs |
| `declarativeNetRequestWithHostAccess` | labeling downloads as coming from the site, and opening reddit images directly |
| access to the sites | showing the buttons and getting the files |

## getting rid of it all

remove stipple from `chrome://extensions` and everything it saved goes with it. the files you downloaded stay put.

## if something changes

i'll update this page and the date at the top. github keeps all the old versions, so you can always see what changed.

got a question? [open an issue](https://github.com/CawfeeInTheMorning/stipple/issues)! they're public though, so don't put anything private in there.
