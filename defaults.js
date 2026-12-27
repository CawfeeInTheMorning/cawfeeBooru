// starting settings. change them from the extension's toolbar button, not here.
const DEFAULT_SETTINGS = {
  filename: '{id}_{artist}_{character}',
  useFolders: false,
  folder: '{site}/{artist}',
  convertPixivAnimations: true,
  // where the button sits (pixels right and down from its usual spot) and its size (percent).
  x: 0,
  y: 0,
  scale: 100,
  // the values above count for every site. this holds what a site has different: name -> values.
  sites: {},
};

// the sites in the settings menu: name used in content.js -> title, addresses.
const SITE_LIST = {
  aibooru: ['aibooru', 'aibooru.online'],
  artstation: ['artstation', 'www.artstation.com'],
  behance: ['behance', 'www.behance.net'],
  blep: ['blep.art', 'blep.art'],
  bluesky: ['bluesky', 'bsky.app'],
  danbooru: ['danbooru', 'danbooru.donmai.us'],
  derpibooru: ['derpibooru', 'derpibooru.org'],
  'e-shuushuu': ['e-shuushuu', 'e-shuushuu.net'],
  e621: ['e621', 'e621.net'],
  e6ai: ['e6ai', 'e6ai.net'],
  e926: ['e926', 'e926.net'],
  fansly: ['fansly', 'fansly.com'],
  furbooru: ['furbooru', 'furbooru.org'],
  gelbooru: ['gelbooru', 'gelbooru.com'],
  konachan: ['konachan', 'konachan.com', 'konachan.net'],
  nijie: ['nijie', 'nijie.info'],
  onlyfans: ['onlyfans', 'onlyfans.com'],
  patreon: ['patreon', 'www.patreon.com'],
  pawchive: ['pawchive', 'pawchive.pw'],
  pinterest: ['pinterest', 'www.pinterest.com', 'www.pinterest.ca', 'www.pinterest.co.uk'],
  pixiv: ['pixiv', 'www.pixiv.net'],
  reddit: ['reddit', 'www.reddit.com'],
  paheal: ['rule34 paheal', 'rule34.paheal.net'],
  rule34us: ['rule34.us', 'rule34.us'],
  rule34: ['rule34.xxx', 'rule34.xxx'],
  rule34vault: ['rule34vault', 'rule34vault.com'],
  safebooru: ['safebooru', 'safebooru.org'],
  sakugabooru: ['sakugabooru', 'www.sakugabooru.com'],
  sankaku: ['sankaku', 'www.sankakucomplex.com', 'sankaku.app'],
  subscribestar: ['subscribestar', 'www.subscribestar.com', 'subscribestar.com', 'www.subscribestar.adult', 'subscribestar.adult'],
  twitter: ['x (twitter)', 'x.com'],
  wallhaven: ['wallhaven', 'wallhaven.cc'],
  'yande.re': ['yande.re', 'yande.re'],
  zerochan: ['zerochan', 'www.zerochan.net'],
};

// the saved settings, complete and in today's form.
function readSettings(saved) {
  const { button, ...settings } = structuredClone({ ...DEFAULT_SETTINGS, ...saved });
  if (button) {
    // saved while only the button had settings for each site.
    Object.assign(settings, button.all);
    settings.sites = button.sites;
  }
  if (!settings.convertPixivAnimations) {
    // used to be one setting for everything. now it belongs to pixiv.
    settings.convertPixivAnimations = true;
    settings.sites.pixiv = { convertPixivAnimations: false, ...settings.sites.pixiv };
  }
  return settings;
}

const settingsFor = ({ sites, ...all }, site) => ({ ...all, ...sites[site] });
