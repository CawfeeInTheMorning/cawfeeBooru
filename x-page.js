// Runs inside X (Twitter) pages. X tells its own page where every photo and video is;
// this remembers those links so content.js can ask for them. It sends nothing anywhere.
(() => {
  'use strict';
  const posts = new Map(); // post id -> { artist, media }
  const owners = new Map(); // picture name -> post id

  const pictureName = (url) => /([^/?]+?)(?:\.\w+)?(?:\?|$)/.exec(url)?.[1];

  function keep(id, artist, media) {
    if ((posts.get(id)?.media.length || 0) <= media.length) posts.set(id, { artist, media });
    for (const { media_url_https: picture } of media) owners.set(pictureName(picture), id);
  }

  // Finds every list of photos and videos, however deep it is.
  function collect(value) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value) && value[0]?.media_url_https) {
      // The link names the post the media belongs to, even inside reposts and quotes.
      const [, artist, id] = /([^/]+)\/status\/(\d+)/.exec(value[0].expanded_url) || [];
      if (id) keep(id, artist, value);
      return;
    }
    for (const key in value) collect(value[key]);
  }
  const collectSafely = (value) => {
    try {
      collect(typeof value === 'string' ? JSON.parse(value) : value);
    } catch { /* not post data */ }
  };

  const isPostData = (url) => /\/graphql\//.test(url);
  for (const method of ['json', 'text']) {
    const original = Response.prototype[method];
    Response.prototype[method] = function (...args) {
      const result = original.apply(this, args);
      if (isPostData(this.url)) result.then(collectSafely, () => {});
      return result;
    };
  }
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', () => {
      if (!isPostData(this.responseURL)) return;
      if (['', 'text', 'json'].includes(this.responseType)) collectSafely(this.response);
    });
    return send.apply(this, args);
  };

  // content.js asks "owner <picture name>" or "post <id>" and is answered right away.
  document.addEventListener('cawfeeBooru:ask', ({ detail }) => {
    const [kind, value] = String(detail).split(' ');
    const answer = kind === 'owner' ? owners.get(value) : posts.get(value);
    document.dispatchEvent(
      new CustomEvent('cawfeeBooru:answer', { detail: JSON.stringify(answer ?? null) })
    );
  });
})();
