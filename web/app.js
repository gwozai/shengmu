import { icon } from './icons.js';
import { languages } from './languages.mjs';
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
  $('progress').hidden = recording;
  $('progress').removeAttribute('value');
  $('detail').textContent = detail;
  $('status').textContent = title;
  for (const id of ['example','lang','history','home']) $(id).disabled = true;
}
function finish() {
  const task = job;
  job = null;
  task?.worker?.terminate();
  if (task?.rec?.state === 'recording') task.rec.stop();
  task?.stream?.getTracks().forEach(t => t.stop());
  clearInterval(task?.timer);
  $('retry').hidden = true;
  $('retry').onclick = null;
  $('retry').textContent = '重新下载';
  $('choose').hidden = false;
  $('activity').hidden = true;
  $('drop').classList.remove('busy');
  for (const id of ['example','lang','history','home']) $(id).disabled = false;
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
      if (data.download) {
        const {name, host, loaded, total} = data.download;
        const mb = bytes => (bytes / 1000000).toFixed(1);
        const label = name === 'tinylid.bin.gz' ? '语言检测模型' :
          name.endsWith('.onnx.gz') ? '语音检测模型' : 'TinyASR 语言包';
        const percent = Math.floor(loaded * 100 / total);
        $('status').textContent = '正在下载' + label + ' ' + percent + '%';
        $('detail').textContent = (detected ? detected + ' · ' : '') + host + ' · ' + mb(loaded) + ' / ' + mb(total) + ' MB';
        $('progress').value = percent;
        return;
      }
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

$('record').onclick = async () => {
  if (job) return;
  const task = job = {};
  activity('等待麦克风授权…');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio:true});
    if (task !== job) return stream.getTracks().forEach(t => t.stop());
    task.stream = stream;
    const rec = task.rec = new MediaRecorder(stream);
    const blobs = [];
    rec.ondataavailable = e => { if (e.data.size) blobs.push(e.data); };
    rec.onerror = () => fail(task,'录音中断，请检查麦克风并重试。');
    rec.onstop = () => {
      if (job !== task) return;
      finish();
      const type = rec.mimeType || blobs[0]?.type || 'audio/webm';
      const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
      transcribe(new File(blobs,'录音-' + Date.now() + '.' + ext,{type}),$('lang').value,true);
    };
    rec.start();
    activity('00:00:00','正在录音',true);
    const start = Date.now();
    task.timer = setInterval(() => $('status').textContent = stamp(Date.now() - start).slice(0,8),250);
  } catch {
    fail(task,'无法使用麦克风。请用 localhost 或 HTTPS 打开，并允许浏览器录音。');
  }
};
$('stop').onclick = () => {
  if (job?.rec?.state === 'recording') job.rec.stop();
};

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
