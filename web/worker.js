// TinyASR's file API accepts mono float PCM at 16 kHz. One worker owns one
// recognition job, so cancellation also releases the WebAssembly heap.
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

async function recognize(pcm, lang) {
  if (!crypto.subtle) throw new DownloadError('请通过 HTTPS 或本机地址打开网站，以便校验模型。');
  const runtime = await fetch('./vendor/tinyasr.wasm');
  if (!runtime.ok) throw Error('Missing TinyASR runtime');
  const binary = await runtime.arrayBuffer();
  const vad = await unpack('silero_vad.onnx.gz');
  const {instance} = await WebAssembly.instantiate(binary, {env: {now: () => performance.now() / 1000}});
  const api = instance.exports;
  const bytes = () => new Uint8Array(api.memory.buffer);
  const decoder = new TextDecoder();
  function read(ptr) {
    const data = bytes();
    return decoder.decode(data.subarray(ptr, data.indexOf(0, ptr)));
  }
  function copy(data) {
    const ptr = api.tinyasr_alloc(data.length);
    bytes().set(data, ptr);
    return ptr;
  }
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
self.onmessage = ({data}) => recognize(data.pcm, data.lang).catch(e => {
  console.error(e);
  if (e instanceof DownloadError) postMessage({downloadError: e.message});
  else postMessage({error: '无法运行 TinyASR，请刷新页面或使用新版 Chrome 或 Safari。'});
});
