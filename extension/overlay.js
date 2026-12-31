// Runs in the isolated world of the tab selected by the user.
(() => {
  if (globalThis.quickAsrListener) return;
  globalThis.quickAsrListener = true;
  const tracks = new WeakMap();
  let dispose;
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'quickasr-live' || port.sender.id !== chrome.runtime.id) return;
    dispose?.();
    const host = document.createElement('div');
    host.setAttribute('data-quickasr-live', '');
    host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important';
    const root = host.attachShadow({mode:'closed'});
    const css = document.createElement('style');
    css.textContent = `
      section{position:absolute;transform:translate(-50%,-100%);text-align:center;box-sizing:border-box;
      padding:.4em .85em;background:#090912d9;color:#fff;border-radius:.55em;
      font:600 24px/1.46 system-ui,"PingFang SC",sans-serif;cursor:grab;pointer-events:auto;
      user-select:none;touch-action:none;overflow-wrap:anywhere;text-shadow:0 1px 3px #000;}
      section:active{cursor:grabbing}div:empty{display:none}
      .both div:first-child{font-size:.76em;color:#e0dcff;font-weight:500}
      div{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
    `;
    const box = document.createElement('section');
    const original = document.createElement('div'), translated = document.createElement('div');
    original.dir = translated.dir = 'auto';
    box.hidden = true;
    box.title = '拖动调整位置，双击恢复';
    box.append(original, translated);
    root.append(css, box);
    let timer, position, drag, nativeVideo, track, cue;
    let size = 23;
    function clearCue() {
      if (cue) track.removeCue(cue);
      cue = null;
    }
    function clear() {
      box.hidden = true;
      clearCue();
    }
    function rect() {
      const videos = [...document.querySelectorAll('video')].filter(v => !v.paused);
      const area = r => r.width * r.height;
      return videos.map(v => v.getBoundingClientRect())
        .filter(r => r.width > 220 && r.height > 120 && r.top < innerHeight && r.bottom > 0)
        .sort((a,b) => area(b)-area(a))[0];
    }
    function place() {
      const full = document.fullscreenElement;
      const parent = full && full.tagName !== 'VIDEO' ? full : document.documentElement;
      if (host.parentNode !== parent) parent.append(host);
      if (box.hidden) return;
      // A native fullscreen video cannot render HTML children.
      if (full?.tagName === 'VIDEO') {
        if (nativeVideo !== full) {
          clearCue();
          if (track) track.mode = 'disabled';
          nativeVideo = full;
          track = tracks.get(full) || full.addTextTrack('captions', 'QuickASR Live');
          tracks.set(full,track);
        }
        clearCue();
        track.mode = 'showing';
        const text = [original.textContent,translated.textContent].filter(Boolean).join('\n');
        cue = new VTTCue(Math.max(0,full.currentTime-1),full.currentTime+12,text.replaceAll('&','&amp;').replaceAll('<','&lt;'));
        track.addCue(cue);
        return;
      }
      clearCue();
      if (track) track.mode = 'disabled';
      const r = position ? null : rect();
      box.style.fontSize = Math.min(size, Math.max(15,(r?.width || innerWidth)/19)) + 'px';
      box.style.maxWidth = Math.min(1020,(r?.width || innerWidth)*.9) + 'px';
      box.style.width = 'max-content';
      const x = position?.x ?? (r ? r.left+r.width/2 : innerWidth/2);
      const y = position?.y ?? (r ? r.bottom-Math.min(85,r.height*.14) : innerHeight*.86);
      const half = box.offsetWidth/2;
      box.style.left = Math.max(half,Math.min(innerWidth-half,x))+'px';
      box.style.top = Math.max(box.offsetHeight,Math.min(innerHeight-8,y))+'px';
    }
    box.onpointerdown = e => {
      const r = box.getBoundingClientRect();
      drag = {dx:r.left+r.width/2-e.clientX,dy:r.bottom-e.clientY};
      box.setPointerCapture(e.pointerId);
    };
    box.onpointermove = e => {
      if (!drag) return;
      position={x:e.clientX+drag.dx,y:e.clientY+drag.dy};
      place();
    };
    box.onlostpointercapture = () => {drag=null};
    box.ondblclick = () => {position=null;place()};
    function cleanup() {
      clearTimeout(timer);
      clear();
      if (track) track.mode = 'disabled';
      host.remove();
      window.removeEventListener('resize',place);
      window.removeEventListener('scroll',place,true);
      document.removeEventListener('fullscreenchange',place);
      port.disconnect();
      if (dispose === cleanup) dispose = null;
    }
    dispose = cleanup;
    window.addEventListener('resize',place);
    window.addEventListener('scroll',place,true);
    document.addEventListener('fullscreenchange',place);
    port.onDisconnect.addListener(cleanup);
    port.onMessage.addListener(data => {
      clearTimeout(timer);
      size = data.size;
      original.textContent = data.original;
      translated.textContent = data.translated;
      box.classList.toggle('both',!!data.original && !!data.translated);
      box.hidden = false;
      place();
      timer=setTimeout(clear,5500);
    });
    place();
  });
})();
