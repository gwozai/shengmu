import {languages} from './languages.mjs';
import {serialize,stamp} from './subtitles.mjs';

const $ = id => document.getElementById(id);
const tabId = Number(new URL(location.href).searchParams.get('tab'));
let session, mode = 'both', history = [];
const targets = {
  zh:'简体中文','zh-Hant':'繁体中文',en:'英语',ja:'日语',ko:'韩语',fr:'法语',
  de:'德语',es:'西班牙语',it:'意大利语',pt:'葡萄牙语',ru:'俄语',ar:'阿拉伯语',
  th:'泰语',vi:'越南语',id:'印尼语',hi:'印地语',nl:'荷兰语',tr:'土耳其语'
};
let group;
for (const [id, item] of languages) {
  if (group?.label !== item.group) {
    group = document.createElement('optgroup');
    group.label = item.group;
    $('source').append(group);
  }
  group.append(new Option(item.label,id));
}
for (const [id, name] of Object.entries(targets)) $('target').append(new Option(name,id));
const settings = await chrome.storage.local.get({source:'en',target:'zh',size:'24',mode:'both'});
for (const key of ['source','target','size']) {
  $(key).value = settings[key];
  $(key).onchange = () => {
    chrome.storage.local.set({[key]:$(key).value});
    if (session?.current) show(session,session.current);
  };
}

function setMode(value) {
  mode = value;
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', button.dataset.mode === mode);
  }
  $('target').disabled = !!session || mode === 'original';
  $('start').querySelector('span').textContent = session ? '停止捕获' :
    mode === 'original' ? '开始实时字幕' : '开始实时翻译';
  if (session) {
    if (mode === 'original') notice('');
    else if (!session.translator && !session.preparing && session.lang !== 'auto') {
      prepareTranslation(session);
    }
    if (session.current) show(session,session.current);
  }
}
setMode(settings.mode);
for (const button of document.querySelectorAll('[data-mode]')) {
  button.onclick = () => {
    setMode(button.dataset.mode);
    chrome.storage.local.set({mode});
  };
}
function ui(active) {
  document.body.classList.toggle('active',active);
  $('source').disabled = active;
  $('start').disabled = false;
  setMode(mode);
}
function notice(text, retry=false) {
  $('translation').hidden = !text;
  $('notice').textContent = text;
  $('enable').hidden = !retry;
}
function pairSource(id) {
  if (id === 'zh-Hant') return id;
  if (id === 'yue') return 'zh-Hant';
  return id.split(/[-_]/)[0];
}
async function prepareTranslation(s) {
  if (s.translator || s.preparing || s.lang === 'auto' || mode === 'original') return;
  const pair = {sourceLanguage:pairSource(s.lang), targetLanguage:$('target').value};
  if (pair.sourceLanguage === pair.targetLanguage) return notice('原声与目标语言相同，显示原文');
  if (!window.Translator) return notice('当前浏览器没有内置翻译，请使用桌面版 Chrome。已保留原文。');
  s.preparing = true;
  try {
    const state = await Translator.availability(pair);
    if (s !== session) return;
    if (state === 'unavailable') return notice('Chrome 暂不支持该语言组合，显示原文');
    if (state !== 'available' && !navigator.userActivation.isActive) {
      return notice('首次使用需准备 Chrome 翻译包',true);
    }
    notice('正在准备本地翻译…');
    const translator = await Translator.create({...pair,signal:s.abort.signal,monitor(m) {
      m.addEventListener('downloadprogress',e=>{
        if (session === s) notice('Chrome 翻译包 · ' + Math.floor(e.loaded*100) + '%');
      });
    }});
    if (s !== session) { translator.destroy(); return; }
    s.translator = translator;
    notice('');
    for (const row of history.slice(-3)) translate(s,row);
    if (s.current && !s.current.final) translate(s,s.current);
  } catch (error) {
    if (session === s) notice('翻译未就绪，正在显示原文',true);
  } finally { s.preparing = false; }
}
$('enable').onclick = () => session && prepareTranslation(session);

function lines(row) {
  const translated = mode === 'original' ? '' : row.translation || '';
  return {original:mode === 'translated' && translated ? '' : row.text,translated};
}
function show(s,row) {
  if (s !== session || s.stopping) return;
  try { s.port?.postMessage({...lines(row),size:+$('size').value}); }
  catch { stop('视频页面连接已断开'); }
}
function render(row) {
  const scroller = $('captions');
  const follow = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 38;
  if (!row.el) {
    $('empty').hidden = true;
    row.el = document.createElement('article');
    scroller.append(row.el);
  }
  const time = document.createElement('small');
  time.textContent = stamp(row.start).slice(0,8);
  row.el.replaceChildren(time);
  for (const text of [row.text,row.translation]) {
    if (!text) continue;
    const line = document.createElement('div');
    line.dir = 'auto';
    line.textContent = text;
    row.el.append(line);
  }
  if (follow) scroller.scrollTop = scroller.scrollHeight;
}
async function translate(s,row) {
  if (!s.translator || !row.text || mode === 'original' || row.translation) return;
  const original = row.text;
  try {
    const result = await s.translator.translate(original);
    if (session !== s) return;
    if (row.text !== original) {
      if (s.current === row && !row.final && mode !== 'original') {
        show(s,{text:original,translation:result});
      }
      return;
    }
    row.translation = result;
    render(row);
    if (row === s.current) show(s,row);
  } catch {
    if (session === s && !s.stopping) {
      s.translator?.destroy();
      s.translator = null;
      notice('翻译中断，已保留原文',true);
    }
  }
}

function caption(s,data) {
  if (data.replace) {
    for (const row of history) row.el.remove();
    history = [];
  }
  const row = s.draft || {start:Math.round(s.frames*80)};
  row.text = data.text;
  row.translation = '';
  s.current = row;
  if (data.type === 'final') {
    row.final = true;
    row.start = Math.max(history.at(-1)?.end || 0, Math.round(data.words[0].start * 1000));
    row.end = Math.max(row.start + 1, Math.round(data.words.at(-1).end * 1000));
    history.push(row);
    s.draft = null;
    $('save').disabled = false;
    clearTimeout(s.update);
    s.update = null;
    s.lastTranslation = translate(s,row);
  } else {
    s.draft = row;
    if (!s.update) s.update = setTimeout(() => {
      s.update = null;
      if (s.draft && !s.stopping) translate(s,s.draft);
    },380);
  }
  render(row);
  // Keep the last complete pair on screen while the next partial is translated.
  if (mode === 'original' || !s.translator || !s.hasCaption && mode === 'both') {
    show(s,row);
    s.hasCaption = true;
  }
}
function exportSrt() {
  const rows = history.map(row=>({...row,text:Object.values(lines(row)).filter(Boolean).join('\n')}));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([serialize(rows,'srt')],{type:'text/plain;charset=utf-8'}));
  a.download = 'QuickASR-Live-' + Date.now() + '.srt';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
$('save').onclick = exportSrt;

async function capture(s) {
  if (s.capturing || s.stopping) return;
  s.capturing = true;
  const streamId = await chrome.tabCapture.getMediaStreamId({targetTabId:tabId});
  if (s.stopping) return;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio:{mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:streamId}},video:false
  });
  if (s.stopping) { stream.getTracks().forEach(t=>t.stop()); return; }
  s.stream = stream;
  stream.getAudioTracks()[0].onended = () => {if (s === session) stop('音频捕获已结束');};
  // Keep playback at its original sample rate while Web Audio resamples the ASR branch.
  s.playback = new AudioContext();
  s.playback.createMediaStreamSource(stream).connect(s.playback.destination);
  s.input = new AudioContext({sampleRate:16000});
  await Promise.all([s.playback.resume(),s.input.resume(),s.input.audioWorklet.addModule('pcm.js')]);
  if (s.stopping) return;
  const node = new AudioWorkletNode(s.input,'quickasr-frames',{channelCount:1,channelCountMode:'explicit'});
  node.port.onmessage = ({data:pcm}) => {
    if (s.stopping) return;
    s.worker.postMessage({type:'frame',pcm},[pcm.buffer]);
    if (++s.frames % 12 === 0) {
      const time = stamp(s.frames*80);
      $('clock').textContent = time.slice(s.frames<45000 ? 3 : 0,8);
    }
  };
  s.input.createMediaStreamSource(stream).connect(node).connect(s.input.destination);
  $('status').textContent = s.lang === 'auto' ? '请播放视频，正在检测语言…' :
    '正在识别' + languages.get(s.lang).label + ' · 请播放视频';
}

function receive(s,data) {
  if (s !== session) return;
  if (data.type === 'finished') { s.flushed?.(); return; }
  if (data.type === 'final') return caption(s,data);
  if (s.stopping) return;
  if (data.type === 'error') return stop(data.message);
  if (data.type === 'partial') return caption(s,data);
  if (data.type === 'detected') {
    s.lang = data.lang;
    prepareTranslation(s);
    $('status').textContent = '检测到' + languages.get(s.lang).label;
  }
  if (data.download) {
    const {name,loaded,total} = data.download;
    const label = name.endsWith('.tzf.gz') ? languages.get(s.lang).label :
      name === 'tinylid.bin.gz' ? '语言检测' : '语音检测';
    $('status').textContent = '下载' + label + '模型 · ' + Math.floor(100*loaded/total) + '%';
  }
  if (data.initializing) $('status').textContent = '正在初始化 TinyASR…';
  if (data.type === 'ready' || data.type === 'listen') {
    s.ready = data.type === 'ready';
    if (s.capturing) $('status').textContent = '正在识别' + languages.get(s.lang).label;
    else capture(s).catch(e=>{if (s === session) stop('捕获失败，请在视频页重新点击插件。' + e.message)});
  }
}

async function stop(reason='已停止 · 字幕保留至下次开始') {
  const s = session;
  if (!s || s.stopping) return;
  s.stopping = true;
  $('start').disabled = true;
  $('status').textContent = '正在停止…';
  clearTimeout(s.update);
  s.port?.disconnect();
  s.stream?.getTracks().forEach(t=>t.stop());
  s.input?.close();
  s.playback?.close();
  if (s.ready) {
    await new Promise(resolve=>{
      s.flushed=resolve;
      s.worker.postMessage({type:'stop'});
      setTimeout(resolve,1800);
    });
    await Promise.race([s.lastTranslation,new Promise(resolve=>setTimeout(resolve,900))]);
  }
  s.abort.abort();
  s.worker?.terminate();
  s.translator?.destroy();
  session = null;
  notice('');
  ui(false);
  $('status').textContent = reason;
}
async function start() {
  if (history.length && !confirm('开始新会话会清空当前字幕，是否继续？')) return;
  const s = session = {lang:$('source').value,frames:0,abort:new AbortController()};
  history = [];
  $('captions').querySelectorAll('article').forEach(el=>el.remove());
  $('empty').hidden = false;
  $('save').disabled = true;
  $('clock').textContent = '00:00';
  $('status').textContent = '正在准备语音模型…';
  ui(true);
  try {
    await chrome.scripting.executeScript({target:{tabId},files:['overlay.js']});
    if (s.stopping) return;
    s.port = chrome.tabs.connect(tabId,{name:'quickasr-live',frameId:0});
    s.port.onDisconnect.addListener(()=>{if (session === s) stop('页面已离开，请从视频标签页重新打开插件');});
    s.worker = new Worker('stream.js',{type:'module'});
    s.worker.onerror = e=>{if (s === session) stop('识别引擎异常：' + e.message);};
    s.worker.onmessage = ({data})=>receive(s,data);
    s.worker.postMessage({type:'init',lang:s.lang});
  } catch { stop('无法连接当前页面，请在普通视频网站上点击插件。'); }
}
$('start').onclick = () => session ? stop() : start();
window.onpagehide = () => { session?.stream?.getTracks().forEach(t=>t.stop()); };
chrome.tabs.onRemoved.addListener(id=>{
  if (id === tabId) {
    stop('视频标签页已关闭');
    $('title').textContent='视频标签页已关闭';
  }
});
try {
  const tab = await chrome.tabs.get(tabId);
  if (!/^https?:/.test(tab.url)) throw Error();
  $('title').textContent = tab.title || new URL(tab.url).hostname;
  ui(false);
} catch {
  $('title').textContent = '请选择视频标签页';
  $('status').textContent = '请先打开视频网站，再点击工具栏中的插件图标。';
}
