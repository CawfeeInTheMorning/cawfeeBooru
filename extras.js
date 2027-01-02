// the quality of life switches: hides, dims and tidies parts of the sites, as chosen in the
// settings. starts before the page shows up, so nothing flashes by first.
(async () => {
  'use strict';
  const siteName = Object.keys(SITE_LIST).find((name) => SITE_LIST[name].slice(1).includes(location.hostname));
  if (!siteName) return;
  const isBooru = SITE_GROUPS.boorus.includes(siteName);

  // ───────────── hiding ─────────────
  // setting -> what it hides. all of it is plain css, so it also works on parts that load later.
  const places = ':is(nav, header, [role="menu"])'; // x's sidebar, and the menu behind "more"
  const tab = (...links) => `${places} a:is(${links.map((link) => `[href${link}"]`).join(', ')})`;
  // a tab at the top of reddit's sidebar, by its name or by where it goes.
  const redditTab = (id, link) => `#${id}, :host(left-nav-top-section) :is(li:has(a[href="${link}"]), a[href="${link}"])`;
  // a part of reddit's sidebar that folds open and shut, with the line below it.
  const redditFold = (id) => {
    const fold = `faceplate-expandable-section-helper:has(> details > summary[aria-controls="${id}"])`;
    return `${fold}, ${fold} + hr`;
  };
  const HIDE = {
    twitter: {
      hideGrok: tab('="/i/grok', '^="/i/grok?', '^="https://grok.com/'),
      hidePremium: tab('="/i/premium', '^="/i/premium?', '^="/i/premium_sign_up'),
      hideCalls: tab('="/i/calls', '^="/i/calls?'),
      hideAds: tab('^="https://ads.x.com', '^="https://ads.twitter.com'),
      hideStudio: tab('$="/creators/studio', '*="/creators/studio?', '*="/creators/studio/'),
      // the whole link, because profiles have an articles tab of their own.
      hideArticles: tab('="/compose/articles', '^="/compose/articles?', '^="/compose/articles/'),
      hideMoney: tab('="/i/money', '^="/i/money?', '^="/i/money/', '^="https://money.x.com'),
      // the logo links to the home page like the home tab does, but only the logo has this drawing.
      // the second one is for x's older layout.
      hideLogo: 'a[href="/home"]:has(svg[viewBox="0 0 240 240"]), header h1 a[href="/home"]',
      hideHappening: '[data-stipple-box="happening"]',
      hideWhoToFollow: '[data-stipple-box="follow"]',
      hideLive: '[data-stipple-card="live"]',
      hideOffers: '[data-stipple-card="offer"]',
      hidePremiumPopup: '[data-stipple-popup]',
    },
    reddit: {
      hideGames: 'faceplate-tracker[noun="games_drawer"], faceplate-tracker[noun="games_drawer"] + hr, left-nav-games-section, games-section-badge-controller, a[href*="/r/GamesOnReddit"]',
      hideExplore: '#explore-communities, a[href="/explore"], a[href="/explore/"], a[href^="/explore/?"], a[href^="/explore?"]',
      hideNews: redditTab('news-posts', '/news/'),
      hidePopular: redditTab('popular-posts', '/r/popular/'),
      hideAnswers: '#answers-nav-button, #answers-suggested-queries-m3, a[href^="/answers"], faceplate-tracker[noun="gen_guides_sidebar"]',
      hideRedditPremium: 'a[href^="/premium"], a[href^="https://www.reddit.com/premium"]',
      hideTrending: '#reddit-trending-searches-partial-container, div:has(> #reddit-trending-searches-partial-container)',
      hideRecentCommunities: `#recent-communities-section, reddit-recent-pages, reddit-recent-pages + hr, left-nav-recent-communities, ${redditFold('RECENT')}`,
      hideCustomFeeds: `left-nav-multireddits-controller, ${redditFold('multireddits_section')}`,
      hideRecentPosts: 'recent-posts',
    },
    bluesky: {
      // the box is found by the row of profile cards in it, so it works in every language.
      // the second one is for bluesky's newer version of the same box.
      hideSuggested: [
        'div:has(> div > div > div > [data-testid^="profileCard-"] > [data-testid="CardOuter"])',
        'div:has(> div > [data-testid="suggestedFollowsGallery"])',
      ].join(', '),
    },
    patreon: { hidePatreonSidebar: '#main-app-navigation' },
  }[siteName] || {};
  // the logo leaves its space behind, so the tabs below it stay where they are.
  const hide = (name) => (name === 'hideLogo' ? 'visibility: hidden' : 'display: none');
  // that space must not take clicks: not the parts inside the logo, and not the box around it.
  const NO_LOGO_CLICKS = `
    :is(${HIDE.hideLogo}) * { visibility: hidden !important; }
    :is(${HIDE.hideLogo}), :is(${HIDE.hideLogo}) *,
    :is(h1, div):has(> a[href="/home"]:only-child svg[viewBox="0 0 240 240"]),
    header h1:has(> a[href="/home"]:only-child) { pointer-events: none !important; }`;

  const sheet = new CSSStyleSheet();
  const DIM = `
    [data-stipple-dim] { opacity: .25 !important; transition: opacity .15s; }
    [data-stipple-dim]:hover { opacity: 1 !important; }`;
  // the size chosen for the picture on a post. content.js marks the picture.
  const SIZES = `
    [data-stipple-size] { width: auto !important; height: auto !important; min-width: 0 !important; min-height: 0 !important; }
    [data-stipple-size="screen"] { max-width: 100% !important; max-height: calc(100vh - 16px) !important; }
    [data-stipple-size="width"] { max-width: 100% !important; max-height: none !important; }
    [data-stipple-size="full"] { max-width: none !important; max-height: none !important; }`;

  let settings;
  function readChanges(saved) {
    settings = settingsFor(readSettings(saved), siteName);
    const hidden = Object.keys(HIDE).filter((name) => settings[name]);
    sheet.replaceSync(
      hidden.map((name) => `${HIDE[name]} { ${hide(name)} !important; }`).join('\n') +
      (settings.hideLogo ? NO_LOGO_CLICKS : '') + DIM + SIZES
    );
  }

  // marks exactly these elements, and takes the mark off all others.
  function mark(name, elements, value = '') {
    const wanted = new Set(elements);
    for (const el of document.querySelectorAll(`[${name}${value && `="${value}"`}]`)) {
      if (!wanted.has(el)) el.removeAttribute(name);
    }
    for (const el of wanted) if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  // ───────────── x ─────────────
  // the boxes in the right column have no names of their own, so they are found by the
  // "show more" link at their end, or by their title.
  const BOXES = {
    hideHappening: ['happening', 'a[href="/explore"], a[href^="/explore/"], [data-testid="trend"]',
      /^(What[’']s happening|Trends for you|Trending now|Today[’']s News)$/i],
    hideWhoToFollow: ['follow', 'a[href^="/i/connect_people"]', /^(Who to follow|You might like)$/i],
  };
  const COLUMN = ':is(main ~ aside, [data-testid="sidebarColumn"])';
  const isFrame = (el) => parseFloat(getComputedStyle(el).borderTopLeftRadius) >= 8;
  // whether a rounded frame in the right column is this box, and nothing else besides.
  function isBox(el, [name, links, title]) {
    const has = (part) => Boolean(el.querySelector(part));
    const text = el.textContent.trim();
    // the title is followed by the rest of the text here, so only the start has to fit.
    const starts = new RegExp(title.source.replace(/\$$/, ''), 'i').test(text);
    return isFrame(el) && (starts || has(links)) && !has('article, nav, input') &&
      !Object.values(BOXES).some(([other, its]) => other !== name && has(its));
  }
  // x's stories and people can have titles of their own, so the frame says where a box ends.
  function findFrames(box) {
    const frames = new Set();
    for (const start of document.querySelectorAll(`${COLUMN} :is(a[href], button)`)) {
      let frame = null;
      for (let el = start; el && !el.matches(COLUMN); el = el.parentElement) {
        if (el.offsetWidth >= 250 && el.offsetWidth <= 450 && isBox(el, box)) frame = el; // the outermost one counts
      }
      if (frame) frames.add(frame);
    }
    return frames;
  }
  const holdsMore = (box) => box.querySelectorAll('h2').length > 1; // more than one box, while they load
  function findBoxes([, links, title]) {
    const titles = [...document.querySelectorAll('h1, h2, h3')].filter((el) => title.test(el.textContent.trim()));
    const boxes = [];
    for (const start of [...titles, ...document.querySelectorAll(links)]) {
      if (start.closest('nav, header, article, [role="menu"], [role="tablist"], [role="dialog"]')) continue;
      // up to the smallest part that has a title and more than that.
      let box = start;
      while (box && !(box.querySelector('h1, h2, h3') && box.querySelector('a[href], button'))) box = box.parentElement;
      // the right column is narrow. anything wider is a page about the same thing.
      const width = box?.getBoundingClientRect().width;
      if (!box || holdsMore(box) || width > 450 || box.matches('body, main') || box.querySelector('article, nav, input')) continue;
      boxes.push(box);
    }
    return boxes;
  }

  // the cards for live shows and for x's own offers (grok, premium) in the right column. these
  // are found by their rounded frame, and told apart by where their links go.
  const LIVE = 'a[href^="/i/spaces/"], a[href^="/i/broadcasts/"]';
  const OTHER = 'a[href^="/explore"], a[href^="/i/connect_people"], a[href^="/search"], a[href*="/status/"], [data-testid="trend"], article, nav, input';
  const isProfile = (link) => /^\/\w{1,15}\/?$/.test(link.getAttribute('href'));
  const CARDS = {
    hideLive: ['live', (card) =>
      !card.querySelector(OTHER) && (card.querySelector(LIVE) || /^\s*Live on X/.test(card.textContent))],
    hideOffers: ['offer', (card) =>
      !card.querySelector(`${OTHER}, ${LIVE}`) && ![...card.querySelectorAll('a[href]')].some(isProfile) &&
      card.querySelector('a[href], button') && /Grok|Premium/.test(card.textContent)],
  };
  function findCards() {
    const cards = new Set();
    for (const start of document.querySelectorAll(`${COLUMN} :is(a[href], button)`)) {
      let card = null;
      for (let el = start; el && !el.matches(COLUMN); el = el.parentElement) {
        if (el.offsetWidth < 250 || el.offsetWidth > 450 || el.offsetHeight < 90) continue;
        if (isFrame(el)) card = el; // the outermost one counts
      }
      if (card) cards.add(card);
    }
    return [...cards];
  }

  // stops clicks that land on the hidden logo, in case something around it takes them.
  function skipLogo(event) {
    if (!settings.hideLogo) return;
    for (const logo of document.querySelectorAll(HIDE.hideLogo)) {
      const { left, right, top, bottom } = logo.getBoundingClientRect();
      const inside = event.clientX >= left && event.clientX < right && event.clientY >= top && event.clientY < bottom;
      // something else on top, like an open menu, still works.
      if (!inside || !(event.target.contains(logo) || logo.contains(event.target))) continue;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }

  // popups about buying premium that open by themselves. ones that open right after a click or
  // a key press were asked for, so those stay.
  const POPUP = '[role="dialog"], [role="alertdialog"], dialog[open]';
  const startPath = location.pathname;
  let lastInput = -Infinity;
  const popups = new WeakMap(); // popup -> when it opened by itself, or null if it was asked for
  function closeOffers() {
    if (!settings.hidePremiumPopup) return;
    // opening the premium page itself from a link or bookmark is fine too.
    if (/^\/i\/(premium|verified)/.test(startPath) && location.pathname === startPath) return;
    for (const popup of document.querySelectorAll(POPUP)) {
      if (!popups.has(popup)) popups.set(popup, performance.now() - lastInput < 1500 ? null : performance.now());
      const opened = popups.get(popup);
      if (opened === null) continue;
      // posts, forms and settings can mention premium too. those are left alone.
      if (!/Premium/.test(popup.textContent) || popup.querySelector('article, input, textarea, [role="textbox"]') ||
          /^\/(settings|compose|messages|i\/chat)|\/status\//.test(location.pathname)) continue;
      // hidden while it closes. if that does not work it comes back, so the page is never stuck.
      const tries = Number(popup.dataset.stippleTries || 0);
      popup.toggleAttribute('data-stipple-popup', tries < 5);
      if (tries >= 5) continue;
      popup.dataset.stippleTries = tries + 1;
      const buttons = [...popup.querySelectorAll('button, [role="button"]')];
      const close =
        buttons.find((el) => /^(close|dismiss)$/i.test(el.getAttribute('aria-label') || '') || el.matches('[data-testid="app-bar-close"]')) ||
        buttons.find((el) => /^(maybe later|no thanks|not now|not interested|dismiss|close)$/i.test(el.textContent.trim())) ||
        buttons.find((el) => !el.textContent.trim() && el.querySelector('svg')); // the x, in other languages
      if (close) close.click();
      else popup.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      setTimeout(closeOffers, 300);
    }
  }

  let homeOpened = false; // whether "following" was picked since coming to the home page
  function openFollowing() {
    if (location.pathname !== '/home') homeOpened = false;
    if (homeOpened || location.pathname !== '/home') return;
    const following = document.querySelector('[data-pinned-timeline="following"]') ||
      document.querySelectorAll('[data-testid="primaryColumn"] [role="tablist"] a[href="/home"]')[1];
    if (!following) return;
    homeOpened = true; // only once, so "for you" can still be picked by hand
    const chosen = following.closest('[aria-selected]') || following.querySelector('[aria-selected]');
    if (chosen?.getAttribute('aria-selected') !== 'true') following.click();
  }

  // the history tab opens on bookmarks, so only its name has to change. the words themselves
  // are swapped, not the parts around them, so the page does not notice.
  const renamed = new Set(); // what was changed, to put it back when switched off
  function renameHistory() {
    if (settings.renameHistory) {
      for (const link of document.querySelectorAll(`${places} a[href]`)) {
        if (!/^\/(i\/)?(history|bookmarks)\b/.test(link.getAttribute('href'))) continue;
        const words = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
        const names = ['aria-label', 'title'].flatMap((name) => link.getAttributeNode(name) || []);
        while (words.nextNode()) names.push(words.currentNode);
        for (const name of names) {
          if (name.nodeValue.trim() !== 'History') continue;
          name.nodeValue = 'Bookmarks';
          renamed.add(name);
        }
      }
    }
    for (const name of renamed) {
      const inPage = (name.ownerElement || name).isConnected;
      if (inPage && settings.renameHistory) continue;
      if (inPage && name.nodeValue === 'Bookmarks') name.nodeValue = 'History';
      renamed.delete(name);
    }
  }

  function tidyX() {
    for (const [name, box] of Object.entries(BOXES)) {
      // a hidden box has no width, so keep the ones already found.
      const known = [...document.querySelectorAll(`[data-stipple-box="${box[0]}"]`)]
        .filter((el) => !holdsMore(el) || isBox(el, box));
      mark('data-stipple-box', settings[name] ? [...known, ...findBoxes(box), ...findFrames(box)] : [], box[0]);
    }
    const cards = settings.hideLive || settings.hideOffers ? findCards() : [];
    for (const [name, [kind, fits]] of Object.entries(CARDS)) {
      const known = document.querySelectorAll(`[data-stipple-card="${kind}"]`);
      mark('data-stipple-card', settings[name] ? [...known, ...cards].filter(fits) : [], kind);
    }
    if (settings.homeFollowing) openFollowing();
    renameHistory();
    closeOffers();
  }

  // ───────────── reddit ─────────────
  // pictures opened in a tab of their own land on a page of reddit's with the picture in it.
  // background.js asks for the picture itself. this leaves that page if it opens anyway.
  function leaveViewer() {
    if (location.pathname !== '/media') return;
    const target = new URLSearchParams(location.search).get('url');
    let picture;
    try {
      picture = new URL(target);
    } catch {
      return;
    }
    if (picture.protocol !== 'https:' || !/(^|\.)redd\.it$/.test(picture.hostname)) return;
    // if reddit sends us right back, stay, instead of going around in circles.
    const last = JSON.parse(sessionStorage.getItem('stipple:viewer') || '{}');
    if (last.target === target && Date.now() - last.time < 10000) return;
    sessionStorage.setItem('stipple:viewer', JSON.stringify({ target, time: Date.now() }));
    location.replace(picture.href);
  }

  // reddit builds parts of its page out of sealed boxes that css does not reach into, so
  // those get the same styles one by one.
  const SEALED = 'reddit-search-large, reddit-sidebar-nav, left-nav-top-section, reddit-recent-pages, reddit-header-large, shreddit-app';
  function openSealed(parent) {
    for (const el of parent.querySelectorAll(SEALED)) {
      const inside = chrome.dom.openOrClosedShadowRoot(el);
      if (!inside) continue;
      if (!inside.adoptedStyleSheets.includes(sheet)) inside.adoptedStyleSheets = [...inside.adoptedStyleSheets, sheet];
      openSealed(inside);
    }
  }
  function tidyReddit() {
    openSealed(document);
    // the "ask" button in the search bar is switched on by the page itself.
    for (const bar of document.querySelectorAll('reddit-search-large')) {
      if (settings.hideAnswers && bar.hasAttribute('show-ask-button')) {
        bar.dataset.stippleAsk = bar.getAttribute('show-ask-button');
        bar.removeAttribute('show-ask-button');
      } else if (!settings.hideAnswers && 'stippleAsk' in bar.dataset) {
        bar.setAttribute('show-ask-button', bar.dataset.stippleAsk);
        delete bar.dataset.stippleAsk;
      }
    }
  }

  // ───────────── patreon ─────────────
  let lastLoad = 0;
  function loadMore() {
    if (!settings.autoLoadMore || Date.now() - lastLoad < 1500) return;
    const button = [...document.querySelectorAll('button')].find((el) =>
      /^(load|see|show) more( posts)?$/i.test(el.textContent.trim()) &&
      !/^(see|show) more$/i.test(el.textContent.trim()) && // that one opens long texts
      !el.disabled && el.getAttribute('aria-disabled') !== 'true' &&
      !el.closest('[data-tag*="omment"], [data-tag="post-card"], [role="dialog"]'));
    if (!button) return;
    const { top, width } = button.getBoundingClientRect();
    if (!width || top > window.innerHeight * 2) return; // hidden, or still far away
    lastLoad = Date.now();
    button.click();
  }

  // ───────────── pinterest ─────────────
  // things for sale show their price below the picture.
  const PRICE = /^(from |sale )?([A-Z]{1,3} ?)?[$€£¥₹₩zł]{1,2} ?\d[\d.,\s]*( ?[-–] ?\D{0,4}\d[\d.,\s]*)?$|^\d[\d.,\s]* ?(€|£|zł|kr|₽|USD|EUR|GBP|CAD|AUD)$/i;
  function dimShopping() {
    const pins = !settings.dimShopping ? [] : [...document.querySelectorAll('[data-grid-item]')].filter((pin) =>
      pin.querySelector('[data-test-id*="product-price"], [data-test-id*="shopping"]') ||
      [...pin.querySelectorAll('div, span')].some((el) => !el.children.length && PRICE.test(el.textContent.trim())));
    mark('data-stipple-dim', pins);
  }

  // ───────────── pixiv ─────────────
  const madeByAi = new Map(); // work id -> true, false, or null while asking
  let asking = false;
  async function askPixiv(ids) {
    asking = true;
    for (const id of ids) madeByAi.set(id, null);
    try {
      const query = ids.map((id) => `illust_ids[]=${id}`).join('&');
      const answer = await (await fetch(`/ajax/illust/recommend/illusts?${query}`)).json();
      for (const work of answer.body?.illusts || []) madeByAi.set(String(work.id), work.aiType === 2);
    } catch (error) {
      console.warn('[stipple]', error);
    }
    setTimeout(() => {
      asking = false;
      update();
    }, 500);
  }
  function dimAi() {
    const pictures = !settings.dimAi ? [] : [...document.querySelectorAll('a[href*="/artworks/"]')]
      .filter((link) => link.querySelector('img'))
      .map((link) => ({ link, id: /\/artworks\/(\d+)/.exec(link.href)?.[1] }))
      // not the pages of the work that is open.
      .filter(({ id }) => id && !location.pathname.endsWith(`/artworks/${id}`));
    const unknown = [...new Set(pictures.map(({ id }) => id))].filter((id) => !madeByAi.has(id)).slice(0, 50);
    if (unknown.length && !asking) askPixiv(unknown);
    mark('data-stipple-dim', pictures.filter(({ id }) => madeByAi.get(id)).map(({ link }) => link));
  }

  // ───────────── video volume ─────────────
  // the volume set by hand on one video is used for the next ones too.
  let volume = null;
  const waiting = new Set(); // videos to unmute once the page has been clicked
  const isPlayer = (video) =>
    video.tagName === 'VIDEO' && !video.closest('a[href]') && (video.controls || video.clientWidth >= 300);
  function setVolume(video) {
    if (!volume || !settings.rememberVolume || !isPlayer(video)) return;
    video.volume = volume.level;
    // chrome stops a video that turns its sound on before the first click on the page.
    if (volume.muted || navigator.userActivation.hasBeenActive) video.muted = volume.muted;
    else if (video.muted) waiting.add(video);
  }
  async function watchVolume() {
    volume = (await chrome.storage.local.get('volume')).volume || null;
    const known = new WeakSet();
    const start = ({ target }) => {
      if (known.has(target) || target.tagName !== 'VIDEO') return;
      known.add(target);
      setVolume(target);
    };
    for (const type of ['loadedmetadata', 'play']) document.addEventListener(type, start, true);
    for (const target of document.querySelectorAll('video')) if (target.readyState) start({ target });
    for (const type of ['click', 'keydown']) {
      document.addEventListener(type, () => {
        for (const video of waiting) setVolume(video);
        waiting.clear();
      }, true);
    }
    let timer;
    document.addEventListener('volumechange', ({ target }) => {
      // only what a person did just now, not what the site does by itself.
      if (!settings.rememberVolume || !navigator.userActivation.isActive || !isPlayer(target)) return;
      if (volume?.level === target.volume && volume.muted === target.muted) return;
      waiting.delete(target);
      volume = { level: target.volume, muted: target.muted };
      clearTimeout(timer);
      timer = setTimeout(() => chrome.storage.local.set({ volume }), 300);
    }, true);
  }

  // ───────────── start ─────────────
  function update() {
    if (siteName === 'twitter') tidyX();
    if (siteName === 'reddit') tidyReddit();
    if (siteName === 'patreon') loadMore();
    if (siteName === 'pinterest') dimShopping();
    if (siteName === 'pixiv') dimAi();
  }
  let updateTimer = 0;
  const queueUpdate = () => {
    updateTimer ||= setTimeout(() => {
      updateTimer = 0;
      update();
    }, 100);
  };

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.volume) volume = changes.volume.newValue || null;
    if (!changes.settings) return;
    readChanges(changes.settings.newValue);
    update();
  });
  readChanges((await chrome.storage.local.get('settings')).settings);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  if (siteName === 'reddit' && settings.directImages) leaveViewer();
  if (siteName === 'twitter') for (const type of ['click', 'auxclick']) window.addEventListener(type, skipLogo, true);
  if (siteName === 'twitter') {
    for (const type of ['pointerdown', 'keydown']) {
      window.addEventListener(type, (event) => {
        if (event.isTrusted) lastInput = performance.now();
      }, true);
    }
    // right away, so the popup does not flash by first.
    new MutationObserver(closeOffers).observe(document, { childList: true, subtree: true });
  }
  if (isBooru) watchVolume();
  else {
    update();
    new MutationObserver(queueUpdate).observe(document, { childList: true, subtree: true });
    document.addEventListener('scroll', queueUpdate, { capture: true, passive: true });
    setInterval(update, 2000); // catches address changes and things that only change size
  }
})();
