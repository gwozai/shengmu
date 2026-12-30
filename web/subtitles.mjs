// Times in the editor are integral milliseconds. TinyASR uses seconds.
const pad = (n, size = 2) => String(n).padStart(size, '0');
export function stamp(ms, comma = false) {
  return [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
    .map(n => pad(n)).join(':') + (comma ? ',' : '.') + pad(ms % 1000, 3);
}
export function parseStamp(s) {
  const match = /^(?:(\d{1,3}):)?([0-5]?\d):([0-5]?\d)(?:[.,](\d{1,3}))?$/.exec(s.trim());
  if (!match) return NaN;
  const [, h = '0', m, sec, ms = ''] = match;
  return (+h * 3600 + +m * 60 + +sec) * 1000 + Number(ms.padEnd(3, '0'));
}

export function segment(words, duration) {
  const out = [], tokens = [];
  // Group the model's timed Chinese characters before wrapping a line.
  // A substantial silence or sentence ending always starts a new group.
  const segmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh', {granularity:'word'}) : null;
  const parts = words.filter(w => w.text.trim());
  for (let i = 0; i < parts.length;) {
    const first = parts[i];
    let j = i + 1;
    if (segmenter && /^\p{Script=Han}$/u.test(first.text)) {
      while (j < parts.length && j - i < 128 && parts[j].join &&
             parts[j].start - parts[j-1].end < .65 &&
             /^\p{Script=Han}[，。！？、；：]?$/u.test(parts[j].text)) {
        if (parts[j++].text.length > 1) break;
      }
    }
    if (j === i + 1) tokens.push({...first});
    else {
      const run = parts.slice(i,j).map(w => w.text).join('');
      let cursor = i;
      for (const piece of segmenter.segment(run)) {
        if (cursor >= j) break;
        let token = {...parts[cursor++]};
        while (cursor < j && token.text.length < piece.segment.length) {
          token.text += parts[cursor].text;
          token.end = parts[cursor++].end;
        }
        tokens.push(token);
      }
    }
    i = j;
  }
  let text = '', start = 0, end = 0, size = 0;
  function flush(next) {
    if (text.trim() && start < duration) {
      // A final token can last only 40 ms. Keep it visible briefly in a pause.
      const until = Math.min(duration, next, Math.max(end + 180, start + 850));
      if (until > start) out.push({start, end: until, text: text.trim()});
    }
    text = '';
    size = 0;
  }
  for (const word of tokens) {
    const t = Math.max(0, Math.round(word.start * 1000));
    const part = word.text.trim();
    if (!part) continue;
    const width = [...part].reduce((n,c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0);
    if (text && t > start && (/[。？！!?.…؟۔।॥။៕።]$/.test(text) || t - end >= 650 ||
        size + width > 42 || t - start >= 6200 ||
        (size >= 19 && /[，,、؛،；;：:]$/.test(text)))) flush(t);
    if (!text) start = t;
    if (text && !word.join) { text += ' '; size++; }
    text += part;
    size += width;
    end = Math.round(word.end * 1000);
  }
  flush(duration);
  return out;
}

export function serialize(cues, format) {
  if (format === 'txt') return cues.map(c => c.text.trim()).join('\n') + '\n';
  const srt = format === 'srt';
  const blocks = cues.map(({start, end, text}, index) => {
    const times = stamp(start, srt) + ' --> ' + stamp(end, srt);
    const body = text.trim().replace(/\n\s*\n/g, '\n');
    return (srt ? index + 1 + '\n' : '') + times + '\n' +
      (srt ? body : body.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'));
  });
  return (srt ? '' : 'WEBVTT\n\n') + blocks.join('\n\n') + '\n';
}
