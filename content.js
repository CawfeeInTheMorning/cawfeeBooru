// site lookup rules are based on "pixiv downloader" by ruaruarua (mit),
// https://greasyfork.org/scripts/432150

(async () => {
  'use strict';

  // ───────────── small helpers ─────────────
  const MEDIA_URL = /\.(jpe?g|png|gif|webp|avif|mp4|webm|swf|zip)(?=$|\?)/i;

  const extFromUrl = (url) => (MEDIA_URL.exec(url) || [])[1]?.toLowerCase();
  const underscore = (s) => s.trim().replace(/\s+/g, '_');
  const texts = (doc, selector) =>
    [...doc.querySelectorAll(selector)].map((el) => underscore(el.textContent)).filter(Boolean);

  async function request(url, options) {
    const res = await fetch(url, options);
    if (!res.ok) {
      throw new Error(
        res.status === 403 || res.status === 503
          ? 'The site blocked the request. Refresh the page and try again.'
          : res.status === 429
            ? 'Too many requests. Wait a moment and try again.'
            : `The site returned error ${res.status}.`
      );
    }
    return res;
  }
  const getJSON = async (url, options) => (await request(url, options)).json();
  const getDoc = async (url) =>
    new DOMParser().parseFromString(await (await request(url)).text(), 'text/html');

  // ───────────── site rules ─────────────
  // each family has:
  //   link      finds the post id in a url (used for thumbnails and for the current page)
  //   get(id)   returns { files: [{ url, ext?, preview?, gif? }], artist, character, title, md5 }

  const gelbooruStyle = {
    link: /[?&]page=post&(?:.*&)?s=view&(?:.*&)?id=(\d+)/,
    async get(id) {
      const doc = await getDoc(`/index.php?page=post&s=view&id=${id}`);
      const original = [...doc.querySelectorAll('a[href]')].find(
        (a) => /original image/i.test(a.textContent) && MEDIA_URL.test(a.href)
      );
      const url =
        original?.href ||
        doc.querySelector('video source[src]')?.src ||
        doc.querySelector('meta[property="og:image"]')?.content;
      const tags = (type) => texts(doc, `li.tag-type-${type} a[href*="page=post"]`);
      return { files: [{ url }], artist: tags('artist'), character: tags('character') };
    },
  };

  const danbooru = {
    link: /\/posts\/(\d+)/,
    async get(id) {
      const post = await getJSON(`/posts/${id}.json`);
      return {
        files: [{ url: post.file_url, ext: post.file_ext }],
        artist: post.tag_string_artist?.split(' '),
        character: post.tag_string_character?.split(' '),
        md5: post.md5,
      };
    },
  };

  const moebooru = {
    link: /\/post\/show\/(\d+)/,
    async get(id) {
      const data = await getJSON(`/post.json?api_version=2&include_tags=1&tags=id:${id}`);
      const post = data.posts?.[0];
      const tags = (type) =>
        Object.keys(data.tags || {}).filter((name) => data.tags[name] === type);
      return {
        files: [{ url: post?.file_url, ext: post?.file_ext }],
        artist: tags('artist'),
        character: tags('character'),
        md5: post?.md5,
      };
    },
  };

  const e621 = {
    link: /\/posts\/(\d+)/,
    async get(id) {
      const data = await getJSON(`/posts/${id}.json`);
      const post = data.post || data;

      // older layout: tags are already grouped by type.
      if (post.file) {
        return {
          files: [{ url: post.file.url, ext: post.file.ext }],
          artist: post.tags.artist || post.tags.director,
          character: post.tags.character,
          md5: post.file.md5,
        };
      }

      // current layout: tags are a flat list, so ask the site which are artists/characters.
      const lookUp = async (category) => {
        const params = new URLSearchParams({
          'search[name]': post.tags.join(','),
          'search[category]': category,
          limit: '100',
        });
        const found = await getJSON(`/tags.json?${params}`);
        return Array.isArray(found) ? found.map((tag) => tag.name) : [];
      };
      // names are nice to have; never fail a download because of them.
      const [artist, character] = await Promise.all(
        ['1', '4'].map((category) => lookUp(category).catch(() => []))
      );
      return {
        files: [{ url: post.files?.original?.url, ext: post.files?.meta?.ext }],
        artist,
        character,
        md5: post.files?.meta?.md5,
      };
    },
  };

  const e461 = {
    link: /\/posts\/(\d+)(?=$|[?#])/, // not the arrows, which go to /posts/1/show_next
    async get(id) {
      const doc = await getDoc(`/posts/${id}`);
      const original = doc.querySelector('a[href*="/blobs/"][title="Download original"]') ||
        doc.querySelector('.post-actionbar a[href*="/active_storage/blobs/"]');
      const tags = (group) => {
        const label = [...doc.querySelectorAll('.sidebar-label')].find((el) => el.textContent.trim() === group);
        return label ? texts(label.parentElement, '.tag-row .name') : [];
      };
      return {
        files: [{ url: original?.href, ext: extFromUrl(original?.href || '') }],
        artist: tags('Photographer'),
        character: tags('Persona'),
      };
    },
  };

  const pixiv = {
    link: /\/artworks\/(\d+)/,
    async get(id) {
      const api = async (path) => {
        const data = await getJSON(path);
        if (data.error) throw new Error(data.message || 'Pixiv returned an error.');
        return data.body;
      };
      const work = await api(`/ajax/illust/${id}`);
      const info = { artist: [work.userName], title: work.title };
      if (work.illustType === 2) {
        const animation = await api(`/ajax/illust/${id}/ugoira_meta`);
        return { ...info, files: [{ url: animation.originalSrc, ext: 'zip', animation }] };
      }
      if (work.pageCount > 1) {
        const pages = await api(`/ajax/illust/${id}/pages`);
        return { ...info, files: pages.map(({ urls }) => ({ url: urls.original, preview: urls.thumb_mini })) };
      }
      return { ...info, files: [{ url: work.urls.original }] };
    },
  };

  const nijie = {
    link: /\/view(?:_popup)?\.php\?(?:.*&)?id=(\d+)/,
    async get(id) {
      const view = await getDoc(`/view.php?id=${id}`);
      const [title, artist] = (
        view.querySelector('meta[property="og:title"]')?.content || ''
      ).split(' | ');
      let media = [];
      if (view.querySelector('a[href*="#diff_"], #dojin_left')) {
        const popup = await getDoc(`/view_popup.php?id=${id}`);
        media = [
          ...popup.querySelectorAll('#img_filter img[src*="pic.nijie.net"], #img_filter video'),
        ];
      }
      if (!media.length) {
        const main = view.querySelector(
          '#img_filter :is(img, video), p.image img, #gallery_new img#view_img'
        );
        if (main) media = [main];
      }
      return { files: media.map((el) => ({ url: el.src })), artist: [artist], title };
    },
  };

  const rule34vault = {
    link: /\/post\/(\d+)/,
    async get(id) {
      const post = await getJSON(`/api/v2/post/${id}`);
      const tags = (type) =>
        (post.tags || []).filter((t) => t.type === type).map((t) => underscore(t.value));
      const ext = post.type === 0 ? 'jpg' : 'mp4';
      const folder = Math.floor(post.id / 1000);
      return {
        files: [
          { url: `https://r34xyz.b-cdn.net/posts/${folder}/${post.id}/${post.id}.${ext}`, ext },
        ],
        artist: tags(8),
        character: tags(4),
      };
    },
  };

  const paheal = {
    link: /\/post\/view\/(\d+)/,
    async get(id) {
      const doc = await getDoc(`/post/view/${id}`);
      const media = doc.querySelector('#main_image');
      const source = media?.querySelector('source') || media;
      const mime = media?.dataset.mime || source?.getAttribute('type');
      // this site does not separate artist tags from the others.
      return { files: [{ url: source?.src, ext: mime?.split('/')[1]?.replace('jpeg', 'jpg') }] };
    },
  };

  const rule34us = {
    link: /[?&]r=posts\/view&(?:.*&)?id=(\d+)/,
    async get(id) {
      const doc = await getDoc(`/index.php?r=posts/view&id=${id}`);
      const original = [...doc.querySelectorAll('a[href]')].find(
        (a) => a.textContent.trim() === 'Original' && MEDIA_URL.test(a.href)
      );
      const media = doc.querySelector('.content_push > :is(video, img[width])');
      const url = original?.href || media?.querySelector('source')?.src || media?.src;
      return {
        files: [{ url }],
        artist: texts(doc, 'ul.tag-list-left .artist-tag > a'),
        character: texts(doc, 'ul.tag-list-left .character-tag > a[href*="posts/index"]'),
      };
    },
  };

  const sankaku = {
    link: /\/posts\/([a-zA-Z0-9]+)/,
    async get(id) {
      const token = /(?:^|;\s*)accessToken=([^;]+)/.exec(document.cookie)?.[1];
      const headers = {
        accept: 'application/vnd.sankaku.api+json;v=2',
        'api-version': '2',
        platform: 'web-app',
        ...(token && { authorization: `Bearer ${token}` }),
      };
      const api = (path) => getJSON(`https://sankakuapi.com${path}`, { headers });
      const allTags = async () => {
        const tags = [];
        for (let page = 1; page <= 10; page++) {
          const batch = await api(`/posts/${id}/tags?lang=en&page=${page}&limit=100`);
          tags.push(...batch.data);
          if (!batch.data.length || tags.length >= batch.total) break;
        }
        return tags;
      };
      const [posts, link, tags] = await Promise.all([
        api(`/v2/posts?lang=en&page=1&limit=1&tags=id_range:${id}`),
        api(`/posts/${id}/fu?lang=en`).catch(() => null),
        allTags().catch(() => []),
      ]);
      const post = posts[0];
      const names = (type) => tags.filter((t) => t.type === type).map((t) => t.tagName);
      return {
        files: [{ url: link?.data?.file_url || post?.file_url, ext: post?.file_ext }],
        artist: names(1),
        character: names(4),
        md5: post?.md5,
      };
    },
  };

  // x (twitter), onlyfans and fansly: page-media.js collects the media links the page receives.
  function askPage(question) {
    let answer = null;
    const listen = (event) => { answer = JSON.parse(event.detail); };
    document.addEventListener('stipple:answer', listen, { once: true });
    document.dispatchEvent(new CustomEvent('stipple:ask', { detail: question }));
    document.removeEventListener('stipple:answer', listen);
    return answer;
  }
  const pictureKey = (url) => /([^/?]+?)(?:\.\w+)?(?:\?|$)/.exec(url)?.[1];
  const isShown = (el) => {
    const { width, height } = el.getBoundingClientRect();
    return width >= 40 && height >= 40 && el.checkVisibility({ visibilityProperty: true });
  };
  // whether the middle of one thing lies within another.
  function covers(over, under) {
    const area = over.getBoundingClientRect();
    const { left, top, width, height } = under.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    return x > area.left && x < area.right && y > area.top && y < area.bottom;
  }
  function onlyVideoPost(area) {
    const links = [...area.querySelectorAll('a[href*="/status/"]')];
    // a post opened over the page does not always link to itself.
    const own = area.matches('[role="dialog"]') ? [location.href] : [];
    const ids = new Set([...links.map((link) => link.href), ...own]
      .map((url) => /\/status\/(\d+)/.exec(url)?.[1]).filter(Boolean));
    const withVideo = [...ids].filter((id) => askPage(`post ${id}`)?.media.some((item) => item.video_info));
    return withVideo.length === 1 ? withVideo[0] : null;
  }
  const twitter = {
    // posts can hold several pictures and quote each other, so instead of looking at
    // links, every picture and video is matched to the post it belongs to.
    find() {
      const found = [];
      const unnamed = []; // videos that do not say which still picture is theirs
      // some stills are not pictures but the background of a box.
      const seen = 'img[src*="pbs.twimg.com/"], video, [style*="_video_thumb/"]';
      for (const image of document.querySelectorAll(seen)) {
        const link = image.closest('article, [role="dialog"], li') || image.parentElement;
        const isVideo = image.tagName === 'VIDEO';
        // x keeps a video hidden behind its still picture until it plays.
        if (isVideo && !isShown(image)) continue;
        const name = pictureKey(image.poster || (isVideo ? '' : image.src || image.style.backgroundImage.split('"')[1]));
        const id = name && askPage(`owner ${name}`);
        if (id) found.push({ id, image, link, name });
        else if (isVideo) unnamed.push({ image, link });
      }
      // those belong to the still picture they cover, or else to the only post with a video here.
      for (const { image, link } of unnamed) {
        const still = found.find((item) => item.link === link && covers(image, item.image));
        const id = still?.id || onlyVideoPost(link);
        if (id) found.push({ id, image, link, name: still?.name });
      }
      // a video, its still picture and a background sit on top of each other: keep only one.
      const rank = ({ image }) => ['VIDEO', 'IMG'].indexOf(image.tagName) + 1 || 3;
      const kept = [];
      for (const item of found.sort((a, b) => rank(a) - rank(b))) {
        const isCopy = rank(item) > 1 && kept.some(({ id, image, link, name }) =>
          rank({ image }) < rank(item) && id === item.id && link === item.link && name === item.name);
        if (!isCopy) kept.push(item);
      }
      return kept;
    },
    async get(id) {
      const post = askPage(`post ${id}`);
      if (!post) throw new Error('Refresh the page and try again.');
      // post ids contain the time of posting.
      const posted = new Date(Number((BigInt(id) >> 22n) + 1288834974657n));
      const date = [posted.getFullYear(), posted.getMonth() + 1, posted.getDate()]
        .map((part) => String(part).padStart(2, '0'))
        .join('.');
      const files = post.media.map((item) => {
        const mediaName = pictureKey(item.media_url_https);
        const name = cleanName(`[twitter] ${post.artist}—${date}—${id}—${mediaName}`);
        const picture = new URL(item.media_url_https);
        const [, path, ext] = /^(.*)\.(\w+)$/.exec(picture.pathname) || [];
        const sized = (size) => `https://pbs.twimg.com${path}?format=${ext}&name=${size}`;
        const preview = sized('thumb');
        if (!item.video_info) return { url: sized('orig'), ext, preview, name };
        const [best] = item.video_info.variants
          .filter((v) => v.content_type === 'video/mp4' && v.url.startsWith('https://video.twimg.com/'))
          .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
        return { url: best?.url, ext: 'mp4', gif: item.type === 'animated_gif', preview, name };
      });
      return { files, artist: [post.artist] };
    },
  };

  // the part of the page that belongs to a picture: the viewer it is open in, or else the
  // box around it with its own buttons, such as a three-dot menu in its corner.
  function areaAround(image) {
    const size = image.getBoundingClientRect();
    let area = image.parentElement;
    let growing = true;
    for (let el = area; el && el !== document.body; el = el.parentElement) {
      if (getComputedStyle(el).position === 'fixed') return el;
      const box = el.getBoundingClientRect();
      growing &&= box.width <= size.width + 300 && box.height <= size.height + 600;
      if (growing) area = el;
    }
    return area;
  }

  // how big videos are that have not started yet, so do not know it themselves.
  const shapes = new WeakMap();
  const posters = new Map(); // address -> picture
  function learnShape(video, urls) {
    shapes.delete(video); // the player may have moved on to another video
    const told = urls.map((url) => askPage(`size ${url}`)).find(Boolean);
    if (told) {
      shapes.set(video, told);
      return;
    }
    if (!video.poster) return;
    let poster = posters.get(video.poster);
    if (!poster) {
      poster = new Image();
      poster.onload = queueScan;
      poster.src = video.poster;
      posters.set(video.poster, poster);
    }
    if (poster.naturalWidth) shapes.set(video, { width: poster.naturalWidth, height: poster.naturalHeight });
  }

  // onlyfans and fansly: only what your own account can already open.
  const players = new WeakMap(); // box around a picture or video -> post id
  const playerOf = (image) => image.closest('app-account-media, .video-wrapper, .video-js');
  const subscription = {
    find() {
      const found = [];
      const unknown = []; // videos that are streamed, so their address says nothing
      for (const image of document.querySelectorAll('img[src^="http"], img[src^="blob:"], video')) {
        if (image.closest('.locked-image')) continue; // only a blurred preview
        const urls = [image.currentSrc, image.src, image.poster].filter((url) => /^(http|blob:)/.test(url));
        if (image.tagName === 'VIDEO' && !image.videoWidth) learnShape(image, urls);
        const id = urls.map((url) => askPage(`owner ${url}`)).find(Boolean);
        if (id) {
          if (playerOf(image)) players.set(playerOf(image), id);
          const area = image.closest('.b-post, .b-chat__message, [role="dialog"], .pswp');
          found.push({ id, image, link: area || areaAround(image) });
        } else if (image.tagName === 'VIDEO') unknown.push(image);
      }
      // those belong to the same post as the still picture next to them.
      for (const image of unknown) {
        const link = areaAround(image);
        const player = players.get(playerOf(image));
        const ids = new Set(player ? [player] : found.filter((item) => link.contains(item.image)).map((item) => item.id));
        if (ids.size === 1) found.push({ id: [...ids][0], image, link });
      }
      // the same picture can be stacked: a video, its still picture and a copy that fills the
      // space around it. keep one, the video or else the one that is shown whole.
      const rank = ({ image }) =>
        image.tagName === 'VIDEO' ? 0 : getComputedStyle(image).objectFit === 'contain' ? 1 : 2;
      const kept = [];
      for (const item of found.sort((a, b) => rank(a) - rank(b))) {
        const { left, top, width, height } = item.image.getBoundingClientRect();
        const x = left + width / 2;
        const y = top + height / 2;
        const same = kept.find(({ id, image }) => {
          const area = image.getBoundingClientRect();
          return id === item.id && x > area.left && x < area.right && y > area.top && y < area.bottom;
        });
        if (!same) kept.push(item);
        else if (same.image.tagName === 'VIDEO' && !same.image.videoWidth && !shapes.has(same.image) && item.image.naturalWidth) {
          shapes.set(same.image, { width: item.image.naturalWidth, height: item.image.naturalHeight });
        }
      }
      return kept;
    },
    async get(id) {
      const post = askPage(`post ${id}`);
      if (!post) throw new Error('Refresh the page and try again.');
      const files = post.media.filter((file) => file.url);
      const missing = post.media.length - files.length;
      if (!files.length) throw new Error('This is locked for your account or copy-protected, so it cannot be saved.');
      if (missing) toast(`${missing} locked or copy-protected ${missing === 1 ? 'file was' : 'files were'} left out.`);
      return { files, artist: [post.artist] };
    },
  };

  const reddit = {
    find() {
      const found = [];
      const seen = 'img[src^="https://preview.redd.it/"], img[src^="https://i.redd.it/"], shreddit-player, shreddit-player-2';
      for (const post of document.querySelectorAll('shreddit-post[id^="t3_"]')) {
        for (const image of post.querySelectorAll(seen)) {
          // skip the blurred copy behind narrow pictures.
          if (image.matches('.post-background-image-filter')) continue;
          found.push({ id: post.id.slice(3), image, link: post });
        }
      }
      return found;
    },
    async get(id) {
      const [page] = await getJSON(`/comments/${id}.json?raw_json=1`);
      const shown = page.data.children[0].data;
      const post = shown.crosspost_parent_list?.[0] || shown;
      const info = { artist: [shown.author], title: shown.title };
      const pictures = post.media_metadata || {};
      const order = post.gallery_data?.items.map((item) => item.media_id) || Object.keys(pictures);
      const files = order
        .filter((name) => pictures[name]?.status === 'valid' && /^image\//.test(pictures[name].m))
        .map((name) => {
          const ext = pictures[name].m.split('/')[1].replace('jpeg', 'jpg');
          return { url: `https://i.redd.it/${name}.${ext}`, ext, preview: pictures[name].p?.[0]?.u };
        });
      if (files.length) return { ...info, files };

      const video = (post.secure_media || post.media)?.reddit_video;
      if (video) {
        // reddit keeps sound apart from the picture, except in the files its own player offers.
        const player = '[packaged-media-json]';
        const offered =
          document.querySelector(`shreddit-post[id="t3_${id}"] ${player}`) ||
          (await getDoc(shown.permalink).catch(() => null))?.querySelector(player);
        let whole = [];
        try {
          whole = JSON.parse(offered.getAttribute('packaged-media-json')).playbackMp4s.permutations
            .map(({ source }) => source)
            .sort((a, b) => b.dimensions.height - a.dimensions.height);
        } catch { /* not offered */ }
        if (!whole.length && video.has_audio) toast('Reddit only offered this video without sound.');
        return { ...info, files: [{ url: whole[0]?.url || video.fallback_url, ext: 'mp4' }] };
      }
      const url = post.url_overridden_by_dest || post.url;
      if (!/^https:\/\/i\.redd\.it\//.test(url)) {
        throw new Error('This post links to another site, so Reddit has no file for it.');
      }
      return { ...info, files: [{ url }] };
    },
  };

  const patreon = {
    link: /\/posts\/(?:[^/?#]*-)?(\d+)/,
    // pictures are often not links, so look for the post link closest to each one.
    find() {
      const pageId = postIdFrom(location.href);
      const found = [];
      for (const image of document.querySelectorAll('img[src*="patreonusercontent.com/"], video')) {
        const { width, height } = image.getBoundingClientRect();
        if (width < 120 || height < 120) continue; // profile pictures
        let ids = new Set();
        let area = image;
        while (!ids.size && area.parentElement && area !== document.body) {
          area = area.parentElement;
          const links = area.matches('a[href]') ? [area] : area.querySelectorAll('a[href*="/posts/"]');
          ids = new Set([...links].map((a) => postIdFrom(a.href)).filter(Boolean));
        }
        const id = ids.size === 1 ? [...ids][0] : pageId;
        if (id) found.push({ id, image, link: area });
      }
      return found;
    },
    async get(id) {
      const params = new URLSearchParams({
        include: 'attachments_media,campaign,images,media,user',
        'fields[campaign]': 'name',
        'fields[media]': 'download_url,file_name,image_urls,mimetype',
        'fields[post]': 'current_user_can_view,image,post_file,post_metadata,post_type,title',
        'fields[user]': 'full_name',
        'json-api-use-default-includes': 'false',
        'json-api-version': '1.0',
      });
      const { data: post, included = [] } = await getJSON(`/api/posts/${id}?${params}`);
      const { attributes, relationships = {} } = post;
      if (attributes.current_user_can_view === false) {
        throw new Error('This post is locked for your account.');
      }
      const linked = (name) => [relationships[name]?.data].flat().filter(Boolean).map((item) => item.id);
      const media = new Map(included.filter((item) => item.type === 'media').map((item) => [item.id, item.attributes]));
      const order = [
        ...(attributes.post_metadata?.image_order || []).map(String),
        ...linked('images'), ...linked('media'), ...linked('attachments_media'),
      ];
      const files = [...new Set(order)].map((name) => media.get(name)).filter(Boolean)
        .map(({ download_url: original, file_name: name, image_urls: sizes, mimetype }) => ({
          url: original || sizes?.original,
          ext: extFromUrl(name || ''),
          isMedia: /^(image|video)\//.test(mimetype) || Boolean(extFromUrl(name || '')),
          preview: sizes?.thumbnail || sizes?.default,
        }))
        .filter(({ url, isMedia }) => url && isMedia && !/\.m3u8/.test(url));
      if (!files.length) {
        const { post_file: file, image } = attributes;
        const isStream = /\.m3u8/.test(file?.url);
        if (isStream) throw new Error('Patreon only streams this video, so there is no file to save.');
        files.push({ url: file?.url || image?.large_url, ext: extFromUrl(file?.name || '') });
      }
      const nameOf = (type) => included.find((item) => item.type === type)?.attributes;
      return {
        files,
        artist: [nameOf('campaign')?.name || nameOf('user')?.full_name],
        title: attributes.title,
      };
    },
  };

  const stripThumbUrl = (url) =>
    url ? url.replace(/\/thumbnail\/data\//i, '/data/').replace(/\/thumbnail\//i, '/') : url;

  const findPostHref = (id) => {
    if (location.pathname.includes(`/post/${id}`) || location.pathname.includes(`/posts/${id}`)) {
      return location.href;
    }
    const anchor = [...document.querySelectorAll('a[href]')].find((a) => postIdFrom(a.href) === id);
    return anchor?.href || null;
  };

  const pawchive = {
    link: /\/(?:[^/]+\/user\/[^/]+\/post\/([^/?#]+)|posts?\/([^/?#]+)|artwork\/([^/?#]+)|view\/([^/?#]+))/i,
    matchId(path) {
      const m = this.link.exec(path);
      return m ? (m[1] || m[2] || m[3] || m[4] || null) : null;
    },
    async get(id) {
      const postUrl = findPostHref(id);
      if (!postUrl) {
        throw new Error('Could not find the full post link on this page. Open the post and try again.');
      }
      const doc = await getDoc(postUrl);
      const seen = new Set();
      const files = [];
      const addFile = (rawUrl, preview) => {
        if (!rawUrl) return;
        const abs = new URL(stripThumbUrl(rawUrl), postUrl).href;
        if (!MEDIA_URL.test(abs) || seen.has(abs)) return;
        seen.add(abs);
        const thumb = preview ? new URL(preview, postUrl).href : abs;
        files.push({ url: abs, preview: thumb });
      };

      // prefer explicit full-size links around images (e.g. a.fileThumb[href], .post__attachment-link[href])
      for (const a of doc.querySelectorAll('a[href]')) {
        const href = a.getAttribute('href') || '';
        if (MEDIA_URL.test(href) || MEDIA_URL.test(a.href)) {
          const img = a.querySelector('img');
          addFile(href || a.href, img?.currentSrc || img?.src);
        }
      }
      // fallback: standalone media elements with /thumbnail/ stripped
      if (!files.length) {
        for (const el of doc.querySelectorAll('img[src], video source[src], video[src]')) {
          const raw = el.getAttribute('src') || el.currentSrc || el.src;
          addFile(raw, raw);
        }
      }

      const title = doc.querySelector('h1, meta[property="og:title"]')?.textContent?.trim()
        || doc.querySelector('meta[property="og:title"]')?.content;
      return { files, title };
    },
  };

const hentaienvy = {
  link: /\/(?:gallery|post|view|p)\/(\d+)/,
  async get(id) {
    const postUrl = findPostHref(id) || location.href;
    const doc = await getDoc(postUrl);
    const title =
      doc.querySelector('h1, meta[property="og:title"]')?.textContent?.trim() ||
      doc.querySelector('meta[property="og:title"]')?.content;
    const seen = new Set();
    const files = [];
    for (const a of doc.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href') || '';
      if (!MEDIA_URL.test(href) && !MEDIA_URL.test(a.href)) continue;
      const abs = new URL(stripThumbUrl(href || a.href), postUrl).href;
      if (seen.has(abs)) continue;
      seen.add(abs);
      const img = a.querySelector('img');
      const preview = img ? new URL(img.getAttribute('src') || img.src, postUrl).href : abs;
      files.push({ url: abs, preview });
    }
    if (!files.length) {
      for (const el of doc.querySelectorAll('img[src], video source[src], video[src]')) {
        const raw = el.getAttribute('src') || el.currentSrc || el.src;
        if (!raw) continue;
        const abs = new URL(stripThumbUrl(raw), postUrl).href;
        if (!MEDIA_URL.test(abs) || seen.has(abs)) continue;
        seen.add(abs);
        files.push({ url: abs, preview: abs });
      }
    }
    return { files, title };
  },
};

  const zerochan = {
    link: /^\/(\d+)(?:[?#]|$)/,
    async get(id) {
      const doc = await getDoc(`/${id}`);
      const original = doc.querySelector('#large a.preview[href], #large a[href*="static.zerochan.net"]');
      const names = (type) => texts(doc, `#tags li.${type} > a`);
      return {
        files: [{ url: original?.href }],
        artist: names('mangaka'),
        character: names('character'),
        title: doc.querySelector('#tags li.primary')?.dataset.tag,
      };
    },
  };

  // each post lists its files in a data-gallery attribute. locked ones only have blurred copies.
  const subscribestar = {
    link: /^\/posts\/(\d+)/,
    find() {
      const found = [];
      const seen = '[data-gallery] .preview-img, .attachment img, .attachment video';
      for (const post of document.querySelectorAll('.post[data-id]')) {
        if (post.querySelector('.post-body.is-locked')) continue;
        for (const image of post.querySelectorAll(seen)) found.push({ id: post.dataset.id, image, link: post });
      }
      return found;
    },
    async get(id) {
      const doc = await getDoc(`/posts/${id}`);
      const post = doc.querySelector(`.post[data-id="${id}"]`) || doc;
      const listed = [...post.querySelectorAll('[data-gallery]')]
        .flatMap((gallery) => JSON.parse(gallery.dataset.gallery));
      const files = listed
        .filter(({ type, url }) => ['image', 'video'].includes(type) && url && !url.includes('/previews_v2/'))
        .map(({ original_filename: name, url, gallery_preview_url: small, preview_url: preview }) => ({
          url: new URL(url, location.href).href,
          ext: extFromUrl(name || ''),
          preview: small || preview,
        }));
      if (listed.length && !files.length) throw new Error('This post is locked for your account.');
      const heading = doc.querySelector('meta[property="og:title"]')?.content;
      return {
        files,
        artist: [/^Post by (.+) on SubscribeStar/i.exec(heading)?.[1]],
        title: post.querySelector('h1, h2')?.textContent.trim(),
      };
    },
  };

  // derpibooru and furbooru run on the same software.
  const philomena = {
    link: /^\/(?:images\/)?(\d+)(?:[?#]|$)/,
    async get(id) {
      const { image } = await getJSON(`/api/v1/json/images/${id}`);
      const named = (type) => (image.tags || [])
        .filter((tag) => tag.startsWith(`${type}:`))
        .map((tag) => underscore(tag.slice(type.length + 1)));
      // only the site knows which tags are characters. never fail a download because of them.
      const params = new URLSearchParams({
        q: `category:character && (${(image.tags || [])
          .map((tag) => `name:${tag.replace(/[^\p{L}\p{N} ]/gu, '\\$&')}`)
          .join(' || ')})`,
        per_page: '50',
      });
      const found = await getJSON(`/api/v1/json/search/tags?${params}`).catch(() => null);
      const characters = (found?.tags || []).map((tag) => underscore(tag.name));
      const full = image.representations?.full;
      // drawings saved as svg are listed as a png copy.
      const url = image.format === 'svg' ? full?.replace(/\.png$/, '.svg') : full;
      return {
        files: [{ url, ext: image.format }],
        artist: named('artist'),
        character: [...characters, ...named('oc')],
      };
    },
  };

  const wallhaven = {
    link: /^\/w\/(\w+)/,
    async get(id) {
      // the page also works for wallpapers that need an account. the tag types are only in the api.
      const [doc, info] = await Promise.all([
        getDoc(`/w/${id}`),
        getJSON(`/api/v1/w/${id}`).catch(() => null),
      ]);
      const tags = (type) => (info?.data?.tags || [])
        .filter((tag) => tag.category === type && !/^anime (girls|boys)$/.test(tag.name))
        .map((tag) => underscore(tag.name));
      return {
        files: [{ url: doc.querySelector('#wallpaper')?.src }],
        artist: tags('Artists'),
        character: tags('Characters'),
      };
    },
  };

  const shuushuu = {
    link: /^\/images\/(\d+)(?:[?#]|$)/,
    async get(id) {
      const doc = await getDoc(`/images/${id}`);
      const tags = (type) => [...new Set(texts(doc, `.metadata-sidebar a.badge-main[data-tag-type="${type}"]`))];
      return {
        files: [{ url: doc.querySelector('a.image-link[href*="/fullsize/"]')?.href }],
        artist: tags(3),
        character: tags(4),
      };
    },
  };

  const artstation = {
    link: /^\/artwork\/(\w+)/,
    picture: 'img:not(.rounded-circle)', // thumbnails also hold the artist's round picture
    async get(id) {
      const work = await getJSON(`/projects/${id}.json`);
      const files = await Promise.all(work.assets.map(async ({ asset_type: type, image_url: url, player_embedded: player }) => {
        const preview = url;
        if (type === 'image') {
          // the biggest copy the site gives out. it is a jpg whatever its address says.
          return /\.gif(?=$|\?)/i.test(url)
            ? { url, preview }
            : { url: url.replace('/large/', '/8k/'), ext: 'jpg', preview };
        }
        const frame = type === 'video_clip' && new DOMParser().parseFromString(player || '', 'text/html')
          .querySelector('iframe')?.src;
        if (!frame) return null; // covers, 3d models and videos from other sites
        return { url: (await getDoc(frame)).querySelector('video source[src], video[src]')?.src, preview };
      }));
      if (!files.some(Boolean)) throw new Error('This post only has a 3D model or a video from another site.');
      return { files: files.filter(Boolean), artist: [work.user?.full_name], title: work.title };
    },
  };

  const pinterest = {
    link: /^\/pin\/(?:[^/]*--)?(\d+)/,
    async get(id) {
      const query = { options: { id, field_set_key: 'detailed' }, context: {} };
      const answer = await getJSON(
        `/resource/PinResource/get/?data=${encodeURIComponent(JSON.stringify(query))}`,
        { headers: { 'x-requested-with': 'XMLHttpRequest', 'x-pinterest-pws-handler': 'www/pin/[id].js' } }
      );
      const pin = answer.resource_response.data;
      const picture = (images) => {
        const best = images?.orig || images?.originals;
        return best && { url: best.url, preview: images['236x']?.url || images['170x']?.url };
      };
      const video = (source, images) => {
        const [best] = Object.values(source?.video_list || {})
          .sort((a, b) => /\.mp4/.test(b.url) - /\.mp4/.test(a.url) || (b.width || 0) - (a.width || 0));
        if (!best) return null;
        // some only list a stream. the same video is also there as one file.
        const url = best.url.replace(/\/hls\/(.+)\.m3u8.*$/, '/720p/$1.mp4');
        return { url, ext: 'mp4', preview: picture(images)?.url || best.thumbnail };
      };
      const pages = (pin.story_pin_data?.pages || []).flatMap((page) =>
        (page.blocks || []).map((block) => video(block.video) || picture(block.image?.images)));
      const slides = (pin.carousel_data?.carousel_slots || []).map((slot) => picture(slot.images));
      const several = [pages, slides].map((list) => list.filter(Boolean)).find((list) => list.length);
      return {
        files: several || [video(pin.videos, pin.images) || picture(pin.images)].filter(Boolean),
        artist: [pin.native_creator?.username || pin.pinner?.username],
        title: pin.title || pin.grid_title,
      };
    },
  };

  // post id -> who posted it, noted while looking for pictures.
  const bskyAuthors = new Map();
  const bluesky = {
    find() {
      const found = [];
      const seen = 'img[src*="cdn.bsky.app/img/feed_"], [style*="video.bsky.app/watch/"]';
      for (const image of document.querySelectorAll(seen)) {
        const post = image.closest('[data-testid^="feedItem-by-"], [data-testid^="postThreadItem-by-"]');
        const card = image.closest('a[href]');
        if (!post || (card && !card.pathname.includes('/post/'))) continue; // preview of a website
        // a post's date links to it and comes before its pictures. the opened post has no such link.
        const above = [...post.querySelectorAll('a[data-tooltip][href*="/post/"]')]
          .filter((link) => link.compareDocumentPosition(image) & Node.DOCUMENT_POSITION_FOLLOWING);
        const path = above.at(-1)?.pathname || location.pathname;
        const [, author, id] = /^\/profile\/([^/]+)\/post\/(\w+)$/.exec(path) || [];
        if (!id) continue;
        bskyAuthors.set(id, author);
        // a quoted post is a card of its own that does not say its id.
        const inner = image.closest('[role="link"]');
        const quoted = inner && inner !== post && post.contains(inner) && !inner.querySelector('a[data-tooltip]');
        found.push({ id: quoted ? `${id}_quote` : id, image, link: post });
      }
      return found;
    },
    async get(id) {
      const load = async (uri) => {
        const params = new URLSearchParams({ uri, depth: '0', parentHeight: '0' });
        const { thread } = await getJSON(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?${params}`);
        if (!thread.post) throw new Error('This post is deleted or hidden.');
        return thread.post;
      };
      const [own, quote] = id.split('_');
      let post = await load(`at://${bskyAuthors.get(own)}/app.bsky.feed.post/${own}`);
      if (quote) post = await load((post.record.embed.record.record || post.record.embed.record).uri);
      const { author, record, embed } = post;
      const media = record.embed?.media || record.embed || {};
      const shown = embed?.media || embed || {};
      // the site only shows smaller copies. the originals are on the server that hosts the account.
      const account = await getJSON(author.did.startsWith('did:web:')
        ? `https://${author.did.slice(8)}/.well-known/did.json`
        : `https://plc.directory/${author.did}`);
      const server = account.service.find(({ type }) => type === 'AtprotoPersonalDataServer').serviceEndpoint;
      const files = [...(media.images || []).map(({ image }) => image), media.video].filter(Boolean).map((blob, i) => {
        const cid = blob.ref?.$link || blob.cid;
        return {
          url: `${server}/xrpc/com.atproto.sync.getBlob?${new URLSearchParams({ did: author.did, cid })}`,
          ext: blob.mimeType?.split('/')[1]?.replace('jpeg', 'jpg'),
          preview: shown.images?.[i]?.thumb || shown.thumbnail,
          open: true,
        };
      });
      return { files, artist: [author.handle] };
    },
  };

  const behance = {
    link: /^\/gallery\/(\d+)/,
    async get(id) {
      const doc = await getDoc(`/gallery/${id}/project`);
      const state = JSON.parse(doc.querySelector('#beconfig-store_state')?.textContent || '{}');
      const project = state.project?.project;
      if (!project) throw new Error('Could not read this project. Refresh the page and try again.');
      const picture = ({ imageSizes: sizes }) => {
        // every size sits in a folder of its own. the original is always there, but not always listed.
        const any = sizes?.size_disp?.url || sizes?.allAvailable?.find(({ url }) => url)?.url;
        return any && { url: any.replace(/\/project_modules\/[^/]+\//, '/project_modules/source/'), preview: any };
      };
      const video = async ({ embed }) => {
        const frame = new DOMParser().parseFromString(embed || '', 'text/html').querySelector('iframe')?.src;
        if (!frame?.startsWith('https://www-ccv.adobe.io/')) return null;
        const page = await (await request(frame)).text();
        // the number in the name is the height.
        const height = (url) => Number(/_(\d+)\.mp4/.exec(url)?.[1]) || 0;
        const [best] = (page.match(/https:[^"'\s<>]+\.mp4[^"'\s<>]*/g) || []).sort((a, b) => height(b) - height(a));
        return best && { url: best.replaceAll('&amp;', '&').replaceAll('\\u0026', '&'), ext: 'mp4' };
      };
      const files = await Promise.all((project.allModules || []).flatMap((module) => {
        if (module.components) return module.components.map(picture);
        return module.__typename === 'VideoModule' ? video(module) : picture(module);
      }));
      if (!files.some(Boolean)) throw new Error('This project only has text or a video from another site.');
      return {
        files: files.filter(Boolean),
        artist: (project.owners || []).map((owner) => owner.displayName),
        title: project.name,
      };
    },
  };

  const SITES = {
    'www.pixiv.net': ['pixiv', pixiv],
    'rule34.xxx': ['rule34', gelbooruStyle],
    'safebooru.org': ['safebooru', gelbooruStyle],
    'gelbooru.com': ['gelbooru', gelbooruStyle],
    'danbooru.donmai.us': ['danbooru', danbooru],
    'pawchive.pw': ['pawchive', pawchive],
    'hentaienvy.com': ['hentaienvy', hentaienvy],
    'www.zerochan.net': ['zerochan', zerochan],
    'www.subscribestar.com': ['subscribestar', subscribestar],
    'subscribestar.com': ['subscribestar', subscribestar],
    'www.subscribestar.adult': ['subscribestar', subscribestar],
    'subscribestar.adult': ['subscribestar', subscribestar],
    'aibooru.online': ['aibooru', danbooru],
    'derpibooru.org': ['derpibooru', philomena],
    'furbooru.org': ['furbooru', philomena],
    'e-shuushuu.net': ['e-shuushuu', shuushuu],
    'wallhaven.cc': ['wallhaven', wallhaven],
    'www.artstation.com': ['artstation', artstation],
    'www.pinterest.com': ['pinterest', pinterest],
    'www.pinterest.ca': ['pinterest', pinterest],
    'www.pinterest.co.uk': ['pinterest', pinterest],
    'yande.re': ['yande.re', moebooru],
    'konachan.com': ['konachan', moebooru],
    'konachan.net': ['konachan', moebooru],
    'www.sakugabooru.com': ['sakugabooru', moebooru],
    'e461.net': ['e461', e461],
    'e621.net': ['e621', e621],
    'e926.net': ['e926', e621],
    'e6ai.net': ['e6ai', e621],
    'blep.art': ['blep', e621],
    'nijie.info': ['nijie', nijie],
    'rule34vault.com': ['rule34vault', rule34vault],
    'rule34.paheal.net': ['paheal', paheal],
    'rule34.us': ['rule34us', rule34us],
    'x.com': ['twitter', twitter],
    'bsky.app': ['bluesky', bluesky],
    'www.behance.net': ['behance', behance],
    'www.reddit.com': ['reddit', reddit],
    'www.patreon.com': ['patreon', patreon],
    'onlyfans.com': ['onlyfans', subscription],
    'fansly.com': ['fansly', subscription],
    'www.sankakucomplex.com': ['sankaku', sankaku],
    'sankaku.app': ['sankaku', sankaku],
  };
  const [siteName, site] = SITES[location.hostname] || [];
  if (!site) return;

  function postIdFrom(href) {
    let url;
    try {
      url = new URL(href, location.href);
    } catch {
      return null;
    }
    if (url.hostname !== location.hostname) return null;
    // some links write the query as r=posts%2Fview
    const path = url.pathname + url.search.replace(/%2F/gi, '/');
    return site.matchId ? site.matchId(path) : (site.link.exec(path)?.[1] || null);
  }

  // ───────────── fetching and saving ─────────────
  // hands one file to the extension's worker page, which fetches and saves it.
  async function saveFile(job, onUpdate) {
    if (!chrome.runtime?.id) {
      throw new Error('The extension was updated. Refresh this page and try again.');
    }
    const ready = await chrome.runtime.sendMessage({ type: 'prepare' });
    if (ready?.error) throw new Error(ready.error);
    return new Promise((resolve, reject) => {
      const port = chrome.runtime.connect({ name: 'file' });
      port.onMessage.addListener((message) => {
        if (message.done) resolve();
        else if (message.error) reject(new Error(message.error));
        else {
          onUpdate(message);
          return;
        }
        port.disconnect();
      });
      port.onDisconnect.addListener(() => reject(new Error('The download was interrupted.')));
      port.postMessage(job);
    });
  }

  function cleanName(value) {
    return String(value)
      .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '')
      .replace(/[\\/:*?"<>|~]/g, '_')
      .replace(/^[\s.]+|[\s.]+$/g, '');
  }

  function fillTemplate(template, id, post) {
    const list = (value) => {
      const names = (value || []).filter(Boolean);
      return names.length > 3 ? `${names.slice(0, 3).join(',')}+${names.length - 3}` : names.join(',');
    };
    const values = {
      site: siteName,
      id,
      artist: list(post.artist) || 'unknown_artist',
      character: list(post.character),
      title: post.title,
      md5: post.md5,
    };
    const filled = template
      .replace(/\{(\w+)\}/g, (_, key) => cleanName(values[key] || '').slice(0, 80))
      .replace(/_{2,}/g, '_')
      .replace(/_+$/, '');
    return cleanName(filled);
  }

  // ───────────── download flow ─────────────
  // posts already downloaded, remembered between visits.
  const donePrefix = `done:${siteName}:`;
  const stored = await chrome.storage.local.get(null);
  const downloaded = new Set(
    Object.keys(stored).filter((k) => k.startsWith(donePrefix)).map((k) => k.slice(donePrefix.length))
  );
  const settings = settingsFor(readSettings(stored.settings), siteName);
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings) {
      Object.assign(settings, settingsFor(readSettings(changes.settings.newValue), siteName));
      adjustButtons();
    }
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (!key.startsWith(donePrefix)) continue;
      const id = key.slice(donePrefix.length);
      if (newValue) downloaded.add(id);
      else downloaded.delete(id);
    }
    if (settings.dimDownloaded) queueScan();
    refreshButtons();
  });

  const status = new Map(); // post id -> text currently shown on its button

  function setStatus(id, text) {
    if (text === null) status.delete(id);
    else status.set(id, text);
    refreshButtons();
  }

  const pageKey = (id, number) => `${id}_p${number}`; // remembers single images

  async function remember(...keys) {
    for (const key of keys) downloaded.add(key);
    await chrome.storage.local.set(Object.fromEntries(keys.map((key) => [donePrefix + key, 1])));
  }

  // runs one step of a download, showing its progress on the button and any error below.
  async function withStatus(id, step) {
    if (status.has(id)) return; // already running
    setStatus(id, '0%');
    try {
      await step();
    } catch (error) {
      console.error('[stipple]', error);
      toast(`Post ${id}: ${error.message}`);
    } finally {
      setStatus(id, null);
    }
  }

  // button click: save right away, or ask first if the post has several images.
  async function download(id, button) {
    let choices = null;
    await withStatus(id, async () => {
      const post = await site.get(id);
      const files = post.files
        .filter((file) => file.url)
        .map((file, i) => ({ ...file, number: i + 1 }));
      if (!files.length) {
        throw new Error('No file link found. The post may be deleted or need you to log in.');
      }
      if (files.length > 1) choices = { post, files, look: lookOf(button) };
      else await saveFiles(id, post, files, 1);
    });
    if (choices) openMenu(button, id, choices);
  }

  // counts up to each new percentage instead of jumping, so the bar visibly fills even
  // when a file arrives almost at once. a whole bar takes at least 0.6 seconds.
  function smoothProgress(show) {
    let shown = 0;
    let target = 0;
    let timer = 0;
    let last = 0;
    let arrived = null;
    const stop = () => {
      clearInterval(timer);
      timer = 0;
      arrived?.();
    };
    const tick = () => {
      const now = performance.now();
      shown = Math.min(target, shown + (now - last) / 6);
      last = now;
      show(`${Math.floor(shown)}%`);
      if (shown >= target) stop();
    };
    return {
      to(percent) {
        target = percent;
        if (timer || shown >= target) return;
        last = performance.now();
        timer = setInterval(tick, 16);
      },
      // resolves once the bar has caught up.
      caughtUp: () => new Promise((resolve) => (timer ? (arrived = resolve) : resolve())),
      stop,
    };
  }

  // saves the chosen files. `total` is how many the whole post has.
  async function saveFiles(id, post, files, total) {
    const name = fillTemplate(settings.filename, id, post) || id;
    const folder = settings.useFolders
      ? settings.folder.split('/').map((part) => fillTemplate(part, id, post)).filter(Boolean)
      : [];
    for (const [i, { url, ext, animation, gif, open, number, name: ownName }] of files.entries()) {
      const count = files.length > 1 ? `${i + 1}/${files.length} ` : '';
      setStatus(id, `${count}0%`);
      const bar = smoothProgress((percent) => setStatus(id, count + percent));
      try {
        await saveFile(
          {
            url,
            ext: ext || extFromUrl(url),
            open,
            animation: settings.convertPixivAnimations ? animation : undefined,
            gif: settings.realGifs && gif,
            path: [...folder, ownName || (total > 1 ? `${name}_p${number}` : name)].join('/'),
          },
          ({ progress, converting, warning }) => {
            if (warning) toast(warning);
            else if (progress?.endsWith('%')) bar.to(parseInt(progress, 10));
            else {
              bar.stop();
              setStatus(id, converting ? 'Converting…' : count + progress);
            }
          }
        );
        // only the last file waits for its bar, so big sets are not slowed down.
        if (i === files.length - 1) await bar.caughtUp();
      } finally {
        bar.stop();
      }
      if (total > 1) await remember(pageKey(id, number));
    }
    // the post itself only counts as downloaded once every image has been saved.
    const complete =
      total === 1 ||
      Array.from({ length: total }, (_, i) => pageKey(id, i + 1)).every((key) => downloaded.has(key));
    if (complete) await remember(id);
  }

  // ───────────── buttons ─────────────
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host { all: initial; position: absolute; top: 0; left: 0; width: 0; height: 0; }
    /* the buttons and the menu each get their own layer on the page, see layerFor below. */
    button {
      z-index: 2147483645;
      position: absolute; box-sizing: border-box; cursor: pointer; white-space: nowrap; overflow: hidden;
      border: 0; border-radius: 0;
      background: #3d9bff; color: #111; font: 700 14px/1 system-ui, sans-serif;
      box-shadow: 0 2px 8px rgba(0,0,0,.4);
    }
    button:hover { background: #1f87f5; }
    button.done { background: #2fd75f; }
    button.done:hover { background: #1fc04d; }
    /* while downloading, black pixels scatter in from the left and settle into a solid bar.
       the number sits to the right of the bar, so nothing covers it. */
    button.busy, #page.busy { padding: 0; }
    button.busy { cursor: progress; font-variant-numeric: tabular-nums; }
    .bar { display: none; position: absolute; overflow: hidden; }
    .busy .bar, .ghost .bar { display: block; }
    /* what the button showed before, fading out while the button changes size. */
    .ghost { position: absolute; top: 0; left: 0; height: 100%; pointer-events: none; }
    .ghost .text { position: absolute; }
    .bar canvas { position: absolute; top: 0; left: 0; height: 100%; image-rendering: pixelated; }
    /* size not known: a cloud of pixels drifts along the bar instead. */
    .bar.unknown canvas { animation: drift 1.8s infinite; }
    @keyframes drift {
      from { left: -48px; animation-timing-function: steps(var(--steps)); }
      to { left: 100%; }
    }
    @media (prefers-reduced-motion: reduce) { .bar.unknown canvas { animation: none; } }
    .icon { width: 14px; height: 14px; fill: currentColor; vertical-align: -2px; overflow: visible; }
    /* on hover the arrow bounces above its bar. 32 units of the drawing are one pixel. */
    button:hover .arrow { animation: bounce 1.3s ease-in-out infinite; }
    @keyframes bounce { 50% { transform: translateY(-64px); } }
    @media (prefers-reduced-motion: reduce) { button:hover .arrow { animation: none; } }
    button[hidden] { display: none; }
    #page { width: max-content; min-width: 112px; height: 40px; padding: 0 16px; }
    .words { display: inline-grid; grid-template-columns: 1fr; margin-left: 6px; }
    .words > span { min-width: 0; overflow-x: clip; }
    /* on a finished post only the check shows. the word slides out while pointed at. */
    #page.done:not(.busy) { min-width: 40px; padding: 0 13px; }
    #page.done .words { transition: grid-template-columns .25s cubic-bezier(.4, 0, .2, 1), margin-left .25s cubic-bezier(.4, 0, .2, 1); }
    #page.done:not(:hover, :focus-visible) > .text .words { grid-template-columns: 0fr; margin-left: 0; }
    @media (prefers-reduced-motion: reduce) { #page.done .words { transition: none; } }
    .thumb { min-width: 30px; height: 30px; padding: 0 7px; }
    /* grows from the corner of the image. --scale comes from the settings. */
    #page, .thumb {
      transform: translate(calc(var(--right) * -100%), calc(var(--bottom) * -100%)) scale(var(--scale));
      transform-origin: calc(var(--right) * 100%) calc(var(--bottom) * 100%);
      --right: 0; --bottom: 0;
    }
    #page.right, .right { --right: 1; }
    #page.bottom, .bottom { --bottom: 1; }
    /* while its menu is open, the button has turned into the menu. */
    button.anchor { visibility: hidden; }
    .menu {
      position: absolute; z-index: 2147483646; box-sizing: border-box; width: 264px; overflow: hidden;
      border: 1px solid #d3e8ff; background: #d3e8ff; color: #111;
      font: 13px/1.3 system-ui, sans-serif; box-shadow: 0 8px 28px rgba(0,0,0,.5);
    }
    .menu.closing { pointer-events: none; }
    /* centred, so the text stays in the middle while the menu stretches. */
    .menu .content {
      position: absolute; top: 0; left: 50%; margin-left: -131px;
      box-sizing: border-box; width: 262px; padding: 10px;
    }
    .menu .label {
      position: absolute; left: 50%; width: 262px; opacity: 0; pointer-events: none;
      text-align: center; white-space: nowrap; font: 700 14px/20px system-ui, sans-serif;
    }
    .menu button { position: relative; z-index: auto; box-shadow: none; }
    .menu .top { display: flex; gap: 6px; }
    .menu .all { flex: 1; padding: 11px 6px; }
    .menu .close { flex: none; width: 38px; padding: 0; }
    .menu p { margin: 10px 2px 8px; color: #3c4a5c; }
    .menu .grid {
      display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px;
      max-height: 236px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin;
    }
    .menu .grid button {
      aspect-ratio: 1; padding: 0; overflow: hidden;
    }
    .menu .grid button:hover, .menu .grid button:focus-visible { outline: 2px solid #111; }
    .menu .grid button:hover img { opacity: .75; }
    .menu img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .menu .grid button > span {
      position: absolute; right: 3px; bottom: 3px; padding: 2px 5px;
      background: #3d9bff; font-size: 11px;
    }
    .menu .grid button > span .icon { width: 9px; height: 9px; vertical-align: 0; }
    .menu .grid .saved > span { background: #2fd75f; }
    #toast {
      position: fixed; z-index: 2147483647; right: 20px; bottom: 20px; width: max-content; max-width: 340px;
      padding: 12px 16px; background: #8f1f1f; color: #fff;
      font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 2px 8px rgba(0,0,0,.4);
    }
    #toast[hidden] { display: none; }
  `);
  root.adoptedStyleSheets = [sheet];

  // this site's own button position and size, from the settings.
  let shift;
  let scale;
  let bottom; // which corner the buttons sit in
  let left;
  let thumbsLeft;
  function readButtonSettings() {
    shift = { x: settings.x, y: settings.y };
    scale = settings.scale / 100;
    bottom = settings.corner.startsWith('bottom');
    left = settings.corner.endsWith('left');
    // pixiv has its page count and heart on the right side of thumbnails, so stay on the left there.
    thumbsLeft = left || siteName === 'pixiv';
    host.style.setProperty('--scale', scale);
  }
  readButtonSettings();
  function adjustButtons() {
    readButtonSettings();
    scan(); // adds or removes the buttons if the site was switched on or off
  }

  // popups on some sites close when they notice a press outside them.
  for (const type of ['pointerdown', 'mousedown']) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }

  // same shapes as icons/download.svg and icons/check.svg, cropped to the drawing.
  const ICONS = {
    download: ['36 39 441 441', 'M200 40H313Q338 40 338 62V195H392C418 195 422 218 406 234L279 343Q257 361 235 343L107 234C91 218 95 195 121 195H175V62Q175 40 200 40Z', 'M107 397H405Q433 397 433 425V451Q433 479 405 479H107Q79 479 79 451V425Q79 397 107 397Z'],
    check: ['0 0 24 24', 'M20.285 2l-11.285 11.567-5.286-5.011-3.714 3.716 9 8.728 15-15.285z'],
  };
  function setLabel(el, icon, words) {
    const [viewBox, ...shapes] = ICONS[icon];
    const make = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag);
    const svg = make('svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('aria-hidden', 'true');
    for (const shape of shapes) {
      const path = make('path');
      path.setAttribute('d', shape);
      svg.append(path);
    }
    if (icon === 'download') svg.firstChild.setAttribute('class', 'arrow');
    el.replaceChildren(svg);
    if (!words) return;
    // two layers, so the words can be folded away, see #page.done in the styles.
    const outer = document.createElement('span');
    const inner = document.createElement('span');
    outer.className = 'words';
    inner.textContent = words;
    outer.append(inner);
    el.append(outer);
  }

  function makeButton() {
    const button = document.createElement('button');
    button.type = 'button';
    button.hidden = true;
    const bar = document.createElement('span');
    bar.className = 'bar';
    bar.append(document.createElement('canvas'));
    const text = document.createElement('span');
    text.className = 'text';
    button.append(bar, text);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const id = button.dataset.post;
      if (id) download(id, button);
    });
    root.append(button);
    return button;
  }
  const pageButton = makeButton();
  pageButton.id = 'page';
  const toastBox = document.createElement('div');
  toastBox.id = 'toast';
  toastBox.hidden = true;
  toastBox.setAttribute('role', 'alert');
  root.append(toastBox);

  let toastTimer;
  function toast(message) {
    toastBox.textContent = message;
    toastBox.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastBox.hidden = true; }, 7000);
  }

  // ───────────── image picker ─────────────
  // the button itself turns into the menu: it stretches to the menu's size while its
  // text swaps to "download all". closing plays the same thing backwards.
  let menu = null; // { element, content, label, all, button, id, width, height, up }
  const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // copies a button's label, with its words folded just as far as they are right now.
  function copyLabel(text) {
    const copy = text.cloneNode(true);
    const words = text.querySelector('.words');
    if (words) {
      const { gridTemplateColumns, marginLeft } = getComputedStyle(words);
      Object.assign(copy.querySelector('.words').style, { gridTemplateColumns, marginLeft, transition: 'none' });
    }
    return copy;
  }

  // what a button looks like right now.
  function lookOf(button) {
    const { width, height } = button.getBoundingClientRect();
    const text = button.lastChild.getBoundingClientRect();
    return {
      label: [...copyLabel(button.lastChild).childNodes],
      width,
      height,
      color: getComputedStyle(button).backgroundColor,
      // how far the text sits from the middle: it moves aside for the loading bar.
      aside: text.left + text.width / 2 - (button.getBoundingClientRect().left + width / 2),
    };
  }

  // the menu squeezed into the exact shape, place and colour of its button.
  function buttonShape({ element, button }, look) {
    const box = button.getBoundingClientRect();
    const origin = host.getBoundingClientRect();
    const left = button.classList.contains('right') ? box.right - look.width : box.left;
    const x = left - origin.left - parseFloat(element.style.left);
    const y = box.top - origin.top - parseFloat(element.style.top);
    return {
      transform: `translate(${x}px, ${y}px)`,
      width: `${look.width}px`,
      height: `${look.height}px`,
      borderColor: look.color,
      backgroundColor: look.color,
      boxShadow: '0 2px 8px rgba(0, 0, 0, .4)',
    };
  }

  // how far "download all" sits from the middle of the menu, because of the x beside it.
  const offCentre = ({ all, content }) =>
    all.offsetLeft + all.offsetWidth / 2 - content.offsetWidth / 2;

  // moves "download all" to where the button's text is, at the size of that text.
  function textShift(parts, look, text) {
    const middle = parts.all.offsetTop + parts.all.offsetHeight / 2;
    const size = text === parts.label ? ` scale(${scale})` : '';
    return { transform: `translate(${look.aside - offCentre(parts)}px, ${look.height / 2 - 1 - middle}px)${size}` };
  }

  function animateOpen(opening, look) {
    const { element, content, label } = opening;
    if (lessMotion.matches) {
      element.animate([{ opacity: 0 }, {}], 150);
      return;
    }
    const stretch = { duration: 450, easing: 'cubic-bezier(.5, .05, .2, 1)' };
    label.replaceChildren(...look.label);
    element.animate([buttonShape(opening, look), {}], stretch);
    // both texts travel together while one fades into the other.
    for (const text of [label, content]) text.animate([textShift(opening, look, text), {}], stretch);
    label.animate([{ opacity: 1 }, { opacity: 0 }], 140);
    content.animate([{ opacity: 0 }, {}], { duration: 220, delay: 120, fill: 'backwards' });
  }

  function closeMenu() {
    if (!menu) return;
    const closing = menu;
    const { element, content, label, button } = closing;
    menu = null;
    element.classList.add('closing');
    const finish = () => {
      const focused = element.contains(root.activeElement);
      element.remove();
      if (menu?.button === button) return;
      button.classList.remove('anchor');
      if (focused) button.focus({ preventScroll: true });
    };
    if (lessMotion.matches || !button.isConnected || button.hidden) {
      element.animate([{ opacity: 0 }], { duration: 150, fill: 'forwards' }).onfinish = finish;
      return;
    }
    const look = lookOf(button);
    const shrink = { duration: 320, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' };
    label.replaceChildren(...look.label);
    for (const text of [label, content]) text.animate([textShift(closing, look, text)], shrink);
    content.animate([{ opacity: 0 }], { duration: 150, fill: 'forwards' });
    label.animate([{ opacity: 1 }], { duration: 170, delay: 110, fill: 'forwards' });
    element.animate([buttonShape(closing, look)], shrink).onfinish = finish;
  }

  function openMenu(button, id, { post, files, look }) {
    closeMenu();
    stopMorph(button);
    // the button may have scrolled away or moved to another post during the lookup.
    if (!button.isConnected || button.hidden || button.dataset.post !== id) return;
    const pick = (chosen) => {
      // start first, so the menu shrinks into a button that already shows the progress.
      withStatus(id, () => saveFiles(id, post, chosen, files.length));
      closeMenu();
    };
    const add = (parent, tag, className, text) => {
      const el = document.createElement(tag);
      el.className = className;
      el.textContent = text;
      if (tag === 'button') el.type = 'button';
      parent.append(el);
      return el;
    };

    const element = document.createElement('div');
    element.className = 'menu';
    element.style.borderRadius = button.style.borderRadius.replace(/[\d.]+/g, (px) => px * scale);
    element.setAttribute('role', 'dialog');
    element.setAttribute('aria-label', 'Choose images to download');
    const content = add(element, 'div', 'content', '');
    const top = add(content, 'div', 'top', '');
    const close = add(top, 'button', 'close', '✕');
    close.title = 'Close';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', closeMenu);
    const all = add(top, 'button', 'all', '');
    setLabel(all, 'download', `Download all ${files.length} images`);
    all.addEventListener('click', () => pick(files));
    add(content, 'p', '', 'Or pick just one:');
    const grid = add(content, 'div', 'grid', '');
    for (const file of files) {
      const saved = downloaded.has(pageKey(id, file.number));
      const choice = add(grid, 'button', saved ? 'saved' : '', '');
      choice.title = `Download image ${file.number}${saved ? ' (already downloaded)' : ''}`;
      choice.setAttribute('aria-label', choice.title);
      if (file.preview) {
        const image = document.createElement('img');
        image.loading = 'lazy';
        image.alt = '';
        image.src = file.preview;
        choice.append(image);
      }
      const tag = add(choice, 'span', '', file.number);
      if (saved) setLabel(tag, 'check', file.number);
      choice.addEventListener('click', () => pick([file]));
    }
    // keep the site's own keyboard shortcuts from reacting while the menu is in use.
    element.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        closeMenu();
      }
    });

    const label = add(element, 'div', 'label', '');
    label.setAttribute('aria-hidden', 'true');

    root.append(element);
    // measured once: the size changes while it animates.
    const height = content.offsetHeight + 2;
    element.style.height = `${height}px`;
    label.style.top = `${all.offsetTop + all.offsetHeight / 2 - 10}px`;
    label.style.marginLeft = `${offCentre({ all, content }) - 131}px`;
    menu = { element, content, label, all, button, id, width: element.offsetWidth, height };
    button.classList.add('anchor');
    placeMenu();
    animateOpen(menu, look);
    all.focus({ preventScroll: true });
  }

  // keeps the menu over its button, stretching upwards from a bottom corner or if there is
  // no room below.
  function placeMenu() {
    if (!menu) return;
    const { element, button, id, width, height } = menu;
    if (!button.isConnected || button.hidden || button.dataset.post !== id) {
      closeMenu();
      return;
    }
    const { position } = button.style; // held to the screen or the page, like its button
    const origin = position === 'fixed' ? { left: 0, top: 0 } : host.getBoundingClientRect();
    const box = button.getBoundingClientRect();
    const viewWidth = document.documentElement.clientWidth;
    const alignRight = button.classList.contains('right');
    const wanted = alignRight ? box.right - width : box.left;
    const left = Math.max(8, Math.min(wanted, viewWidth - width - 8));
    const roomAbove = box.bottom - height > 0;
    menu.up ??= roomAbove && (button.classList.contains('bottom') || box.top + height > window.innerHeight);
    const top = menu.up ? box.bottom - height : box.top;
    element.style.position = position;
    element.style.left = `${left - origin.left}px`;
    element.style.top = `${top - origin.top}px`;
  }

  document.addEventListener('pointerdown', (event) => {
    if (!menu) return;
    const path = event.composedPath();
    if (!path.includes(menu.element)) closeMenu();
  }, true);
  window.addEventListener('blur', closeMenu); // clicks inside embedded frames, such as ads

  // which of 16 pixels light up first as an area goes from empty to solid (a bayer pattern).
  const DITHER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const PIXEL = 4; // size of one pixel of the bar
  const SCATTER = 8; // columns it takes for the front edge to go from solid to nothing

  function fillBar(button, text) {
    const [bar] = button.children;
    const canvas = bar.firstChild;
    const main = button === pageButton;
    const [columns, rows, gap] = main ? [29, 8, 4] : [10, 6, 3];
    // leave room for "100%" from the start, so the button keeps its size while it fills.
    const letters = text.replace(/\d+%$/, '100%').length;
    const textWidth = Math.max(main ? 50 : 42, Math.ceil(letters * 8.5 + 10));
    const barWidth = columns * PIXEL;
    button.style.paddingLeft = `${gap + barWidth}px`;
    button.style.width = `${gap + barWidth + textWidth}px`;
    Object.assign(bar.style, {
      left: `${gap}px`, top: `${gap}px`, width: `${barWidth}px`, height: `${rows * PIXEL}px`,
    });

    const percent = text.match(/(\d+)%$/)?.[1];
    bar.classList.toggle('unknown', !percent);
    const cloud = 12; // columns
    bar.style.setProperty('--steps', columns + cloud);
    canvas.width = percent ? columns : cloud; // also clears it
    canvas.height = rows;
    canvas.style.width = `${canvas.width * PIXEL}px`;
    const front = (percent / 100) * (columns + SCATTER);
    const ink = canvas.getContext('2d');
    ink.fillStyle = '#111';
    for (let x = 0; x < canvas.width; x++) {
      const density = percent ? (front - x) / SCATTER : 1 - Math.abs(x + 0.5 - cloud / 2) / (cloud / 2);
      for (let y = 0; y < rows; y++) {
        if (density > (DITHER[(y % 4) * 4 + (x % 4)] + 0.5) / 16) ink.fillRect(x, y, 1, 1);
      }
    }
  }

  // resizes the button smoothly between its label and the loading bar, and whenever the
  // text beside the bar gets longer or shorter. `lookBefore` runs before the button is
  // changed, `morph` after it.
  // sizes on screen are divided by `scale` to get the button's own pixels.
  function lookBefore(button, swaps) {
    const box = button.getBoundingClientRect();
    const look = { width: box.width / scale, target: button.style.width, ghost: null };
    if (!swaps) return look;
    look.color = getComputedStyle(button).backgroundColor;
    const [bar] = button.children;
    const text = button.lastChild;
    const spot = text.getBoundingClientRect();
    const ghostText = copyLabel(text);
    ghostText.style.left = `${(spot.left - box.left) / scale}px`;
    ghostText.style.top = `${(spot.top - box.top) / scale}px`;
    ghostText.style.lineHeight = `${spot.height / scale}px`; // same height as inside the button
    look.ghost = document.createElement('span');
    look.ghost.className = 'ghost';
    look.ghost.setAttribute('aria-hidden', 'true');
    look.ghost.style.width = `${look.width}px`;
    if (button.classList.contains('busy')) {
      const ghostBar = bar.cloneNode(true);
      ghostBar.firstChild.getContext('2d').drawImage(bar.firstChild, 0, 0);
      look.ghost.append(ghostBar);
    } else {
      // keep the label in the middle while the button grows around it.
      look.ghost.style.left = '50%';
      look.ghost.style.marginLeft = `${-look.width / 2}px`;
    }
    look.ghost.append(ghostText);
    return look;
  }

  function stopMorph(button) {
    for (const animation of button.getAnimations({ subtree: true })) {
      if (animation.id === 'morph') animation.cancel();
    }
    button.querySelector('.ghost')?.remove();
  }

  function morph(button, { width, target, color, ghost }) {
    const timing = { id: 'morph', duration: 320, easing: 'cubic-bezier(.4, 0, .2, 1)' };
    if (!ghost) {
      if (button.style.width !== target) {
        button.animate([{ width: `${width}px` }, { width: button.style.width }], timing);
      }
      return;
    }
    stopMorph(button);
    const [bar] = button.children;
    const text = button.lastChild;
    const end = button.getBoundingClientRect().width / scale;
    button.animate([{ width: `${width}px`, minWidth: 0 }, { width: `${end}px`, minWidth: 0 }], timing);
    button.animate([{ backgroundColor: color }, {}], timing);
    if (button.classList.contains('busy')) {
      // the bar stretches open from the left edge, pushing the number to its place.
      button.animate([{ paddingLeft: bar.style.left }, {}], timing);
      bar.animate([{ width: 0 }, {}], timing);
    }
    text.animate([{ opacity: 0 }, {}], { id: 'morph', duration: 200, delay: 120, fill: 'backwards' });
    bar.after(ghost);
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], { id: 'morph', duration: 140, fill: 'forwards' })
      .onfinish = () => ghost.remove();
  }

  function paint(button, idleWords, doneWords) {
    const id = button.dataset.post;
    if (!id) return;
    const busy = status.get(id);
    const done = downloaded.has(id);
    const wasBusy = button.classList.contains('busy');
    // an open menu does its own stretching and covers the button meanwhile.
    const moves = (busy || wasBusy) && !button.hidden && !lessMotion.matches &&
      !button.classList.contains('anchor');
    const before = moves && lookBefore(button, Boolean(busy) !== wasBusy);
    button.classList.toggle('busy', Boolean(busy));
    button.classList.toggle('done', done);
    const text = button.lastChild;
    if (busy) text.textContent = busy;
    // this runs often, so only redraw the icon when it has to change.
    else if (text.dataset.icon !== String(done) || !text.querySelector('.icon')) {
      setLabel(text, done ? 'check' : 'download', done ? doneWords : idleWords);
      text.dataset.icon = done;
    }
    if (busy) fillBar(button, busy);
    else button.style.width = button.style.paddingLeft = '';
    if (before) morph(button, before);
    button.title = done ? 'Already downloaded. Click to download again.' : 'Download original';
  }

  const thumbs = new Map(); // thumbnail element -> { link, button }
  let mainMedia = null;
  let mainRadius = 0;
  let mainLayer = 0;
  let sized = null; // the picture that has the chosen size
  const originals = new Map(); // post id -> address of its original picture, or null

  function refreshButtons() {
    paint(pageButton, 'Download', 'Downloaded');
    for (const { button } of thumbs.values()) paint(button, '', '');
  }

  const MAIN_MEDIA = [
    '#gelcomVideoContainer', '#gelcomVideoPlayer', '#image', '#main_image', '#wallpaper',
    '[data-test-id="pin-closeup-image"] :is(img, video)',
    '#image-container :is(img, video)', 'section.image-container :is(img, video)',
    '.content_push > :is(video, img[width])', '.post-show-image',
    '#img_filter :is(img[src*="pic.nijie.net"], video)', '#view_img',
    '.post__files :is(img, video)', '.post__thumbnail :is(img, video)', '.scrape-files :is(img, video)',
  ].join(',');

  // the post's own image: a known spot if the site has one, otherwise the first
  // big picture or video that is not a link to a different post.
  function findMainMedia(pageId) {
    const area = (el) => {
      const { width, height } = el.getBoundingClientRect();
      return width >= 60 && height >= 60 ? width * height : 0;
    };
    // e461 has the posts before and after waiting beside the screen on small windows.
    const known = [...document.querySelectorAll(MAIN_MEDIA)].filter(area);
    const onScreen = (el) => {
      const { left, right } = el.getBoundingClientRect();
      return right > 0 && left < window.innerWidth;
    };
    if (known.length) return known.find(onScreen) || known[0];
    const big = [...document.querySelectorAll('img, video, canvas')].filter((el) => {
      const link = el.closest('a[href]');
      const linkedId = link && postIdFrom(link.href);
      return area(el) >= 40000 && (!linkedId || linkedId === pageId);
    });
    const largest = Math.max(0, ...big.map(area));
    return big.find((el) => area(el) >= largest / 2) || null;
  }

  // images that link to a post other than the one being viewed.
  function linkedImages(pageId) {
    const images = [];
    for (const link of document.querySelectorAll('a[href]')) {
      const id = postIdFrom(link.href);
      if (!id || id === pageId || link.matches('[rel=prev], [rel=next], .nav-overlay')) continue; // arrows are not images
      const image =
        link.querySelector(site.picture || 'img, video, canvas') || (link.textContent.trim() ? null : link);
      if (image) images.push({ id, image, link }); // otherwise it is a plain text link
    }
    return images;
  }

  // where the picture itself is on screen. a tall video in a wide player has empty space
  // on both sides, which does not count.
  function shownBox(image) {
    const box = image.getBoundingClientRect();
    const width = image.videoWidth || image.naturalWidth || shapes.get(image)?.width;
    const height = image.videoHeight || image.naturalHeight || shapes.get(image)?.height;
    if (!width || !height || !['contain', 'scale-down'].includes(getComputedStyle(image).objectFit)) return box;
    const zoom = Math.min(box.width / width, box.height / height);
    const spare = { x: box.width - width * zoom, y: box.height - height * zoom };
    if (spare.x < 2 && spare.y < 2) return box;
    return new DOMRect(box.x + spare.x / 2, box.y + spare.y / 2, width * zoom, height * zoom);
  }

  // how round the image looks at the corner its button sits in. the rounding may come from
  // the image itself or from a box around it that cuts its corners off or outlines them.
  // that box can be far up: x wraps its videos in many layers.
  function cornerRadius(image, onLeft) {
    const [edge, side] = [bottom ? 'bottom' : 'top', onLeft ? 'left' : 'right'];
    const name = `border${bottom ? 'Bottom' : 'Top'}${onLeft ? 'Left' : 'Right'}Radius`;
    const box = shownBox(image);
    let radius = 0;
    for (let el = image; el && el !== document.body; el = el.parentElement) {
      const style = getComputedStyle(el);
      const value = style[name];
      if (!parseFloat(value)) continue;
      if (el === image || style.overflowX !== 'visible' || parseFloat(style.borderTopWidth)) {
        const area = el.getBoundingClientRect();
        if (Math.abs(area[side] - box[side]) <= 2 && Math.abs(area[edge] - box[edge]) <= 2) {
          const size = Math.min(area.width, area.height);
          const own = value.split(' ')[0];
          const px = own.endsWith('%') ? (parseFloat(own) / 100) * size : parseFloat(own);
          radius = Math.max(radius, Math.min(px, size / 2));
        }
      }
    }
    return radius;
  }

  // follows a rounded corner: rounds the button's own corner to run alongside it, and moves
  // the button inwards when the corner is too round for that. returns the distance to keep.
  function matchCorner(button, radius, onLeft, gap) {
    const own = Math.min(Math.max(0, radius - gap), 10 * scale); // more would cut into the loading bar
    const corners = [0, 0, 0, 0]; // clockwise from the top left
    corners[bottom ? (onLeft ? 3 : 2) : (onLeft ? 0 : 1)] = `${own / scale}px`;
    button.style.borderRadius = corners.join(' ');
    return Math.max(gap, Math.ceil(radius - own - (radius - gap - own) / Math.SQRT2));
  }

  const isBooru = SITE_GROUPS.boorus.includes(siteName);

  // gives the post's own picture the size from the settings. extras.js has the styles.
  function sizeMain(pageId) {
    const size = isBooru && pageId && settings.imageSize;
    const picture = size && size !== 'site' ? findMainMedia(pageId) : null;
    if (sized && sized !== picture) delete sized.dataset.stippleSize;
    sized = picture;
    if (picture?.tagName !== 'IMG') return; // video players have their own ideas about size
    if (picture.dataset.stippleSize !== size) picture.dataset.stippleSize = size;
    if (size === 'full') showOriginal(pageId, picture);
  }

  // swaps the smaller copy that many boorus show for the original.
  async function showOriginal(id, picture) {
    if (!originals.has(id)) {
      originals.set(id, null); // only ask once
      try {
        const [file] = (await site.get(id)).files;
        const isPicture = /^(jpe?g|png|gif|webp|avif)$/.test(file?.ext || extFromUrl(file?.url || ''));
        if (isPicture) originals.set(id, new URL(file.url, location.href).href);
      } catch (error) {
        console.warn('[stipple]', error);
      }
    }
    const url = originals.get(id);
    if (!url || sized !== picture || postIdFrom(location.href) !== id || picture.src === url) return;
    if (picture.dataset.stippleOriginal === url) return; // tried before, and the site put its own back
    picture.dataset.stippleOriginal = url;
    // load it first, so the picture does not go blank meanwhile, or for good if this fails.
    const ready = Object.assign(new Image(), { src: url });
    try {
      await ready.decode();
    } catch {
      return;
    }
    if (sized !== picture || settings.imageSize !== 'full') return;
    if (picture.parentElement.tagName === 'PICTURE') {
      for (const source of picture.parentElement.querySelectorAll('source')) source.remove();
    }
    picture.removeAttribute('srcset');
    picture.src = url;
  }

  function dimDownloaded(images) {
    const wanted = new Set(
      isBooru && settings.dimDownloaded ? images.filter(({ id }) => downloaded.has(id)).map(({ image }) => image) : []
    );
    if (!isBooru) return; // others have their own reasons to dim, see extras.js
    for (const el of document.querySelectorAll('[data-stipple-dim]')) if (!wanted.has(el)) delete el.dataset.stippleDim;
    for (const el of wanted) el.dataset.stippleDim ??= '';
  }

  // ───────────── arrow keys ─────────────
  // on a list, the arrows turn the page. on a post, they go through the list it was opened from.
  const LIST = 'stipple:list'; // remembered for this tab only
  function pageLinks() {
    const current = document.querySelector('#paginator b, .pagination b');
    const beside = (side) => (current?.[side]?.matches('a[href]') ? current[side] : null);
    const pages = '#paginator, .pagination';
    return {
      next: document.querySelector(`:is(${pages}) a[href]:is([rel="next"], [alt="next"])`) || beside('nextElementSibling'),
      previous: document.querySelector(`:is(${pages}) a[href]:is([rel="prev"], [alt="back"])`) || beside('previousElementSibling'),
    };
  }
  function rememberList(images) {
    const { next, previous } = pageLinks();
    const posts = [...new Map(images.map(({ id, link }) => [id, link.href]))];
    if (posts.length) {
      sessionStorage.setItem(LIST, JSON.stringify({ posts, next: next?.href, previous: previous?.href }));
    }
  }
  function goTo(way) {
    const pageId = postIdFrom(location.href);
    if (!pageId) {
      pageLinks()[way]?.click();
      return;
    }
    const list = JSON.parse(sessionStorage.getItem(LIST) || '{"posts":[]}');
    const at = list.posts.findIndex(([id]) => id === pageId);
    const post = list.posts[at + (way === 'next' ? 1 : -1)];
    if (at >= 0 && (post || list[way])) {
      location.href = post ? post[1] : list[way];
      return;
    }
    // not opened from a list: use the site's own links, if it has them.
    const own = document.querySelector(`a[rel="${way === 'next' ? 'next' : 'prev'}"][href]`) ||
      [...document.querySelectorAll('a[href]')].find((a) => a.textContent.trim().toLowerCase() === way);
    own?.click();
  }
  document.addEventListener('keydown', (event) => {
    const way = { ArrowRight: 'next', ArrowLeft: 'previous' }[event.key];
    if (!way || !settings.arrowKeys || !SITE_GROUPS.arrows.includes(siteName)) return;
    if (event.repeat || event.defaultPrevented || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
    // not while typing, or moving through a video.
    const target = event.composedPath()[0];
    if (target.isContentEditable || target.closest?.('input, textarea, select, video, audio, [role="slider"]')) return;
    // these two do it themselves on posts opened from a search, even past the end of the list.
    if (['gelbooru', 'safebooru'].includes(siteName) && postIdFrom(location.href) && /[?&]tags=./.test(location.search)) return;
    event.preventDefault();
    goTo(way);
  });

  function setCorner(button, onLeft) {
    button.classList.toggle('right', !onLeft);
    button.classList.toggle('bottom', bottom);
  }

  // look for new or removed images.
  function scan() {
    if (!host.isConnected) document.documentElement.append(host);
    const { enabled } = settings; // switched off means no buttons at all
    const openId = site.find ? null : postIdFrom(location.href);
    sizeMain(openId);
    const pageId = enabled ? openId : null;
    findHeaders();
    for (const header of headers.keys()) headers.set(header, layerOf(header));
    pageButton.dataset.post = pageId || '';
    setCorner(pageButton, left);
    mainMedia = pageId ? findMainMedia(pageId) : null;
    mainRadius = mainMedia ? cornerRadius(mainMedia, left) : 0;
    mainLayer = mainMedia ? layerOf(mainMedia) : 0;

    const found = new Set();
    const images = site.find ? (enabled ? site.find() : []) : linkedImages(openId);
    dimDownloaded(images);
    if (settings.arrowKeys && !openId && SITE_GROUPS.arrows.includes(siteName)) rememberList(images);
    for (const { id, image, link } of enabled ? images : []) {
      found.add(image);
      let thumb = thumbs.get(image);
      if (!thumb) {
        thumb = { button: makeButton() };
        thumb.button.className = 'thumb';
        thumbs.set(image, thumb);
      }
      thumb.link = link;
      thumb.layer = layerOf(image);
      thumb.radius = cornerRadius(image, thumbsLeft);
      setCorner(thumb.button, thumbsLeft);
      thumb.button.dataset.post = id;
    }
    for (const [image, { button }] of thumbs) {
      if (!found.has(image)) {
        button.remove();
        thumbs.delete(image);
      }
    }
    refreshButtons();
    place();
  }

  // true when the thumbnail's corner can really be seen, i.e. it is not cut off
  // by a carousel or covered by a menu or popup. headers do not count: buttons slide under them.
  function cornerVisible(link, image, x, y) {
    const stack = document.elementsFromPoint(x, y).filter((el) => el !== host && !inHeader(el, image));
    const top = stack[0];
    if (site.find) {
      // `link` is the whole post here, so also check that the image itself reaches this spot.
      // pictures that ignore the mouse are not in `stack`, but the boxes around them are.
      const box = image.getBoundingClientRect();
      const around = [image];
      for (let el = image.parentElement; el && el !== link.parentElement; el = el.parentElement) {
        const area = el.getBoundingClientRect();
        const fits = Math.abs(area.right - box.right) < 4 && Math.abs(area.left - box.left) < 4 &&
          Math.abs(area.top - box.top) < 4;
        if (around.length < 3 || fits) around.push(el);
      }
      return link.contains(top || null) &&
        around.some((el) => stack.includes(el));
    }
    return Boolean(top) && (link.contains(top) || Boolean(link.parentElement?.contains(top)));
  }

  // ───────────── headers ─────────────
  // bars that stay at the top of the screen, with the layer each one is on. buttons go one
  // layer below them, so the browser itself slides them under, exactly in step with the page.
  const headers = new Map();

  function findHeaders() {
    for (const header of headers.keys()) if (!header.isConnected) headers.delete(header);
    for (const part of [0.1, 0.5, 0.9]) {
      // there can be a second bar right below the first.
      for (let y = 1, tries = 0; tries < 3; tries++) {
        let below = y;
        for (const el of document.elementsFromPoint(window.innerWidth * part, y)) {
          if (el === host) continue;
          let header = el;
          while (header && !/fixed|sticky/.test(getComputedStyle(header).position)) header = header.parentElement;
          if (!header) continue;
          const { bottom, width } = header.getBoundingClientRect();
          // headers are wide and near the top. other floating things are not headers.
          if (width < window.innerWidth / 3 || bottom > window.innerHeight / 2) continue;
          if (!headers.has(header)) headers.set(header, layerOf(header));
          below = Math.max(below, bottom + 1);
        }
        if (below <= y) break;
        y = below;
      }
    }
  }

  const inHeader = (el, image) =>
    [...headers.keys()].some((header) => header.contains(el) && !header.contains(image));

  // the layer (z-index) something is on, seen from the whole page. a box that keeps its
  // own layers inside takes everything in it along, so the outermost one decides.
  function layerOf(element) {
    let layer = 0;
    for (let el = element; el && el !== document.documentElement; el = el.parentElement) {
      const style = getComputedStyle(el);
      const placed = style.position !== 'static' ||
        /flex|grid/.test(el.parentElement ? getComputedStyle(el.parentElement).display : '');
      const own = placed && style.zIndex !== 'auto';
      if (own) layer = Number(style.zIndex);
      else if (
        /fixed|sticky/.test(style.position) || style.opacity !== '1' || style.isolation === 'isolate' ||
        style.mixBlendMode !== 'normal' || /transform|opacity|filter|perspective/.test(style.willChange) ||
        /paint|layout|strict|content/.test(style.contain) ||
        ['transform', 'translate', 'scale', 'rotate', 'filter', 'backdropFilter', 'perspective', 'clipPath', 'maskImage']
          .some((name) => style[name] && style[name] !== 'none')
      ) layer = 0;
    }
    return layer;
  }

  // the layer for an image's button, or null when there is no room between image and header.
  function layerFor(image, layer) {
    const above = [...headers].filter(([header]) => !header.contains(image)).map(([, its]) => its);
    if (!above.length) return TOP_LAYER;
    const lowest = Math.min(...above);
    return lowest > layer ? Math.min(lowest - 1, TOP_LAYER) : null;
  }
  const TOP_LAYER = 2147483645;

  // without room for a layer, the button is on top of everything and the part of it that is
  // under a header has to be cut off by hand. that is always a moment behind while scrolling.
  function coveredBy(image, x, top, height) {
    if (top >= window.innerHeight || top + height <= 0) return 0;
    let covered = 0;
    for (const header of headers.keys()) {
      if (header.contains(image)) continue;
      const box = header.getBoundingClientRect();
      if (box.top > Math.max(top + covered, 0) + 1 || box.bottom <= top || x < box.left || x > box.right) continue;
      // a picture opened over the whole page covers the header, not the other way around.
      const y = Math.max(box.top, top, 0) + 1;
      const stack = document.elementsFromPoint(x, y);
      const at = stack.findIndex((el) => header.contains(el));
      const picture = stack.findIndex((el) => el !== host && el.contains(image));
      if (at >= 0 && (picture < 0 || at < picture)) covered = Math.max(covered, box.bottom - top);
    }
    return Math.min(covered, height);
  }

  function putInLayer(button, layer, covered) {
    button.style.zIndex = layer ?? TOP_LAYER;
    button.style.clipPath = covered > 0 ? `inset(${covered / scale}px 0 0 0)` : '';
  }

  // line the buttons up with their images.
  function place() {
    placeButtons();
    placeMenu();
  }

  // some pictures stay put while the page scrolls, such as those in a side column. their
  // buttons are held to the screen instead of the page, so they do not drift along with it.
  function staysPut(image, thumb, top) {
    const { scrollY } = window;
    if (thumb.pinned === undefined) {
      thumb.pinned = false;
      for (let el = image; el && el !== document.body && !thumb.pinned; el = el.parentElement) {
        const { position, top: stop } = getComputedStyle(el);
        thumb.pinned = position === 'fixed' ||
          (position === 'sticky' && Math.abs(el.getBoundingClientRect().top - parseFloat(stop)) < 1);
      }
    } else if (scrollY !== thumb.scrollY) {
      // did it move along with the page since last time?
      thumb.pinned = Math.abs(top - thumb.top) < Math.abs(scrollY - thumb.scrollY) / 2;
    }
    Object.assign(thumb, { top, scrollY });
    return thumb.pinned;
  }

  function placeButtons() {
    findHeaders();
    const origin = host.getBoundingClientRect();
    const viewWidth = document.documentElement.clientWidth;
    const viewHeight = window.innerHeight;
    const moves = [];
    // never past the right side of the page, where a button would make the page scroll sideways.
    const keepIn = (x, button) =>
      Math.min(x, button.classList.contains('right') ? viewWidth : viewWidth - button.offsetWidth * scale);

    // buttons in a bottom corner are placed by their bottom edge.
    const topOf = (y, button) => (bottom ? y - button.offsetHeight * scale : y);

    for (const [image, thumb] of thumbs) {
      const { link, button, radius } = thumb;
      const box = shownBox(image);
      const inset = matchCorner(button, radius, thumbsLeft, 4);
      const x = thumbsLeft ? box.left + inset : box.right - inset;
      const y = bottom ? box.bottom - inset : box.top + inset;
      const seen = { x: thumbsLeft ? x + 12 : x - 12, y: bottom ? y - 12 : y + 12 }; // a spot under the button
      const visible =
        box.width >= 40 && box.height >= 40 && box.bottom > 0 && box.top < viewHeight &&
        // keep an open menu's button steady even if something passes over it.
        (menu?.button === button || cornerVisible(link, image, seen.x, Math.min(Math.max(seen.y, 1), viewHeight - 1)));
      const pinned = staysPut(image, thumb, box.top);
      const from = pinned ? { left: 0, top: 0 } : origin;
      const layer = layerFor(image, thumb.layer);
      const half = (button.offsetWidth * scale) / 2;
      const covered = visible && layer === null
        ? coveredBy(image, x + shift.x + (thumbsLeft ? half : -half), topOf(y + shift.y, button), button.offsetHeight * scale) : 0;
      moves.push([button, visible, pinned, keepIn(x + shift.x, button) - from.left, y + shift.y - from.top, layer, covered]);
    }
    for (const [button, visible, pinned, x, y, layer, covered] of moves) {
      button.hidden = !visible;
      button.style.position = pinned ? 'fixed' : 'absolute';
      button.style.left = `${x}px`;
      button.style.top = `${y}px`;
      putInLayer(button, layer, covered);
    }

    pageButton.hidden = !pageButton.dataset.post;
    if (pageButton.hidden) return;
    const box = mainMedia?.isConnected ? shownBox(mainMedia) : null;
    if (!box || !box.width) {
      // no image found (yet): fall back to the corner of the window.
      putInLayer(pageButton, TOP_LAYER, 0);
      pageButton.style.position = 'fixed';
      pageButton.style.left = `${keepIn((left ? 20 : viewWidth - 20) + shift.x, pageButton)}px`;
      pageButton.style.top = `${(bottom ? viewHeight - 20 : 70) + shift.y}px`;
      return;
    }
    // only next to the image's real corner, not when that is off to the side.
    const atCorner = left ? box.left >= 0 : box.right <= viewWidth;
    const inset = matchCorner(pageButton, atCorner ? mainRadius : 0, left, 8);
    const side = left ? Math.max(box.left, 0) + inset : Math.min(box.right, viewWidth) - inset;
    const x = keepIn(side + shift.x, pageButton);
    // it scrolls along with the image, and slides under the site's header like the image does.
    const y = (bottom ? box.bottom - inset : box.top + inset) + shift.y;
    pageButton.style.position = 'absolute';
    pageButton.style.left = `${x - origin.left}px`;
    pageButton.style.top = `${y - origin.top}px`;
    const layer = layerFor(mainMedia, mainLayer);
    const half = (pageButton.offsetWidth * scale) / 2;
    putInLayer(pageButton, layer, layer === null
      ? coveredBy(mainMedia, x + (left ? half : -half), topOf(y, pageButton), pageButton.offsetHeight * scale) : 0);
  }

  let placeQueued = false;
  function queuePlace() {
    if (placeQueued) return;
    placeQueued = true;
    requestAnimationFrame(() => {
      placeQueued = false;
      place();
    });
  }
  let scanTimer = 0;
  function queueScan() {
    scanTimer ||= setTimeout(() => {
      scanTimer = 0;
      scan();
    }, 150);
  }

  scan();
  new MutationObserver(queueScan).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('load', queueScan, true); // images finishing loading
  document.addEventListener('loadedmetadata', queueScan, true); // videos getting their shape
  document.addEventListener('scroll', queuePlace, { capture: true, passive: true });
  window.addEventListener('resize', queuePlace);
  setInterval(scan, 1000); // catches address changes and late layout shifts
})();
