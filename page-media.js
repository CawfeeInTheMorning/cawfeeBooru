// Runs inside X (Twitter), OnlyFans and Fansly pages. These sites tell their own page where
// every photo and video is; this remembers those links so content.js can ask for them.
// It only ever sees what your account can already open, and it sends nothing anywhere.
(() => {
  'use strict';
  const listOf = (value) => (Array.isArray(value) ? value : []);
  const walk = (value, visit) => {
    if (!value || typeof value !== 'object' || visit(value)) return;
    for (const key in value) walk(value[key], visit);
  };
  // The part of an address that stays the same when the site signs it again.
  const pathOf = (url) => {
    try {
      return new URL(url, location.href).pathname;
    } catch {
      return null;
    }
  };

  // Each site has:
  //   isData(url)   true for the answers that hold posts
  //   collect(data) remembers what is in one answer
  //   owner(key)    post id for the picture with this name or address
  //   post(id)      { artist, media }
  //   size(url)     { width, height } of a video, if the site tells (optional)
  function x() {
    const posts = new Map(); // post id -> { artist, media }
    const owners = new Map(); // picture name -> post id
    const pictureName = (url) => /([^/?]+?)(?:\.\w+)?(?:\?|$)/.exec(url)?.[1];
    return {
      isData: (url) => /\/graphql\//.test(url),
      collect: (data) => walk(data, (value) => {
        if (!Array.isArray(value) || !value[0]?.media_url_https) return false;
        // The link names the post the media belongs to, even inside reposts and quotes.
        const [, artist, id] = /([^/]+)\/status\/(\d+)/.exec(value[0].expanded_url) || [];
        if (!id) return true;
        if ((posts.get(id)?.media.length || 0) <= value.length) posts.set(id, { artist, media: value });
        for (const { media_url_https: picture } of value) owners.set(pictureName(picture), id);
        return true;
      }),
      owner: (name) => owners.get(name),
      post: (id) => posts.get(id),
    };
  }

  // Files are listed as { url, ext, preview }, or without a url if the account cannot
  // open them or they are copy-protected.
  function onlyfans() {
    const posts = new Map(); // post or message id -> { author, media }
    const owners = new Map(); // address of a picture or video -> post id
    const names = new Map(); // user id -> user name
    const sizes = new Map(); // address of a picture or video -> its real size
    const read = ({ type, canView, files = {}, source, videoSources }) => {
      const open = canView !== false && !files.drm;
      const best = files.full?.url || files.source?.url || source?.source ||
        ['720', '480', '240'].map((size) => videoSources?.[size]).find(Boolean);
      return {
        url: open ? best : null,
        ext: type === 'video' || type === 'gif' ? 'mp4' : undefined,
        preview: files.thumb?.url || files.squarePreview?.url || files.preview?.url,
      };
    };
    return {
      isData: (url) => /\/api2\/v2\//.test(url),
      collect: (data) => walk(data, (value) => {
        if (value.id && value.username) names.set(String(value.id), value.username);
        const media = listOf(value.media).filter((item) => item?.id && item.type !== 'audio');
        if (!value.id || !media.length) return false;
        const id = String(value.id);
        const author = value.author || value.fromUser;
        posts.set(id, { author: String(author?.id), media: media.map(read) });
        for (const item of media) {
          const size = [item.files?.full, item.files?.source, item.info?.source, item.source]
            .find((version) => version?.width && version.height);
          walk([item.files, item.source, item.videoSources], (part) => {
            for (const url of Object.values(part)) {
              if (typeof url !== 'string' || !/^https?:/.test(url)) continue;
              owners.set(pathOf(url), id);
              if (size) sizes.set(pathOf(url), { width: size.width, height: size.height });
            }
          });
        }
        return false; // the author's name is further inside
      }),
      owner: (url) => owners.get(pathOf(url)),
      size: (url) => sizes.get(pathOf(url)),
      post(id) {
        const post = posts.get(id);
        return post && { artist: names.get(post.author), media: post.media };
      },
    };
  }

  // Fansly loads its pictures itself and shows them under temporary "blob:" addresses.
  // This remembers which real address each of those came from.
  function watchBlobs(isPicture) {
    const sources = new WeakMap(); // loaded picture -> real address
    const bySize = new Map(); // bytes -> real address, or null if two pictures are equally big
    const shown = new Map(); // blob address -> { source, size }
    const keep = (data, url) => {
      if (!data || typeof data !== 'object' || !isPicture(url)) return;
      const size = data.size ?? data.byteLength;
      if (!size) return;
      sources.set(data, url);
      const other = bySize.get(size);
      bySize.set(size, other === undefined || pathOf(other) === pathOf(url) ? url : null);
    };
    for (const method of ['blob', 'arrayBuffer']) {
      const original = Response.prototype[method];
      Response.prototype[method] = function (...args) {
        const result = original.apply(this, args);
        result.then((data) => keep(data, this.url), () => {});
        return result;
      };
    }
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (...args) {
      this.addEventListener('load', () => {
        if (['blob', 'arraybuffer'].includes(this.responseType)) keep(this.response, this.responseURL);
      });
      return send.apply(this, args);
    };
    // Answers read piece by piece pass none of the watched steps, so read a copy.
    const { fetch } = window;
    window.fetch = function (...args) {
      const result = fetch.apply(this, args);
      result.then((response) => {
        if (site.isData(response.url)) response.clone().text().catch(() => {});
        else if (isPicture(response.url) && /^image\//.test(response.headers.get('content-type'))) {
          response.clone().blob().catch(() => {});
        }
      }).catch(() => {});
      return result;
    };
    const { createObjectURL } = URL;
    URL.createObjectURL = function (data) {
      const address = createObjectURL.call(this, data);
      if (data instanceof Blob) shown.set(address, { source: sources.get(data), size: data.size });
      return address;
    };
    return {
      sourceOf(address) {
        const picture = shown.get(address);
        return picture ? picture.source || bySize.get(picture.size) : address;
      },
    };
  }

  // Fansly sends posts, sets, files and people separately, linked by their ids.
  function fansly() {
    const posts = new Map(); // post or message id -> { author, contents: file or set ids }
    const postOf = new Map(); // file or set id -> post id
    const sets = new Map(); // set id -> file ids
    const setOf = new Map(); // file id -> set id
    const isData = (url) => /^https:\/\/[\w.]*fansly\.com\/api\//.test(url);
    const files = new Map(); // file id -> { author, url, ext, preview }
    const owners = new Map(); // address of a picture or video -> file id
    const names = new Map(); // account id -> user name
    const blobs = watchBlobs((url) => /^https:\/\/[\w.]*fansly\.com\//.test(url) && !isData(url));
    const linkOf = (version) => listOf(version?.locations)[0]?.location;
    const read = ({ media, accountId, access }) => {
      const versions = [media, ...listOf(media.variants)].filter(linkOf);
      const isVideo = media.mimetype.startsWith('video/');
      const usable = isVideo
        ? versions.filter((v) => v.mimetype === 'video/mp4')
          .sort((a, b) => (b === media) - (a === media) || (b.height || 0) - (a.height || 0))
        : versions.filter((v) => v.mimetype?.startsWith('image/'));
      const pictures = versions.filter((v) => v.mimetype?.startsWith('image/'))
        .sort((a, b) => (a.width || 0) - (b.width || 0));
      return {
        author: accountId,
        url: access === false ? null : linkOf(usable[0]),
        ext: isVideo ? 'mp4' : undefined,
        preview: linkOf(pictures[0]),
      };
    };
    return {
      isData,
      collect: (data) => walk(data, (value) => {
        const { id } = value;
        if (!id) return false;
        if (value.username) names.set(id, value.username);
        if (Array.isArray(value.accountMediaIds)) {
          sets.set(id, value.accountMediaIds);
          for (const file of value.accountMediaIds) setOf.set(file, id);
        } else if (value.media?.mimetype && value.mediaId) {
          files.set(id, read(value));
          for (const version of [value.media, ...listOf(value.media.variants),
            value.preview, ...listOf(value.preview?.variants)]) {
            for (const place of listOf(version?.locations)) owners.set(pathOf(place.location), id);
          }
        } else if (listOf(value.attachments).length) {
          const contents = value.attachments.map((item) => item.contentId);
          posts.set(id, { author: value.accountId || value.senderId, contents });
          for (const content of contents) postOf.set(content, id);
        }
        return false;
      }),
      owner(url) {
        const file = owners.get(pathOf(blobs.sourceOf(url)));
        return postOf.get(file) || postOf.get(setOf.get(file)) || file;
      },
      post(id) {
        // Files can also show up without their post, for example in a gallery.
        const { author, contents } = posts.get(id) ||
          { author: files.get(id)?.author, contents: [id] };
        const media = contents.flatMap((content) => sets.get(content) || [content])
          .map((file) => files.get(file)).filter(Boolean);
        return media.length ? { artist: names.get(author), media } : null;
      },
    };
  }

  const site = { 'x.com': x, 'onlyfans.com': onlyfans, 'fansly.com': fansly }[location.hostname]?.();
  if (!site) return;

  const collectSafely = (value) => {
    try {
      site.collect(typeof value === 'string' ? JSON.parse(value) : value);
    } catch { /* not post data */ }
  };
  for (const method of ['json', 'text']) {
    const original = Response.prototype[method];
    Response.prototype[method] = function (...args) {
      const result = original.apply(this, args);
      if (site.isData(this.url)) result.then(collectSafely, () => {});
      return result;
    };
  }
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', () => {
      if (!site.isData(this.responseURL)) return;
      if (['', 'text', 'json'].includes(this.responseType)) collectSafely(this.response);
    });
    return send.apply(this, args);
  };

  // content.js asks "owner <picture name or address>", "post <id>" or "size <address>" and is answered right away.
  document.addEventListener('cawfeeBooru:ask', ({ detail }) => {
    const [kind, value] = String(detail).split(' ');
    const answer = site[kind]?.(value);
    document.dispatchEvent(
      new CustomEvent('cawfeeBooru:answer', { detail: JSON.stringify(answer ?? null) })
    );
  });
})();
