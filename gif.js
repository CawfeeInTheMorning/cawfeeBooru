// turns the short mp4 videos that x uses for its gifs back into real gifs.
import { GIFEncoder, quantize, applyPalette } from './lib/gifenc.esm.js';

// ───────────── reading the mp4 ─────────────
// an mp4 is made of boxes inside boxes: a size, a four letter name, then the contents.
function* boxesIn(view, start, end) {
  for (let at = start; at + 8 <= end;) {
    let size = view.getUint32(at);
    let head = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8));
      head = 16;
    }
    if (size === 0) size = end - at; // reaches to the end
    if (size < head || at + size > end) throw new Error('The video file is damaged.');
    const name = String.fromCharCode(...new Uint8Array(view.buffer, at + 4, 4));
    yield { name, start: at + head, end: at + size };
    at += size;
  }
}
function find(view, box, ...names) {
  for (const name of names) {
    box = box && [...boxesIn(view, box.start, box.end)].find((inner) => inner.name === name);
  }
  return box;
}

// the video track as a list of frames in the order they have to be decoded.
function readVideo(buffer) {
  const view = new DataView(buffer);
  const moov = find(view, { start: 0, end: buffer.byteLength }, 'moov');
  const tracks = moov ? [...boxesIn(view, moov.start, moov.end)].filter(({ name }) => name === 'trak') : [];
  const track = tracks.find((trak) => {
    const handler = find(view, trak, 'mdia', 'hdlr');
    return handler && view.getUint32(handler.start + 8) === 0x76696465; // "vide"
  });
  const table = find(view, track, 'mdia', 'minf', 'stbl');
  const box = (name) => find(view, table, name);
  // most boxes hold a count at `skip` and then that many rows of numbers.
  const rows = (name, columns, skip = 4) => {
    const found = box(name);
    if (!found) return [];
    const count = view.getUint32(found.start + skip);
    return Array.from({ length: count }, (_, row) =>
      Array.from({ length: columns }, (_, column) =>
        view.getUint32(found.start + skip + 4 + (row * columns + column) * 4)));
  };

  const stsd = box('stsd');
  const entry = stsd && [...boxesIn(view, stsd.start + 8, stsd.end)].find(({ name }) => /^avc[13]$/.test(name));
  const avcC = entry && find(view, { start: entry.start + 78, end: entry.end }, 'avcC');
  if (!avcC) throw new Error('This kind of video cannot be converted.');
  const description = new Uint8Array(buffer, avcC.start, avcC.end - avcC.start);
  const codec = `avc1.${[...description.subarray(1, 4)].map((n) => n.toString(16).padStart(2, '0')).join('')}`;

  const mdhd = find(view, track, 'mdia', 'mdhd');
  const second = view.getUint32(mdhd.start + (view.getUint8(mdhd.start) ? 20 : 12)); // time units in one

  const stsz = box('stsz');
  const sameSize = view.getUint32(stsz.start + 4);
  const sizes = sameSize
    ? Array(view.getUint32(stsz.start + 8)).fill(sameSize)
    : rows('stsz', 1, 8).flat();
  const spread = (list) => list.flatMap(([count, value]) => Array(count).fill(value));
  const durations = spread(rows('stts', 2));
  const delays = spread(rows('ctts', 2)).map((value) => value | 0); // can be negative
  const keys = box('stss') && new Set(rows('stss', 1).flat());
  const wide = box('co64');
  const chunks = wide
    ? rows('co64', 2).map(([high, low]) => high * 2 ** 32 + low)
    : rows('stco', 1).flat();
  const layout = rows('stsc', 3); // from this chunk on: this many frames in each

  const frames = [];
  let time = 0;
  let step = 0;
  for (const [i, chunk] of chunks.entries()) {
    while (layout[step + 1]?.[0] <= i + 1) step++;
    let at = chunk;
    for (let n = 0; n < layout[step][1] && frames.length < sizes.length; n++) {
      const number = frames.length;
      frames.push({
        data: new Uint8Array(buffer, at, sizes[number]),
        key: !keys || keys.has(number + 1),
        time: ((time + (delays[number] || 0)) / second) * 1000,
        ms: (durations[number] / second) * 1000,
      });
      at += sizes[number];
      time += durations[number];
    }
  }
  if (!frames.length) throw new Error('The video has no frames.');
  return { codec, description, frames };
}

// ───────────── writing the gif ─────────────
const SAME = 4; // colors this close to the last frame are only noise from the video

// choosing the best 255 colors gets very slow for pictures with thousands of them, and
// those look just as good with a rougher choice.
function isBusy(data) {
  const colors = new Set();
  for (let at = 0; at < data.length; at += 4) {
    colors.add(((data[at] & 0xf8) << 8) | ((data[at + 1] & 0xfc) << 3) | (data[at + 2] >> 3));
    if (colors.size > 2500) return true;
  }
  return false;
}

function gifWriter() {
  const gif = GIFEncoder();
  let shown = null; // the picture so far
  return {
    add({ data, width, height }, delay) {
      // one color stays free for "same as before", which keeps the file small.
      const palette = quantize(data, 255, { format: isBusy(data) ? 'rgb444' : 'rgb565' });
      const index = applyPalette(data, palette);
      const first = !shown;
      const free = palette.length;
      if (first) shown = data;
      else {
        palette.push([0, 0, 0]);
        for (let i = 0, at = 0; i < index.length; i++, at += 4) {
          if (Math.abs(data[at] - shown[at]) <= SAME && Math.abs(data[at + 1] - shown[at + 1]) <= SAME &&
            Math.abs(data[at + 2] - shown[at + 2]) <= SAME) {
            index[i] = free;
          } else {
            shown[at] = data[at];
            shown[at + 1] = data[at + 1];
            shown[at + 2] = data[at + 2];
          }
        }
      }
      gif.writeFrame(index, width, height, {
        palette, delay, dispose: 1, repeat: 0, transparent: !first, transparentIndex: first ? 0 : free,
      });
    },
    finish() {
      gif.finish();
      return new Blob([gif.bytesView()], { type: 'image/gif' });
    },
  };
}

export async function videoToGif(blob) {
  const { codec, description, frames } = readVideo(await blob.arrayBuffer());
  const start = Math.min(...frames.map(({ time }) => time));
  const end = Math.max(...frames.map(({ time, ms }) => time + ms));
  // gifs count in hundredths of a second.
  const tick = (ms) => Math.round((ms - start) / 10);

  const writer = gifWriter();
  let ink = null;
  let waiting = null; // the newest frame, until it is known how long it stays
  const show = (frame) => {
    const at = tick(frame.timestamp / 1000);
    // browsers play frames shorter than 0.02 seconds far too slowly, so leave those out.
    if (waiting && at - waiting.at < 2) return;
    if (waiting) writer.add(waiting.picture, (at - waiting.at) * 10);
    const { displayWidth: width, displayHeight: height } = frame;
    ink ||= new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    ink.drawImage(frame, 0, 0, width, height);
    waiting = { at, picture: ink.getImageData(0, 0, ink.canvas.width, ink.canvas.height) };
  };

  let failure = null;
  const decoder = new VideoDecoder({
    output(frame) {
      try {
        if (!failure) show(frame);
      } catch (error) {
        failure = error;
      }
      frame.close();
    },
    error: (error) => { failure = error; },
  });
  decoder.configure({ codec, description });
  for (const { data, key, time, ms } of frames) {
    while (decoder.decodeQueueSize > 4 && !failure) await new Promise((r) => setTimeout(r, 5));
    if (failure) throw failure;
    decoder.decode(new EncodedVideoChunk({
      type: key ? 'key' : 'delta', timestamp: Math.round(time * 1000), duration: Math.round(ms * 1000), data,
    }));
  }
  await decoder.flush();
  decoder.close();
  if (failure) throw failure;
  writer.add(waiting.picture, Math.max(2, tick(end) - waiting.at) * 10);
  return writer.finish();
}
