import { icon } from './icons.js';
import { languages, detectedOption } from './languages.mjs';
import { stamp, parseStamp, segment, serialize } from './subtitles.mjs';

const $ = id => document.getElementById(id);
const player = $('player');
let current, sourceURL, job, toastTimer;
const heights = [7,14,9,22,14,29,50,31,13,22,36,19,11,25,53,76,46,22,38,17,9,25,51,35,23,39,67,96,63,30,47,24,13,28,16];
document.querySelectorAll('.wave').forEach((wave, i) => {
  heights.forEach((h, n) => {
    const bar = document.createElement('span');
    bar.style.setProperty('--h', (i && n % 4 === 1 ? h * .72 : h) + 'px');
    wave.append(bar);
  });
});
function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function button(label, image, action, cls) {
  const el = node('button', '', cls);
  if (image) {
    el.append(icon(image));
    el.title = label;
    el.setAttribute('aria-label', label);
  } else el.textContent = label;
  el.onclick = action;
  return el;
}
function notify(msg) {
  $('toast').textContent = msg;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').hidden = true, 4500);
}
function modal(title, ...contents) {
  $('modalTitle').textContent = title;
  $('body').replaceChildren(...contents);
  $('modal').showModal();
}
const closeModal = () => $('modal').close();
$('close').onclick = closeModal;
$('modal').onclick = e => {
  if (e.target === $('modal') && !e.target.matches(':hover')) closeModal();
};
$('help').onclick = () => modal('使用帮助', $('guide').content.cloneNode(true));
function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem('sm.' + key)) ?? fallback; }
  catch { return fallback; }
}
function store(key, value) {
  try { localStorage.setItem('sm.' + key, JSON.stringify(value)); return true; }
  catch { return false; }
}
function theme(dark) {
  document.documentElement.classList.toggle('dark',dark);
  $('theme').replaceChildren(icon(dark ? 'sun' : 'moon'));
  $('theme').title = dark ? '切换浅色模式' : '切换深色模式';
  $('theme').setAttribute('aria-label', $('theme').title);
}
theme(load('dark',false));
$('theme').onclick = () => {
  const dark = !document.documentElement.classList.contains('dark');
  theme(dark);
  store('dark',dark);
};
let section;
for (const [id, {group,label}] of languages) {
  if (section?.label !== group) {
    section = node('optgroup');
    section.label = group;
    $('lang').append(section);
  }
  section.append(new Option(label, id));
}
const savedLang = load('lang','zh-Hans');
$('lang').value = savedLang === 'auto' || languages.has(savedLang) ? savedLang : 'zh-Hans';
$('lang').onchange = () => store('lang',$('lang').value);

function activity(title, detail = '', recording = false) {
  $('choose').hidden = true;
  $('drop').classList.add('busy');
  $('activity').hidden = false;
  $('activity').classList.toggle('recording',recording);
  $('stop').hidden = !recording;
  $('stop').disabled = false;
  $('progress').hidden = recording;
  $('progress').removeAttribute('value');
  $('live').hidden = !recording;
  if (!recording) {
    $('live').replaceChildren();
    $('liveLid').hidden = true;
    $('liveLid').textContent = '';
  }
  $('detail').textContent = detail;
  $('status').textContent = title;
  for (const id of ['example','lang','history','home']) $(id).disabled = true;
}
function closeMic(mic) {
  if (!mic) return;
  mic.node?.disconnect();
  mic.stream?.getTracks().forEach(t => t.stop());
  mic.ctx?.close().catch(() => {});
}
function finish() {
  const task = job;
  job = null;
  task?.worker?.terminate();
  task?.lid?.terminate();
  closeMic(task?.mic);
  clearInterval(task?.timer);
  $('retry').hidden = true;
  $('retry').onclick = null;
  $('retry').textContent = '重新下载';
  $('stop').disabled = false;
  $('live').hidden = true;
  $('live').replaceChildren();
  $('liveLid').hidden = true;
  $('liveLid').textContent = '';
  $('choose').hidden = false;
  $('activity').hidden = true;
  $('activity').classList.remove('recording');
  $('drop').classList.remove('busy');
  for (const id of ['example','lang','history','home']) $(id).disabled = false;
}
function showDownload(info, detected = '') {
  const {name, host, loaded, total} = info;
  const mb = bytes => (bytes / 1000000).toFixed(1);
  const label = name === 'tinylid.bin.gz' ? '语言检测模型' :
    name.endsWith('.onnx.gz') ? '语音检测模型' : 'TinyASR 语言包';
  const percent = Math.floor(loaded * 100 / total);
  $('status').textContent = '正在下载' + label + ' ' + percent + '%';
  $('detail').textContent = (detected ? detected + ' · ' : '') + host + ' · ' + mb(loaded) + ' / ' + mb(total) + ' MB';
  $('progress').value = percent;
}
$('cancel').onclick = finish;
function fail(task, msg) {
  if (job !== task) return;
  finish();
  notify(msg);
}
async function transcribe(file, lang = $('lang').value, recording = false) {
  if (job || !file || current) return;
  const task = job = {};
  activity('正在读取音轨…',file.name);
  let pcm;
  try {
    const context = new OfflineAudioContext(1, 1, 16000);
    const audio = await context.decodeAudioData(await file.arrayBuffer());
    if (job !== task) return;
    pcm = new Float32Array(audio.length);
    for (let i = 0; i < audio.numberOfChannels; ++i) {
      const ch = audio.getChannelData(i);
      for (let n = 0; n < pcm.length; n++) pcm[n] += ch[n] / audio.numberOfChannels;
    }
  } catch {
    return fail(task, '无法读取音轨。请确认文件有声音，或换用 WAV、MP3 等格式。');
  }
  const duration = Math.round(pcm.length / 16);
  activity('正在加载 TinyASR…',file.name);
  try {
    const worker = task.worker = new Worker('./worker.js', {type:'module'});
    let detected = '';
    worker.onerror = () => fail(task,'无法启动识别引擎，请使用本地网址打开并刷新重试。');
    worker.onmessage = ({data}) => {
      if (job !== task) return;
      if (data.error) return fail(task,data.error);
      if (data.detecting) return activity('正在检测语言…',file.name);
      if (data.detected) {
        detected = languages.get(data.detected).label;
        return activity('检测到' + detected, file.name);
      }
      if (data.uncertain) {
        worker.terminate();
        $('status').textContent = '未能确定录音语言';
        $('detail').textContent = '请在下方选择语言，再用原文件转写。';
        $('progress').hidden = true;
        $('lang').disabled = false;
        $('retry').hidden = false;
        $('retry').textContent = '开始转写';
        $('retry').onclick = () => {
          if ($('lang').value === 'auto') return notify('请先手动选择一种语言。');
          finish();
          transcribe(file, $('lang').value, recording);
        };
        return;
      }
      if (data.downloadError) {
        worker.terminate();
        $('status').textContent = '模型加载失败';
        $('detail').textContent = data.downloadError;
        $('progress').hidden = true;
        $('retry').hidden = false;
        $('retry').onclick = () => {
          finish();
          transcribe(file,lang,recording);
        };
        return;
      }
      if (data.download) return showDownload(data.download, detected);
      if (data.initializing) return activity('正在加载 TinyASR…',file.name);
      if (data.words) {
        const cues = segment(data.words, duration);
        if (!cues.length) return fail(task,'没有识别到语音。请检查识别语言，或尝试人声更清晰的文件。');
        finish();
        openEditor({id:Date.now(),name:file.name,lang:data.lang,duration,cues},file,recording);
        save();
        return;
      }
      $('status').textContent = '正在生成字幕…';
      $('progress').value = data.fraction * 100;
    };
    worker.postMessage({pcm,lang},[pcm.buffer]);
  } catch { fail(task,'无法启动识别引擎，请使用本地网址打开网站。'); }
}
$('pick').onclick = () => $('file').click();
$('file').onchange = e => {
  transcribe(e.target.files[0]);
  e.target.value = '';
};
$('drop').onclick = e => {
  if (!job && !e.target.closest('button,input')) $('file').click();
};
document.ondragover = e => {
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  if (!job && !current) $('drop').classList.add('over');
};
document.ondragleave = e => { if (!e.relatedTarget) $('drop').classList.remove('over'); };
document.ondrop = e => {
  e.preventDefault();
  $('drop').classList.remove('over');
  if (!job && !current) transcribe(e.dataTransfer.files[0]);
};
$('example').onclick = async () => {
  try {
    const res = await fetch('example.wav');
    if (!res.ok) throw Error();
    transcribe(new File([await res.blob()],'中文示例.wav',{type:'audio/wav'}),'zh-Hans');
  } catch { notify('示例音频读取失败，请检查本地文件。'); }
};

// ---- Real-time recording via AudioWorklet + TinyASR streaming session ----
// Language checks run once enough speech (pauses excluded) has been captured.
const LID_AT = [[1, 0.85], [2, 0.75], [5, 0.6], [10, 0.6], [20, 0.6]];
const LID_MOVE = 0.4;
const workletSource = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("tinyasr-mic",P)`;

function lastRecLang() {
  const saved = load('lastLang', null);
  if (saved && languages.has(saved)) return saved;
  const ui = (navigator.language || 'zh').split('-')[0].toLowerCase();
  return detectedOption(ui) || 'zh-Hans';
}
function speechOnly(audio) {
  const hop = 480, nf = Math.floor(audio.length / hop);
  if (!nf) return audio.subarray(0, 0);
  const db = new Float32Array(nf);
  for (let f = 0; f < nf; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += audio[i] * audio[i];
    db[f] = 10 * Math.log10(e / hop + 1e-12);
  }
  const floor = [...db].sort((x, y) => x - y)[Math.floor(nf * 0.1)];
  const thr = Math.max(floor + 12, -55), pad = Math.round(0.2 / 0.03);
  const keep = new Uint8Array(nf);
  for (let f = 0; f < nf; f++) {
    if (db[f] > thr) {
      for (let g = Math.max(0, f - pad); g <= Math.min(nf - 1, f + pad); g++) keep[g] = 1;
    }
  }
  let count = 0;
  for (let f = 0; f < nf; f++) count += keep[f];
  const out = new Float32Array(count * hop);
  let offset = 0;
  for (let f = 0; f < nf; f++) {
    if (keep[f]) {
      out.set(audio.subarray(f * hop, (f + 1) * hop), offset);
      offset += hop;
    }
  }
  return out;
}
function concatChunks(chunks, total) {
  const out = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
function wavFile(chunks, total, name) {
  const buf = new ArrayBuffer(44 + 2 * total);
  const view = new DataView(buf);
  const write = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  write(0, 'RIFF');
  view.setUint32(4, 36 + 2 * total, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, 2 * total, true);
  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      view.setInt16(offset, Math.max(-1, Math.min(1, chunk[i])) * 32767, true);
      offset += 2;
    }
  }
  return new File([buf], name, {type: 'audio/wav'});
}
function joinWords(list, hasPrev = false) {
  let out = '';
  for (let i = 0; i < list.length; i++) {
    const w = list[i];
    if (w.text === '\n' || w.text === '\n\n') { out += w.text; continue; }
    if ((i || hasPrev) && !w.join && out !== '\n' && !out.endsWith('\n')) out += ' ';
    out += w.text;
  }
  return out;
}
async function openMic(raw, onChunk) {
  const constraints = raw
    ? {audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}}
    : {audio: true};
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  let ctx, url;
  try {
    ctx = new AudioContext();
    url = URL.createObjectURL(new Blob([workletSource], {type: 'text/javascript'}));
    await ctx.audioWorklet.addModule(url);
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'tinyasr-mic');
    node.port.onmessage = e => onChunk(e.data);
    src.connect(node);
    if (ctx.state === 'suspended') await ctx.resume();
    return {stream, ctx, node};
  } catch (err) {
    stream.getTracks().forEach(t => t.stop());
    ctx?.close().catch(() => {});
    throw err;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

function startRecording(selectedLang = $('lang').value) {
  if (job || current) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
    return notify('当前浏览器不支持实时录音识别，请用最新版 Chrome、Edge 或 Safari，并通过 localhost 或 HTTPS 打开。');
  }
  const isAuto = selectedLang === 'auto';
  const task = job = {mode: 'record', stopping: false, confirmed: false, step: 0, lidBusy: false};
  const chunks = [];
  let totalSamples = 0, currentLang = isAuto ? lastRecLang() : selectedLang;
  let words = [], openW = [], tail = [];
  let follow = true, lidLangs = null, lidSeq = 0;
  const lidWait = new Map();
  let peak = 0, heard = 0, rawMic = true;

  const liveEl = $('live');
  const frozenEl = node('span');
  const openEl = node('span', '', 'live-open');
  const tailEl = node('span', '', 'live-tail');
  liveEl.onscroll = () => {
    follow = liveEl.scrollTop + liveEl.clientHeight >= liveEl.scrollHeight - 40;
  };
  function renderLive() {
    if (!words.length && !openW.length && !tail.length) {
      liveEl.replaceChildren(node('span', '请开始说话，识别结果将实时显示在这里…', 'live-empty'));
      return;
    }
    if (!liveEl.contains(frozenEl)) liveEl.replaceChildren(frozenEl, openEl, tailEl);
    frozenEl.textContent = joinWords(words, false);
    const hasFrozen = frozenEl.textContent.length > 0 && !frozenEl.textContent.endsWith('\n');
    openEl.textContent = joinWords(openW, hasFrozen);
    const prevText = openEl.textContent || frozenEl.textContent;
    tailEl.textContent = joinWords(tail, prevText.length > 0 && !prevText.endsWith('\n'));
    if (follow) liveEl.scrollTop = liveEl.scrollHeight;
  }
  const langLabel = id => languages.get(id)?.label || id;
  function setDetail(text) {
    if (job === task) $('detail').textContent = text;
  }
  function showLid(r, sec, minP) {
    const el = $('liveLid');
    el.hidden = false;
    const summary = r.top.map(t => t.lang + ' ' + Math.round(t.p * 100) + '%').join(' · ');
    const hint = r.sure ? '' : '（置信度不足，需 ' + Math.round(minP * 100) + '%）';
    el.textContent = '语言检测 (' + sec.toFixed(1) + 's)：' + summary + hint;
  }
  function predictLid(audio) {
    if (!task.lid || !lidLangs) return Promise.resolve(null);
    const id = ++lidSeq;
    return new Promise(resolve => {
      lidWait.set(id, probs => {
        if (!probs) return resolve(null);
        const top = [...probs].map((p, i) => ({lang: lidLangs[i], p}))
          .sort((a, b) => b.p - a.p).slice(0, 5);
        resolve({lang: top[0].lang, p: top[0].p, top});
      });
      task.lid.postMessage({type: 'lid-predict', id, x: audio}, [audio.buffer]);
    });
  }
  async function verdict(audio, sec, minP) {
    const sp = speechOnly(audio);
    if (sp.length < sec * 16000) return undefined;
    const clip = sp.slice(0, Math.round(sec * 16000));
    const r = await predictLid(clip);
    if (r) {
      r.sure = r.p >= minP && r.lang !== 'other' && r.lang !== 'nospeech';
      if (job === task) showLid(r, sec, minP);
    }
    return r;
  }
  function likeliest(r) {
    return r.top.find(t => detectedOption(t.lang) && t.p >= 0.1) || null;
  }
  function switchTo(targetLang, p, sure, finishAfter = false) {
    currentLang = targetLang;
    saveRecLang(targetLang);
    const note = sure
      ? langLabel(targetLang) + '（已检测 ' + Math.round(p * 100) + '%）'
      : langLabel(targetLang) + '（可能语言 ' + Math.round(p * 100) + '%）';
    setDetail(finishAfter ? '正在切换为' + note + '并整理字幕…' : '正在切换为' + note + '…');
    task.worker.postMessage({
      type: 'replay',
      lang: targetLang,
      chunks: chunks.map(c => c.slice()),
      finish: finishAfter
    });
  }
  function saveRecLang(id) { store('lastLang', id); }
  function autoStep() {
    if (task.lidBusy || task.stopping || !lidLangs || task.step >= LID_AT.length) return;
    const [sec, minP] = LID_AT[task.step];
    if (totalSamples < sec * 16000) return;
    task.lidBusy = true;
    const snapshot = concatChunks(chunks, totalSamples);
    verdict(snapshot, sec, minP).then(r => {
      task.lidBusy = false;
      if (job !== task || task.stopping) return;
      if (r !== undefined) task.step++;
      if (!r || !r.sure) return;
      const opt = detectedOption(r.lang);
      if (!opt) {
        return setDetail('检测到暂不支持的语言，继续使用' + langLabel(currentLang));
      }
      if (opt === currentLang) {
        task.confirmed = true;
        saveRecLang(opt);
        return setDetail('正在实时识别 · ' + langLabel(opt) + '（' + Math.round(r.p * 100) + '%）');
      }
      if (task.confirmed && r.p < 0.8) return;
      task.confirmed = true;
      switchTo(opt, r.p, true, false);
    });
  }
  async function finalCheck() {
    const full = concatChunks(chunks, totalSamples);
    const sec = speechOnly(full).length / 16000;
    if (sec >= 0.5 && sec <= 30) {
      const r = await verdict(full, sec, 0.6);
      if (job !== task) return;
      if (r?.sure) {
        const opt = detectedOption(r.lang);
        if (opt && opt !== currentLang) return switchTo(opt, r.p, true, true);
        if (opt) saveRecLang(opt);
      } else if (r) {
        const t = likeliest(r);
        const opt = t ? detectedOption(t.lang) : null;
        if (opt && t.p >= LID_MOVE && opt !== currentLang) return switchTo(opt, t.p, false, true);
      }
    }
    if (job === task) task.worker.postMessage({type: 'stop'});
  }
  function onChunk(x) {
    if (job !== task || task.stopping) return;
    for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
    heard += x.length;
    if (heard >= 2 * 16000 && peak < 0.001) {
      if (rawMic) {
        rawMic = false;
        heard = 0;
        const oldMic = task.mic;
        task.mic = null;
        closeMic(oldMic);
        openMic(false, onChunk).then(mic => {
          if (job === task && !task.stopping) task.mic = mic;
          else closeMic(mic);
        }).catch(() => fail(task, '无法重新打开麦克风，请检查系统录音设备。'));
      } else if (heard < 2 * 16000 + x.length) {
        const track = task.mic?.stream?.getAudioTracks()[0];
        setDetail('未检测到麦克风音量（' + (track?.label || '默认输入') + '），请确认未静音');
      }
    }
    chunks.push(x.slice());
    totalSamples += x.length;
    task.worker.postMessage({type: 'audio', x}, [x.buffer]);
    if (isAuto) autoStep();
  }

  task.stop = () => {
    if (job !== task || task.stopping) return;
    task.stopping = true;
    $('stop').disabled = true;
    clearInterval(task.timer);
    closeMic(task.mic);
    task.mic = null;
    setDetail('正在整理字幕…');
    if (isAuto && !task.confirmed && lidLangs && chunks.length) finalCheck();
    else task.worker.postMessage({type: 'stop'});
  };

  activity('正在加载 TinyASR…', langLabel(currentLang));
  try {
    const worker = task.worker = new Worker('./worker.js', {type: 'module'});
    worker.onerror = () => fail(task, '无法启动识别引擎，请使用本地网址打开并刷新重试。');
    worker.onmessage = async ({data}) => {
      if (job !== task) return;
      if (data.error) return fail(task, data.error);
      if (data.downloadError) {
        worker.terminate();
        task.lid?.terminate();
        closeMic(task.mic);
        clearInterval(task.timer);
        $('activity').classList.remove('recording');
        $('stop').hidden = true;
        $('live').hidden = true;
        $('liveLid').hidden = true;
        $('status').textContent = '模型加载失败';
        $('detail').textContent = data.downloadError;
        $('progress').hidden = true;
        $('retry').hidden = false;
        $('retry').onclick = () => {
          finish();
          startRecording(selectedLang);
        };
        return;
      }
      if (data.download) {
        if (task.started) {
          const pct = Math.floor(data.download.loaded * 100 / data.download.total);
          return setDetail('正在下载目标语言包 ' + pct + '%…');
        }
        return showDownload(data.download, langLabel(currentLang));
      }
      if (data.type === 'initializing') {
        if (task.started) return setDetail('正在加载' + langLabel(data.lang) + '模型…');
        return activity('正在加载 TinyASR…', langLabel(data.lang));
      }
      if (data.type === 'started') {
        try {
          const mic = await openMic(true, onChunk);
          if (job !== task) return closeMic(mic);
          task.mic = mic;
          task.started = true;
          activity('00:00:00', isAuto
            ? '正在实时识别 · ' + langLabel(currentLang) + '（自动检测中）'
            : '正在实时识别 · ' + langLabel(currentLang), true);
          renderLive();
          const startedAt = Date.now();
          task.timer = setInterval(() => {
            if (job === task && !task.stopping) {
              $('status').textContent = stamp(Date.now() - startedAt).slice(0, 8);
            }
          }, 250);
        } catch {
          fail(task, '无法使用麦克风。请用 localhost 或 HTTPS 打开，并允许浏览器录音。');
        }
        return;
      }
      if (data.type === 'events') {
        if (data.reset) {
          words = [];
          openW = [];
          tail = [];
          if (data.lang) {
            currentLang = data.lang;
            if (!task.stopping) setDetail('正在实时识别 · ' + langLabel(currentLang));
          }
        }
        for (const ev of data.ev) {
          if (ev.type === 'commit') {
            words.push(...ev.words);
            openW = [];
            tail = [];
          } else if (ev.type === 'replace') {
            words = [...ev.words];
            openW = [];
            tail = [];
          } else if (ev.type === 'partial') {
            openW = ev.open || [];
            tail = ev.tail || [];
          }
        }
        renderLive();
        return;
      }
      if (data.type === 'stopped') {
        const finalLang = data.lang || currentLang;
        const duration = Math.round(totalSamples / 16);
        const finalWords = words.slice();
        const recChunks = chunks.slice();
        finish();
        const cues = segment(finalWords, duration);
        if (!cues.length) {
          return notify('没有识别到语音。请检查麦克风或识别语言后重试。');
        }
        const now = new Date();
        const label = now.toISOString().slice(0, 19).replace('T', '-').replaceAll(':', '-');
        const file = wavFile(recChunks, totalSamples, '录音-' + label + '.wav');
        openEditor({id: Date.now(), name: file.name, lang: finalLang, duration, cues}, file, true);
        save();
      }
    };
    if (isAuto) {
      const lid = task.lid = new Worker('./worker.js', {type: 'module'});
      lid.onmessage = ({data}) => {
        if (job !== task) return;
        if (data.type === 'lid-ready') {
          lidLangs = data.langs;
        } else if (data.type === 'lid-probs') {
          lidWait.get(data.id)?.(data.probs);
          lidWait.delete(data.id);
        } else if (data.download && task.started) {
          const pct = Math.floor(data.download.loaded * 100 / data.download.total);
          $('liveLid').hidden = false;
          $('liveLid').textContent = '正在下载语言检测模型 ' + pct + '%…';
        } else if (data.type === 'lid-error') {
          $('liveLid').hidden = false;
          $('liveLid').textContent = data.error;
        }
      };
      lid.onerror = () => { task.lid = null; };
      lid.postMessage({type: 'lid-init'});
    }
    worker.postMessage({type: 'start', lang: currentLang});
  } catch {
    fail(task, '无法启动识别引擎，请使用本地网址打开网站。');
  }
}

$('record').onclick = () => startRecording($('lang').value);
$('stop').onclick = () => job?.stop?.();

const records = () => load('history',[]);
function save() {
  if (!current) return;
  const history = [current,...records().filter(item => item.id !== current.id)].slice(0,20);
  $('saved').textContent = store('history',history) ? '已保存到本机' : '本机存储不足，请及时导出';
}
function showHistory() {
  const entries = records().map(item => {
    const open = button('',null,() => {
      closeModal();
      if (item.id !== current?.id) openEditor(item);
    },'open');
    open.append(node('strong',item.name),node('small',new Date(item.id).toLocaleString() + ' · ' + item.cues.length + ' 条字幕'));
    const remove = button('删除记录','trash',() => {
      if (!confirm('从本机删除这条转写记录？')) return;
      if (item.id === current?.id) home();
      store('history',records().filter(r => r.id !== item.id));
      showHistory();
    });
    const row = node('div','','entry');
    row.append(open,remove);
    return row;
  });
  modal('历史记录',node('p', entries.length ? '仅在此浏览器保留最近 20 条字幕，不保存音视频。' : '暂无记录。完成转写后，可以在这里重新编辑和导出字幕。'), ...entries);
}
$('history').onclick = showHistory;

let track;
function clearCaptions() {
  if (!track) return;
  for (const cue of Array.from(track.cues || [])) track.removeCue(cue);
}
function preview() {
  if (!sourceURL || !player.classList.contains('video') || !window.VTTCue) return;
  if (!track) track = player.addTextTrack('captions','QuickASR');
  track.mode = 'showing';
  clearCaptions();
  for (const {start,end,text} of current.cues) {
    if (end <= start || !text) continue;
    const escaped = text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    track.addCue(new VTTCue(start/1000,end/1000,escaped));
  }
}
function release() {
  clearCaptions();
  if (track) track.mode = 'disabled';
  player.pause();
  player.removeAttribute('src');
  player.load();
  if (sourceURL) URL.revokeObjectURL(sourceURL);
  sourceURL = null;
  $('rows').replaceChildren();
  $('recordSave')?.remove();
}
function home() {
  if (job) return;
  release();
  current = null;
  $('start').hidden = false;
  $('editor').hidden = true;
  window.scrollTo(0,0);
}
$('back').onclick = $('home').onclick = home;

function openEditor(item, file, recording) {
  release();
  current = item;
  $('start').hidden = true;
  $('editor').hidden = false;
  $('name').textContent = item.name;
  $('saved').textContent = '已保存到本机';
  $('missing').hidden = !!file;
  player.hidden = !file;
  if (file) {
    sourceURL = URL.createObjectURL(file);
    player.src = sourceURL;
    player.classList.toggle('video',file.type.startsWith('video/') || /\.(mp4|mov|mkv|m4v)$/i.test(file.name));
    if (recording) {
      const link = node('a','下载录音');
      link.id = 'recordSave';
      link.href = sourceURL;
      link.download = file.name;
      $('info').after(link);
    }
  }
  render();
  preview();
  window.scrollTo(0,0);
}
function valid(cue, index) {
  return Number.isFinite(cue.start) && Number.isFinite(cue.end) &&
    cue.start < cue.end && (!index || cue.start >= current.cues[index - 1].end);
}
function validate() {
  let good = true;
  current.cues.forEach((cue,i) => {
    const times = $('rows').children[i].querySelectorAll('input');
    const ok = valid(cue,i);
    times.forEach(input => input.classList.toggle('invalid',!ok));
    if (!ok) good = false;
  });
  if (!good) $('saved').textContent = '时间无效或重叠，修改后保存';
  return good;
}
function update() {
  if (validate()) {
    save();
    preview();
  }
}
function render() {
  const {lang,duration,cues} = current;
  const label = Array.from($('lang').options).find(o => o.value === lang)?.text;
  $('info').textContent = [label,stamp(duration).slice(0,8),cues.length + ' 条字幕'].join(' · ');
  const rows = cues.map((cue,i) => {
    const row = node('div','','cue');
    const play = button('从第 ' + (i+1) + ' 条播放','play',() => {
      if (!Number.isFinite(cue.start)) return;
      player.currentTime = cue.start / 1000;
      player.play().catch(() => notify('浏览器无法播放该文件。'));
    },'jump');
    play.disabled = !sourceURL;
    const times = node('div','','times');
    for (const key of ['start','end']) {
      const field = node('input');
      field.value = stamp(cue[key]);
      field.setAttribute('aria-label','第 ' + (i+1) + ' 条' + (key === 'start' ? '开始' : '结束') + '时间');
      field.onchange = () => {
        const ms = parseStamp(field.value);
        if (!Number.isFinite(ms)) {
          field.value = stamp(cue[key]);
          notify('时间格式应为 00:00:00.000');
          return;
        }
        field.value = stamp(ms);
        cue[key] = ms;
        update();
      };
      times.append(field);
    }
    const text = node('textarea');
    text.dir = 'auto';
    text.value = cue.text;
    text.rows = 2;
    text.setAttribute('aria-label','第 ' + (i+1) + ' 条字幕');
    text.oninput = () => { cue.text = text.value; update(); };
    const remove = button('删除字幕','trash',() => {
      if (cue.text.trim() && !confirm('删除这一条字幕？')) return;
      cues.splice(i,1);
      render();
      update();
    });
    row.append(play,times,text,remove);
    return row;
  });
  $('rows').replaceChildren(...rows);
}
$('add').onclick = () => {
  const start = current.cues.at(-1)?.end || 0;
  current.cues.push({start,end:start + 2000,text:''});
  render();
  update();
  $('rows').lastElementChild.querySelector('textarea').focus();
};
player.ontimeupdate = () => {
  if (!current) return;
  const ms = player.currentTime * 1000;
  const active = current.cues.findIndex(c => c.start <= ms && ms < c.end);
  const row = $('rows').children[active];
  const prev = $('rows').querySelector('.current');
  if (prev !== row) {
    prev?.classList.remove('current');
    row?.classList.add('current');
  }
};
function output() { return current.cues.filter(c => c.text.trim()); }
$('copy').onclick = async () => {
  if (!output().length) return notify('暂无可复制的文字。');
  try {
    await navigator.clipboard.writeText(serialize(output(),'txt').trim());
    notify('已复制字幕文本');
  } catch { notify('请允许浏览器访问剪贴板。'); }
};
$('export').onclick = () => {
  if (!validate()) return notify('请先检查标红的字幕时间。');
  if (!output().length) return notify('暂无可导出的字幕。');
  const formats = {srt:'SRT  ·  通用字幕',vtt:'VTT  ·  网页字幕',txt:'TXT  ·  纯文本'};
  modal('导出字幕',...Object.entries(formats).map(([format,label]) => button(label,null,() => {
    const blob = new Blob([serialize(output(),format)],{type:'text/plain;charset=utf-8'});
    const a = node('a');
    a.href = URL.createObjectURL(blob);
    a.download = current.name.replace(/\.[^.]+$/,'') + '.' + format;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href),5000);
    closeModal();
  },'secondary format')));
};
