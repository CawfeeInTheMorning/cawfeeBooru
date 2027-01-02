const $ = (id) => document.getElementById(id);
let settings;

let savedTimer;
async function store() {
  await chrome.storage.local.set({ settings });
  $('saved').textContent = 'saved ✓';
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => { $('saved').textContent = ''; }, 1500);
}

// the list of sites. an empty name is "all sites".
let site = '';
const siteRows = [['', ['all sites']], ...Object.entries(SITE_LIST)].map(([name, [title]]) => {
  const row = document.createElement('label');
  const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'site', value: name });
  const text = document.createElement('span');
  row.append(radio, text);
  $('sites').append(row);
  radio.addEventListener('change', () => {
    site = name;
    show();
  });
  return { name, title, radio, text };
});
const sliders = ['x', 'y', 'scale'].map((name) => ({
  name, number: $(name), range: document.querySelector(`[data-for=${name}]`),
}));
const fields = [
  'corner', 'filename', 'useFolders', 'folder', 'convertPixivAnimations', 'enabled',
  'imageSize', 'dimDownloaded', 'rememberVolume', 'arrowKeys',
  'realGifs', 'hideGrok', 'hidePremium', 'hideCalls', 'hideAds', 'hideStudio', 'hideArticles', 'hideMoney', 'hideLogo',
  'hideHappening', 'hideWhoToFollow', 'hideLive', 'hideOffers', 'hidePremiumPopup', 'homeFollowing', 'renameHistory',
  'directImages', 'hideGames', 'hideExplore', 'hideNews', 'hidePopular', 'hideAnswers',
  'hideRedditPremium', 'hideTrending', 'hideRecentCommunities', 'hideCustomFeeds', 'hideRecentPosts',
  'dimAi', 'dimShopping', 'hidePatreonSidebar', 'autoLoadMore', 'hideSuggested',
].map($);
const prop = (field) => (field.type === 'checkbox' ? 'checked' : 'value');
const resets = [...document.querySelectorAll('[data-reset]')];

// ───────────── dither ─────────────
const BLUE = '#3d9bff';
const RED = '#ff4d4d'; // for sites that are switched off
const PIXEL = 2; // size of one dither pixel

// an image of `columns` by `rows` pixels, colored wherever `isOn(x, y)`.
function pixels(columns, rows, color, isOn) {
  const canvas = Object.assign(document.createElement('canvas'), { width: columns, height: rows });
  const ink = canvas.getContext('2d');
  ink.fillStyle = color;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) if (isOn(x, y)) ink.fillRect(x, y, 1, 1);
  }
  return `url(${canvas.toDataURL()})`;
}

// each pattern says how solid (0 to 1) the blue must be before a pixel lights up.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]; // the one in the loading bar
const bayer = (x, y) => (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
const PATTERNS = [
  bayer,
  (x, y) => ([0, 4, 2, 6, 1, 5, 3, 7][y % 8] + 0.5) / 8, // streaks
  (x, y) => (((x + y) % 6) + 0.5) / 6, // diagonal lines
];
// how far the blue reaches in each row of pixels, 0 to 8.
const EDGES = [
  () => 4, // straight
  (y) => y / 2, // slanted
  (y) => 8 - Math.abs(y - 7.5), // pointed
  (y) => 4 + 4 * Math.sin((y / 16) * 2 * Math.PI), // wavy
  (y) => 7.5 - y / 2, // slanted the other way
  (y) => Math.abs(y - 7.5), // notched
  (y) => (y < 8 ? 7 : 1), // stepped
  (y) => 4 + 4 * Math.sin((y / 8) * 2 * Math.PI), // rippled
  (y) => (y < 8 ? 1 : 7), // stepped the other way
  (y) => (y % 8), // saw teeth
  (y) => 7 - (y % 8), // saw teeth the other way
  (y) => Math.abs((y % 8) - 3.5) * 2, // two notches
  (y) => (y % 4 < 2 ? 7 : 2), // blocks
];
// 3 patterns and 13 edges make 39 looks, so every site gets its own.
siteRows.forEach(({ radio }, i) => {
  const pattern = PATTERNS[i % PATTERNS.length];
  const edge = EDGES[i % EDGES.length];
  const isOn = (x, y) => (16 + edge(y) - x - 0.5) / 16 > pattern(x, y);
  radio.parentElement.style.setProperty('--dither', pixels(24, 16, BLUE, isOn));
  radio.parentElement.style.setProperty('--dither-off', pixels(24, 16, RED, isOn));
});

// like the loading bar: the pixels stay in place and light up one by one as the front passes.
function fillSlider(range, color) {
  const scatter = 16; // columns from solid to nothing
  const columns = Math.ceil(range.clientWidth / PIXEL);
  const front = ((range.value - range.min) / (range.max - range.min)) * (columns + scatter);
  range.style.setProperty('--bar', pixels(columns, 8, color, (x, y) => (front - x) / scatter > bayer(x, y)));
}

// ───────────── showing ─────────────
// only counts what "all sites" has too, so not the switch or what is there for one site only.
const shared = resets.flatMap((button) => button.dataset.reset.split(' '));
const hasOwnValues = (name) => shared.some((key) => key in (settings.sites[name] || {}));

// `typingIn` is left alone, so its text does not change under the cursor.
function show(typingIn) {
  const { sites } = settings;
  const values = settingsFor(settings, site);
  for (const { name, number, range } of sliders) {
    range.value = values[name];
    fillSlider(range, values.enabled ? BLUE : RED);
    if (number !== typingIn) number.value = values[name];
  }
  for (const field of fields) {
    if (field !== typingIn) field[prop(field)] = values[field.id];
  }
  document.body.classList.toggle('siteOff', !values.enabled);
  $('folder').disabled = !values.useFolders;
  for (const part of document.querySelectorAll('[data-site]')) part.hidden = part.dataset.site !== site;
  // "all sites" shows what a whole group shares too.
  for (const part of document.querySelectorAll('[data-group]')) {
    part.hidden = Boolean(site) && !SITE_GROUPS[part.dataset.group].includes(site);
  }
  $('boorusTitle').textContent = site ? 'quality of life' : 'quality of life (boorus)';
  $('open').hidden = !site; // "all sites" has no page to go to
  $('enabled').hidden = !site;
  $('enabled').title = values.enabled ? 'download button is on' : 'download button is off';
  $('nameField').hidden = site === 'twitter';
  $('ownNames').hidden = site !== 'twitter';

  for (const { name, title, radio, text } of siteRows) {
    text.textContent = title + (hasOwnValues(name) ? ' •' : '');
    text.classList.toggle('off', sites[name]?.enabled === false);
    radio.checked = name === site;
    if (name !== site) continue;
    $('siteTitle').textContent = title;
    if (site) {
      $('open').href = `https://${SITE_LIST[site][1]}/`;
      $('open').title = `open ${title}`;
      $('open').ariaLabel = `open ${title}`;
    }
  }
  for (const button of resets) {
    const names = button.dataset.reset.split(' ');
    const differs = (own) => names.some((name) => name in (own || {}));
    button.textContent = site ? 'match all sites' : 'reset all';
    button.disabled = site
      ? !differs(sites[site])
      : !Object.values(sites).some(differs) && names.every((name) => settings[name] === DEFAULT_SETTINGS[name]);
  }
  const changed = Object.keys(sites).filter(hasOwnValues).length;
  $('note').textContent = !site && changed
    ? `${changed === 1 ? '1 site has its' : `${changed} sites have their`} own values (•). a change here replaces that value on every site.`
    : '';
}

// ───────────── changing ─────────────
function forget(site, name) {
  const own = settings.sites[site];
  if (!own) return;
  delete own[name];
  if (!Object.keys(own).length) delete settings.sites[site];
}

// "all sites" really means all: it also replaces what single sites had for this value.
function change(name, value, typingIn) {
  if (!site) {
    settings[name] = value;
    for (const each of Object.keys(settings.sites)) forget(each, name);
  } else if (value === settings[name]) {
    forget(site, name);
  } else {
    (settings.sites[site] ??= {})[name] = value;
  }
  show(typingIn);
  store();
}

for (const { name, number, range } of sliders) {
  range.addEventListener('input', () => change(name, Number(range.value)));
  number.addEventListener('input', () => {
    if (number.value === '') return; // still typing
    change(name, Math.round(Math.min(number.max, Math.max(number.min, number.value))), number);
  });
  number.addEventListener('change', () => show());
  for (const arrow of number.nextElementSibling.children) {
    let timer;
    let held = false;
    const step = () => {
      const value = settingsFor(settings, site)[name] + Number(arrow.dataset.step);
      if (value >= number.min && value <= number.max) change(name, value);
    };
    const release = () => clearInterval(timer);
    // holding an arrow keeps counting.
    arrow.addEventListener('pointerdown', (event) => {
      if (event.button) return;
      release();
      held = false;
      timer = setTimeout(() => {
        held = true;
        timer = setInterval(step, 50);
      }, 400);
    });
    for (const type of ['pointerup', 'pointerleave', 'pointercancel']) arrow.addEventListener(type, release);
    arrow.addEventListener('click', () => {
      if (!held) step();
      held = false;
    });
  }
}
for (const field of fields) {
  field.addEventListener('input', () => {
    const value = field[prop(field)];
    change(field.id, typeof value === 'string' ? value.trim() || DEFAULT_SETTINGS[field.id] : value, field);
  });
  field.addEventListener('change', () => show());
}
for (const button of resets) {
  button.addEventListener('click', () => {
    for (const name of button.dataset.reset.split(' ')) {
      change(name, site ? settings[name] : DEFAULT_SETTINGS[name]);
    }
  });
}

// ───────────── start ─────────────
(async () => {
  settings = readSettings((await chrome.storage.local.get('settings')).settings);
  // start on the site in the current tab.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const host = tab?.url && new URL(tab.url).hostname;
  site = Object.keys(SITE_LIST).find((name) => SITE_LIST[name].slice(1).includes(host)) || '';
  show();
  siteRows.find(({ name }) => name === site).radio.parentElement.scrollIntoView({ block: 'center' });
})();
