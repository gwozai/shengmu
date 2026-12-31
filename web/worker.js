// TinyASR's file API accepts mono float PCM at 16 kHz. One worker owns one
// recognition job, so cancellation also releases the WebAssembly heap.
import {createEngine, DownloadError} from './engine.mjs';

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
  const engine = await createEngine();
  if (lang === 'auto') {
    lang = await engine.detect(pcm);
    if (!lang) return postMessage({uncertain:true});
    postMessage({detected:lang});
  }
  const {api, model, code, read, error} = await engine.load(lang);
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
