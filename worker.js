// invisible page that fetches files, converts pixiv animations and x's gifs, and hands
// the result to background.js to be saved.

const EXT_BY_MIME = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'image/avif': 'avif', 'video/mp4': 'mp4', 'video/webm': 'webm',
  'application/zip': 'zip', 'application/x-shockwave-flash': 'swf',
};

// `open` files are public on servers that refuse requests with a login.
async function fetchFile({ url, open }, onProgress) {
  let res;
  try {
    res = await fetch(url, { credentials: open ? 'omit' : 'include' });
  } catch {
    throw new Error('Could not reach the file server.');
  }
  if (!res.ok) throw new Error(`The file server returned error ${res.status}.`);
  const type = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (type === 'text/html') {
    throw new Error('The file server sent a web page instead of the file.');
  }
  const total = Number(res.headers.get('content-length')) || 0;
  const parts = [];
  let loaded = 0;
  let shown = '';
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    // show megabytes instead if the server does not say how big the file is.
    const text = total
      ? `${Math.min(100, Math.floor((loaded / total) * 100))}%`
      : `${(loaded / 1e6).toFixed(1)} MB`;
    if (text !== shown) onProgress((shown = text));
  }
  if (!loaded) throw new Error('The file server sent an empty file.');
  return new Blob(parts, { type });
}

// pixiv animations arrive as a zip of still frames plus a delay for each one.
async function animationToWebm(zipBlob, { frames, mime_type: type }) {
  const zip = await JSZip.loadAsync(await zipBlob.arrayBuffer());
  const readFrame = async ({ file }) =>
    createImageBitmap(new Blob([await zip.file(file).async('arraybuffer')], { type }));

  const first = await readFrame(frames[0]);
  const width = first.width & ~1;
  const height = first.height & ~1;
  first.close();

  const muxer = new WebMMuxer.Muxer({
    target: new WebMMuxer.ArrayBufferTarget(),
    video: { codec: 'V_VP9', width, height },
  });
  let failure = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => { failure = error; },
  });
  const totalMs = frames.reduce((sum, frame) => sum + frame.delay, 0);
  const fps = (frames.length * 1000) / totalMs;
  encoder.configure({
    codec: 'vp09.00.51.08',
    width,
    height,
    bitrate: Math.round(Math.min(40e6, Math.max(4e6, width * height * fps * 0.3))),
  });

  let time = 0;
  const encode = (bitmap, ms, keyFrame) => {
    const frame = new VideoFrame(bitmap, {
      timestamp: time * 1000,
      duration: ms * 1000,
      visibleRect: { x: 0, y: 0, width, height },
    });
    encoder.encode(frame, { keyFrame });
    frame.close();
    time += ms;
  };
  for (let i = 0; i < frames.length; i++) {
    const bitmap = await readFrame(frames[i]);
    encode(bitmap, frames[i].delay, i % 60 === 0);
    if (i === frames.length - 1) {
      // repeat the last frame so players show it for its full delay.
      time -= 1;
      encode(bitmap, 1, false);
    }
    bitmap.close();
    while (encoder.encodeQueueSize > 8 && !failure) await new Promise((r) => setTimeout(r, 10));
    if (failure) throw failure;
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: 'video/webm' });
}

async function run(job, send) {
  let blob = await fetchFile(job, (progress) => send({ progress }));
  let ext = job.ext || EXT_BY_MIME[blob.type] || 'bin';
  if (job.animation) {
    send({ converting: true });
    try {
      blob = await animationToWebm(blob, job.animation);
      ext = 'webm';
    } catch (error) {
      console.error(error);
      send({ warning: 'Could not convert the animation, so the frames were saved as a zip.' });
    }
  }
  if (job.gif) {
    send({ converting: true });
    try {
      const { videoToGif } = await import('./gif.js');
      blob = await videoToGif(blob);
      ext = 'gif';
    } catch (error) {
      console.error(error);
      send({ warning: 'Could not convert this gif, so it was saved as a video.' });
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const result = await chrome.runtime.sendMessage({
      type: 'save',
      url,
      filename: `${job.path}.${ext}`,
    });
    if (result?.error) throw new Error(result.error);
  } finally {
    URL.revokeObjectURL(url);
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'file') return;
  let open = true;
  port.onDisconnect.addListener(() => { open = false; });
  const send = (message) => { if (open) port.postMessage(message); };
  port.onMessage.addListener((job) => {
    run(job, send).then(() => send({ done: true }), (error) => send({ error: error.message }));
  });
});
