// TinyASR's file API accepts mono float PCM at 16 kHz. One worker owns one
// recognition job, so cancellation also releases the WebAssembly heap.
const packs = {
  'zh-Hans': 'zh', 'zh-Hant': 'zh', yue: 'yue',
  en: 'en-ru-uk', ru: 'en-ru-uk', uk: 'en-ru-uk'
};

// The runtime is a local static asset. Model files only come from the
// user's browser cache or directly from the remote repository.
const revision = '0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239';
const sources = ['https://hf-mirror.com', 'https://huggingface.co'];
const models = {
  'silero_vad.onnx.gz': [1936861, '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13'],
  'zh.tzf.gz': [37248428, '533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59'],
  'yue.tzf.gz': [39728127, '8e7cce5aed5c546930259bb7f0eb5073b72194c2a403775b5b30e00c32fec29e'],
  'en-ru-uk.tzf.gz': [33400935, '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53']
};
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

async function recognize(pcm, lang) {
  if (!crypto.subtle) throw new DownloadError('请通过 HTTPS 或本机地址打开网站，以便校验模型。');
  const runtime = await fetch('./vendor/tinyasr.wasm');
  if (!runtime.ok) throw Error('Missing TinyASR runtime');
  const binary = await runtime.arrayBuffer();
  const vad = await unpack('silero_vad.onnx.gz');
  const weights = await unpack(packs[lang] + '.tzf.gz');
  postMessage({initializing: true});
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
  const error = api.tinyasr_alloc(512);
  const w = copy(weights), v = copy(vad);
  const model = api.tinyasr_load(w, weights.length, v, vad.length, error, 512);
  if (!model) throw Error(read(error));
  api.tinyasr_dealloc(w, weights.length);
  api.tinyasr_dealloc(v, vad.length);
  const code = copy(new TextEncoder().encode(lang + '\0'));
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
  postMessage({words});
}
self.onmessage = ({data}) => recognize(data.pcm, data.lang).catch(e => {
  console.error(e);
  if (e instanceof DownloadError) postMessage({downloadError: e.message});
  else postMessage({error: '无法运行 TinyASR，请刷新页面或使用新版 Chrome 或 Safari。'});
});
