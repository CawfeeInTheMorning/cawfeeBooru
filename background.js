// runs in the background: prepares the worker page and saves finished files.

importScripts('defaults.js');

// file servers that only answer when the request looks like it came from the site.
const REFERERS = {
  'i.pximg.net': 'https://www.pixiv.net/',
  'rule34.xxx': 'https://rule34.xxx/',
  'pawchive.pw': 'https://pawchive.pw/',
  'hentaienvy.com': 'https://hentaienvy.com/',
  'zerochan.net': 'https://www.zerochan.net/',
  'subscribestar.com': 'https://www.subscribestar.com/',
  'subscribestar.adult': 'https://www.subscribestar.adult/',
  'd3ts7pb9ldoin4.cloudfront.net': 'https://www.subscribestar.com/', // subscribestar's files
  'donmai.us': 'https://danbooru.donmai.us/',
  'aibooru.online': 'https://aibooru.online/',
  'aibooru.download': 'https://aibooru.online/',
  'derpicdn.net': 'https://derpibooru.org/',
  'furrycdn.org': 'https://furbooru.org/',
  'e-shuushuu.net': 'https://e-shuushuu.net/',
  'wallhaven.cc': 'https://wallhaven.cc/',
  'behance.net': 'https://www.behance.net/',
  'cdn-prod-ccv.adobe.com': 'https://www.behance.net/', // behance's videos
  'artstation.com': 'https://www.artstation.com/',
  'pinimg.com': 'https://www.pinterest.com/',
  'yande.re': 'https://yande.re/',
  'konachan.com': 'https://konachan.com/',
  'konachan.net': 'https://konachan.net/',
  'sakugabooru.com': 'https://www.sakugabooru.com/',
  'safebooru.org': 'https://safebooru.org/',
  'gelbooru.com': 'https://gelbooru.com/',
  'e461.net': 'https://e461.net/',
  'e621.net': 'https://e621.net/',
  'e926.net': 'https://e926.net/',
  'e6ai.net': 'https://e6ai.net/',
  'blep.art': 'https://blep.art/',
  'nijie.net': 'https://nijie.info/',
  'nijie.info': 'https://nijie.info/',
  'r34xyz.b-cdn.net': 'https://rule34vault.com/',
  'paheal-cdn.net': 'https://rule34.paheal.net/',
  'rule34.us': 'https://rule34.us/',
  'sankakucomplex.com': 'https://www.sankakucomplex.com/',
  'twimg.com': 'https://x.com/',
  'redd.it': 'https://www.reddit.com/',
  'patreon.com': 'https://www.patreon.com/',
  'patreonusercontent.com': 'https://www.patreon.com/',
  'onlyfans.com': 'https://onlyfans.com/',
  'fansly.com': 'https://fansly.com/',
};

async function setReferers() {
  const existing = await chrome.declarativeNetRequest.getSessionRules();
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: existing.map((rule) => rule.id),
    addRules: Object.entries(REFERERS).map(([domain, value], i) => ({
      id: i + 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'Referer', operation: 'set', value }],
      },
      condition: {
        requestDomains: [domain],
        initiatorDomains: [chrome.runtime.id], // only this extension's own requests
        resourceTypes: ['xmlhttprequest'],
      },
    })),
  });
}

// reddit's picture server sends browsers a whole page, unless they only ask for a picture.
const DIRECT_IMAGES = 1;
async function setDirectImages(saved) {
  const { directImages } = settingsFor(readSettings(saved), 'reddit');
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [DIRECT_IMAGES],
    addRules: !directImages ? [] : [{
      id: DIRECT_IMAGES,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'Accept', operation: 'set', value: 'image/avif,image/webp,*/*' }],
      },
      condition: {
        requestDomains: ['redd.it'],
        excludedRequestDomains: ['v.redd.it'],
        resourceTypes: ['main_frame'],
      },
    }],
  });
}
chrome.storage.onChanged.addListener(({ settings }) => {
  if (settings) setDirectImages(settings.newValue);
});
chrome.runtime.onInstalled.addListener(async () => {
  setDirectImages((await chrome.storage.local.get('settings')).settings);
});

async function openWorker() {
  await setReferers();
  const open = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (open.length) return;
  await chrome.offscreen.createDocument({
    url: 'worker.html',
    reasons: ['BLOBS'],
    justification: 'Fetch image files and convert Pixiv animations before saving them.',
  });
}
let opening = null;
function prepare() {
  opening ||= openWorker().finally(() => { opening = null; });
  return opening;
}

// saves a file and waits until it is fully written.
function save(url, filename) {
  return new Promise((resolve, reject) => {
    let id = null;
    const check = async () => {
      if (id === null) return;
      const [item] = await chrome.downloads.search({ id });
      if (!item || item.state === 'in_progress') return;
      chrome.downloads.onChanged.removeListener(check);
      if (item.state === 'complete') resolve();
      else reject(new Error(`Chrome could not save the file (${item.error}).`));
    };
    chrome.downloads.onChanged.addListener(check);
    chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false }).then(
      (newId) => { id = newId; check(); },
      (error) => {
        chrome.downloads.onChanged.removeListener(check);
        reject(error);
      }
    );
  });
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const task =
    message.type === 'prepare' ? prepare()
      : message.type === 'save' && !sender.tab ? save(message.url, message.filename)
        : null;
  if (!task) return false;
  task.then(() => reply({ ok: true }), (error) => reply({ error: error.message }));
  return true; // reply comes later
});
