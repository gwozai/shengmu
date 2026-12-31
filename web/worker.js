// TinyASR accepts mono float PCM at 16 kHz. One worker owns one recognition
// job, so cancellation also releases the WebAssembly heap. File mode uses the
// full-context file API; live recording uses the streaming session API.
import { languages, detectedOption } from './languages.mjs';
import { models, revision } from './models.mjs';

// The runtime is a local static asset. Model files only come from the
// user's browser cache or directly from the remote repository.
const sources = ['https://hf-mirror.com', 'https://huggingface.co'];
class DownloadError extends Error {}

async function validBytes(data, name) {
  const [size, expected] = models[name];
  if (data.byteLength !== size) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('') === expected;
}

async function download(url, name) {
  const total = models[name][0];
  const controller = new AbortController();
  const host = new URL(url).hostname;
  let timer, loaded = 0, last = 0;
  function progress() {
    postMessage({download: {name, host, loaded, total}});
    last = performance.now();
  }
  function timeout(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), ms);
  }
  progress();
  timeout(15000);
  try {
    const response = await fetch(url, {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'
    });
    if (!response.ok) throw Error('HTTP ' + response.status);
    const reader = response.body.getReader();
    const data = new Uint8Array(total);
    for (;;) {
      timeout(30000);
      const {done, value} = await reader.read();
      if (done) break;
      if (loaded + value.length > total) throw Error('Unexpected model size');
      data.set(value, loaded);
      loaded += value.length;
      if (performance.now() - last > 120) progress();
    }
    if (!await validBytes(data, name)) throw Error('Invalid model checksum');
    progress();
    return data;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function compressedModel(name) {
  const path = '/TelegramMessenger/TinyASR/resolve/' + revision + '/models/' + name;
  const key = sources[0] + path;
  let cache;
  try {
    cache = await caches.open('shengmu-tinyasr-v1');
    const hit = await cache.match(key);
    if (hit) {
      const bytes = new Uint8Array(await hit.arrayBuffer());
      if (await validBytes(bytes, name)) return bytes;
      await cache.delete(key);
    }
  } catch { /* Private browsing may disable Cache Storage. */ }

  for (const origin of sources) {
    let bytes;
    try {
      bytes = await download(origin + path, name);
    } catch (error) {
      console.warn('TinyASR download failed', origin, name, error.message);
      continue;
    }
    // Store only verified bytes. A quota error must not block recognition.
    try { await cache?.put(key, new Response(bytes)); } catch { /* Cache is optional. */ }
    return bytes;
  }
  throw new DownloadError('无法从 HF 镜像或 Hugging Face 下载模型，请检查网络后重试。');
}

async function unpack(name) {
  const data = await compressedModel(name);
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Prefer a quiet pause before the recognizer would split a long utterance.
// Leave uninterrupted speech to the library's own sliding window.
function* regions(pcm) {
  const rate = 16000, frame = 320;
  let start = 0;
  while (pcm.length - start > 20 * rate) {
    let best = 0, score = 0, quiet = 0;
    for (let i = start + 9 * rate; i < start + 18 * rate; i += frame) {
      let energy = 0;
      for (let j = i; j < i + frame; j++) energy += pcm[j] ** 2;
      quiet = energy < .004 ** 2 * frame ? quiet + 1 : 0;
      if (quiet >= 24 && quiet >= score) {
        score = quiet;
        best = i + frame - quiet * frame / 2;
      }
    }
    if (!best) break;
    yield [start, best];
    start = best;
  }
  yield [start, pcm.length];
}

// TinyLID analyzes up to 30 seconds of speech, ignoring silence via Silero.
// Scan successive windows so an extended silent intro does not hide speech.
async function detectLanguage(api, vadPtr, vadSize, pcm) {
  const data = await unpack('tinylid.bin.gz');
  postMessage({detecting:true});
  const bytes = api.tinylid_alloc(data.length);
  new Uint8Array(api.memory.buffer, bytes, data.length).set(data);
  const lid = api.tinylid_load(bytes, data.length);
  api.tinylid_dealloc(bytes, data.length);
  if (!lid) throw Error('Cannot load TinyLID');
  const windowSize = Math.min(pcm.length, 60 * 16000);
  const input = api.tinylid_alloc(windowSize * 4);
  const output = api.tinylid_alloc(32);
  const probability = api.tinylid_alloc(4);
  try {
    if (api.tinylid_set_vad(lid, vadPtr, vadSize)) throw Error('Cannot initialize VAD');
    for (let i = 0; i < pcm.length; i += windowSize) {
      const sample = pcm.subarray(i, i + windowSize);
      new Float32Array(api.memory.buffer, input, sample.length).set(sample);
      const rc = api.tinylid_detect(lid, input, sample.length, 0, output, 32, probability);
      if (rc < 0) throw Error('TinyLID failed');
      if (!rc) continue;
      const result = new Uint8Array(api.memory.buffer, output, 32);
      const id = detectedOption(new TextDecoder().decode(result.subarray(0, result.indexOf(0))));
      if (id && new Float32Array(api.memory.buffer, probability, 1)[0] >= 0.4) return id;
    }
    return null;
  } finally {
    api.tinylid_dealloc(input, windowSize * 4);
    api.tinylid_dealloc(output, 32);
    api.tinylid_dealloc(probability, 4);
    api.tinylid_free(lid);
  }
}

async function loadRuntime() {
  if (!crypto.subtle) throw new DownloadError('请通过 HTTPS 或本机地址打开网站，以便校验模型。');
  const runtime = await fetch('./vendor/tinyasr.wasm');
  if (!runtime.ok) throw Error('Missing TinyASR runtime');
  const binary = await runtime.arrayBuffer();
  const {instance} = await WebAssembly.instantiate(binary, {env: {now: () => performance.now() / 1000}});
  const api = instance.exports;
  const bytes = () => new Uint8Array(api.memory.buffer);
  const decoder = new TextDecoder();
  function read(ptr) {
    if (!ptr) return '';
    const data = bytes();
    const end = data.indexOf(0, ptr);
    return decoder.decode(data.subarray(ptr, end < 0 ? data.length : end));
  }
  function copy(data) {
    const ptr = api.tinyasr_alloc(data.length);
    bytes().set(data, ptr);
    return ptr;
  }
  return {api, read, copy};
}

async function recognize(pcm, lang) {
  const {api, read, copy} = await loadRuntime();
  const vad = await unpack('silero_vad.onnx.gz');
  const v = copy(vad);
  if (lang === 'auto') {
    lang = await detectLanguage(api, v, vad.length, pcm);
    if (!lang) return postMessage({uncertain:true});
    postMessage({detected:lang});
  }
  const option = languages.get(lang);
  const weights = await unpack(option.file);
  postMessage({initializing: true});
  const error = api.tinyasr_alloc(512);
  const w = copy(weights);
  const model = api.tinyasr_load(w, weights.length, v, vad.length, error, 512);
  if (!model) throw Error(read(error));
  api.tinyasr_dealloc(w, weights.length);
  api.tinyasr_dealloc(v, vad.length);
  const code = copy(new TextEncoder().encode(option.code + '\0'));
  const words = [];
  postMessage({fraction: 0});
  const stride = 80000;
  const buffer = api.tinyasr_alloc(stride * 4);
  for (const [start,end] of regions(pcm)) {
    const file = api.tinyasr_file_new(model, code, 4, error, 512);
    if (!file) throw Error(read(error));
    function drain() {
      let ptr;
      while ((ptr = api.tinyasr_file_next(file))) {
        for (const word of JSON.parse(read(ptr))) {
          word.start += start / 16000;
          word.end += start / 16000;
          words.push(word);
        }
        const fraction = (start + api.tinyasr_file_position(file) * 16000) / pcm.length;
        postMessage({fraction: Math.min(0.99, fraction)});
      }
    }
    for (let i = start; i < end; i += stride) {
      const chunk = pcm.subarray(i, Math.min(i + stride, end));
      new Float32Array(api.memory.buffer, buffer, chunk.length).set(chunk);
      api.tinyasr_file_push(file, buffer, chunk.length);
      drain();
    }
    api.tinyasr_file_finish(file);
    drain();
    api.tinyasr_file_free(file);
  }
  postMessage({words, lang});
}

// ---- Live streaming session mode (mirrors dkaraush/tinyasr web demo) ----
const STREAM_BEAM = 1; // Greedy full-context pass keeps live wasm responsive.
const live = {
  api: null, read: null, copy: null, vad: null,
  models: new Map(), // pack filename -> tinyasr_models pointer
  session: 0, model: 0, lang: null,
  initPromise: null,
  queue: Promise.resolve(),
};
const encoder = new TextEncoder();

function withPcm(api, pcm, fn) {
  const ptr = api.tinyasr_alloc(pcm.length * 4);
  new Float32Array(api.memory.buffer, ptr, pcm.length).set(pcm);
  try { return fn(ptr); }
  finally { api.tinyasr_dealloc(ptr, pcm.length * 4); }
}

function parseEvents(ptr) {
  if (!ptr) return [];
  const raw = live.read(ptr);
  return raw ? JSON.parse(raw) : [];
}

async function ensureLiveModel(lang) {
  const option = languages.get(lang);
  if (!option) throw Error('Unknown language: ' + lang);
  if (!live.initPromise) {
    live.initPromise = (async () => {
      const {api, read, copy} = await loadRuntime();
      live.api = api; live.read = read; live.copy = copy;
      live.vad = await unpack('silero_vad.onnx.gz');
    })();
  }
  await live.initPromise;
  if (live.models.has(option.file)) return option;
  const weights = await unpack(option.file);
  postMessage({type: 'initializing', lang});
  const {api, read, copy, vad} = live;
  const w = copy(weights);
  const v = copy(vad);
  const err = api.tinyasr_alloc(512);
  new Uint8Array(api.memory.buffer)[err] = 0;
  const ptr = api.tinyasr_load(w, weights.length, v, vad.length, err, 512);
  const msg = read(err);
  api.tinyasr_dealloc(w, weights.length);
  api.tinyasr_dealloc(v, vad.length);
  api.tinyasr_dealloc(err, 512);
  if (!ptr) throw Error(msg || 'Cannot load ' + option.file);
  live.models.set(option.file, ptr);
  return option;
}

function createSession(modelPtr, code) {
  const {api, read, copy} = live;
  const codeBytes = encoder.encode(code + '\0');
  const l = copy(codeBytes);
  const err = api.tinyasr_alloc(512);
  new Uint8Array(api.memory.buffer)[err] = 0;
  const s = api.tinyasr_session_new(modelPtr, l, api.tinyasr_clock(), STREAM_BEAM, 0, err, 512);
  const msg = read(err);
  api.tinyasr_dealloc(l, codeBytes.length);
  api.tinyasr_dealloc(err, 512);
  if (!s) throw Error(msg || 'Cannot start streaming session');
  return s;
}

function finishSession() {
  if (!live.session) return;
  const events = parseEvents(live.api.tinyasr_session_finish(live.session));
  if (events.length) postMessage({type: 'events', ev: events});
  live.api.tinyasr_session_free(live.session);
  live.session = 0;
}

function handleLiveMessage(data) {
  live.queue = live.queue.then(async () => {
    if (data.type === 'start') {
      finishSession();
      const option = await ensureLiveModel(data.lang);
      live.model = live.models.get(option.file);
      live.lang = data.lang;
      live.session = createSession(live.model, option.code);
      postMessage({type: 'started', lang: data.lang});
    } else if (data.type === 'audio') {
      if (!live.session || !data.x?.length) return;
      const events = parseEvents(withPcm(live.api, data.x, ptr => live.api.tinyasr_session_push(live.session, ptr, data.x.length)));
      if (events.length) postMessage({type: 'events', ev: events});
    } else if (data.type === 'replay') {
      const option = await ensureLiveModel(data.lang);
      if (live.session) {
        live.api.tinyasr_session_free(live.session);
        live.session = 0;
      }
      live.model = live.models.get(option.file);
      live.lang = data.lang;
      live.session = createSession(live.model, option.code);
      const ev = [];
      for (const chunk of data.chunks) {
        if (!chunk?.length) continue;
        ev.push(...parseEvents(withPcm(live.api, chunk, ptr => live.api.tinyasr_session_push(live.session, ptr, chunk.length))));
      }
      postMessage({type: 'events', reset: true, lang: data.lang, ev});
      if (data.finish) {
        finishSession();
        postMessage({type: 'stopped', lang: data.lang});
      }
    } else if (data.type === 'stop') {
      finishSession();
      postMessage({type: 'stopped', lang: live.lang});
    }
  }).catch(reportError);
}

// ---- Optional dedicated TinyLID mode for live auto-detection ----
const lidState = {api: null, handle: 0, langs: [], count: 0, queue: Promise.resolve()};
const lidAliases = {nn: 'no-Nynorsk', kmr: 'ku-Kurmanji', ckb: 'ku-Sorani'};

function handleLidMessage(data) {
  lidState.queue = lidState.queue.then(async () => {
    if (data.type === 'lid-init') {
      const {api, read} = await loadRuntime();
      const modelBytes = await unpack('tinylid.bin.gz');
      const ptr = api.tinylid_alloc(modelBytes.length);
      new Uint8Array(api.memory.buffer, ptr, modelBytes.length).set(modelBytes);
      const handle = api.tinylid_load(ptr, modelBytes.length);
      api.tinylid_dealloc(ptr, modelBytes.length);
      if (!handle) throw Error('Cannot load TinyLID');
      const count = api.tinylid_num_languages(handle);
      const langs = [];
      for (let i = 0; i < count; i++) {
        const raw = read(api.tinylid_language(handle, i));
        langs.push(lidAliases[raw] || raw);
      }
      Object.assign(lidState, {api, handle, langs, count});
      postMessage({type: 'lid-ready', langs});
    } else if (data.type === 'lid-predict') {
      if (!lidState.handle || !data.x?.length) {
        return postMessage({type: 'lid-probs', id: data.id, probs: null});
      }
      const {api, handle, count} = lidState;
      const inPtr = api.tinylid_alloc(data.x.length * 4);
      const outPtr = api.tinylid_alloc(count * 4);
      new Float32Array(api.memory.buffer, inPtr, data.x.length).set(data.x);
      const rc = api.tinylid_predict(handle, inPtr, data.x.length, 16000, 0, outPtr);
      const probs = rc === 0 ? new Float32Array(api.memory.buffer, outPtr, count).slice() : null;
      api.tinylid_dealloc(inPtr, data.x.length * 4);
      api.tinylid_dealloc(outPtr, count * 4);
      postMessage({type: 'lid-probs', id: data.id, probs});
    }
  }).catch(e => {
    console.warn('TinyLID worker error', e);
    if (data.type === 'lid-predict') postMessage({type: 'lid-probs', id: data.id, probs: null});
    else postMessage({type: 'lid-error', error: e instanceof DownloadError ? e.message : '语言检测不可用'});
  });
}

function reportError(e) {
  console.error(e);
  if (e instanceof DownloadError) postMessage({downloadError: e.message});
  else postMessage({error: '无法运行 TinyASR，请刷新页面或使用新版 Chrome 或 Safari。'});
}

self.onmessage = ({data}) => {
  if (data.type === 'lid-init' || data.type === 'lid-predict') return handleLidMessage(data);
  if (data.type === 'start' || data.type === 'audio' || data.type === 'replay' || data.type === 'stop') {
    return handleLiveMessage(data);
  }
  recognize(data.pcm, data.lang).catch(reportError);
};
