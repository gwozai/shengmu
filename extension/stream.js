import {createEngine} from './engine.mjs';
import {languages} from './languages.mjs';

let engine, lang, session, runtime, buffer, busy = false, stopped = false;
let pending = [], speech = 0, nextCheck = 2, partial = '';
let discardedSeconds = 0;
const phrase = words => words.map((word,i) => (i && !word.join ? ' ' : '') + word.text).join('').trim();

function events(ptr) {
  for (const e of JSON.parse(runtime.read(ptr))) {
    if (e.type === 'partial') {
      const text = phrase([...e.open,...e.tail]);
      if (text && text !== partial) postMessage({type:'partial',text});
      partial = text;
    } else if (e.type === 'commit' || e.type === 'replace') {
      const text = phrase(e.words);
      for (const word of e.words) {
        word.start += discardedSeconds;
        word.end += discardedSeconds;
      }
      if (text) postMessage({type:'final',text,words:e.words,replace:e.type === 'replace'});
      partial = '';
    }
  }
}

function push(pcm) {
  const {api} = runtime;
  new Float32Array(api.memory.buffer,buffer,pcm.length).set(pcm);
  events(api.tinyasr_session_push(session,buffer,pcm.length));
}

function finish() {
  if (session) {
    events(runtime.api.tinyasr_session_finish(session));
    runtime.api.tinyasr_session_free(session);
    session = 0;
  }
  postMessage({type:'finished'});
}

async function start() {
  busy = true;
  runtime = await engine.load(lang);
  const {api,model,code,error,read} = runtime;
  session = api.tinyasr_session_new(model,code,api.tinyasr_clock(),1,0,error,512);
  if (!session) throw Error(read(error) || '无法启动实时识别');
  buffer = api.tinyasr_alloc(1280*4);
  postMessage({type:'ready', lang});
  for (const frame of pending) push(frame);
  pending = [];
  busy = false;
  if (stopped) finish();
}

async function audio(pcm) {
  if (session) return push(pcm);
  // Only buffer during automatic detection and the first model download.
  if (pending.length >= 1500) throw Error('准备模型超过两分钟，请手动选择语言后重试。');
  pending.push(pcm);
  if (busy || lang !== 'auto') return;
  if (pcm.some(v => Math.abs(v) > .012)) speech += pcm.length / 16000;
  if (speech < nextCheck) {
    if (pending.length > 750) discardedSeconds += pending.shift().length / 16000;
    return;
  }
  busy = true;
  const sample = new Float32Array(pending.length * 1280);
  pending.forEach((frame, i) => sample.set(frame, i * 1280));
  const result = await engine.detect(sample);
  if (!result) {
    if (nextCheck >= 10) throw Error('未能确定语言，请手动选择视频原声。');
    nextCheck += 4;
    busy = false;
    return;
  }
  lang = result;
  postMessage({type:'detected',lang});
  await start();
}

self.onmessage = async ({data}) => {
  try {
    if (data.type === 'init') {
      lang = data.lang;
      engine = await createEngine();
      if (lang === 'auto') postMessage({type:'listen'});
      else if (languages.has(lang)) await start();
      else throw Error('请重新选择原声语言');
    } else if (data.type === 'stop') {
      stopped = true;
      finish();
    } else if (data.type === 'frame' && !stopped) await audio(data.pcm);
  } catch (e) {
    stopped = true;
    postMessage({type:'error',message:e.message});
  }
};
