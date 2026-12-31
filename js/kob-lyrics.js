(window.KOB_FILES = window.KOB_FILES || {}).lyrics = '20';
(function () {
  'use strict';
  const KOB = window.KOB;

  // Milliseconds throughout. A positive LRC offset advances the displayed lyrics.
  KOB.parseLRC = function (text) {
    if (!text) return [];
    const offset = Number(text.match(/\[offset:\s*([+-]?\d+)\s*\]/i)?.[1] || 0);
    const groups = new Map();
    for (const line of text.split(/\r\n?|\n/)) {
      const stamps = /\[(\d+):([0-5]?\d)(?:[.:](\d+))?\]/g;
      const words = line.replace(stamps, '').replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim();
      for (const m of line.matchAll(stamps)) {
        const ms = (Number(m[1]) * 60 + Number(m[2])) * 1000 +
          Number((m[3] || '').padEnd(3, '0').slice(0, 3)) - offset;
        if (!groups.has(ms)) groups.set(ms, new Set());
        if (words) groups.get(ms).add(words);
      }
    }
    const cues = [...groups].sort((a, b) => a[0] - b[0])
      .map(([ms, parts]) => ({ ms, text: [...parts].join('  ') }));
    return cues.some(cue => cue.text) ? cues : [];
  };

  // Size by the physical aspect ratio, including the 14 m wide portrait towers.
  // Each atlas holds four adjacent cues. Only the shader scrolls between them.
  function atlas(THREE, aspect, width, portrait) {
    const canvas = document.createElement('canvas');
    const row = Math.round(width * (portrait ? 0.31 : 0.26) / aspect);
    canvas.width = width;
    canvas.height = row * 4;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const texture = new THREE.CanvasTexture(canvas);
    texture.flipY = false; // glTF UV origin is top left
    texture.anisotropy = 2;
    const font = size => { ctx.font = 'bold ' + size + 'px "Microsoft YaHei", "PingFang SC", sans-serif'; };
    function draw(text, center) {
      if (!text) return;
      const max = width * 0.89;
      const chars = Array.from(text);
      const height = row * 0.83;
      let rows, size = Math.floor(row * (portrait ? 0.44 : 0.68));
      // Balance the line lengths and keep the entire timestamp inside its cell.
      for (;;) {
        font(size);
        const count = Math.ceil(ctx.measureText(text).width / max);
        const length = Math.ceil(chars.length / Math.max(1, count));
        rows = [];
        for (let i = 0; i < chars.length; i += length) rows.push(chars.slice(i, i + length).join(''));
        if (size <= 10 || (size * rows.length * 1.1 <= height && rows.every(s => ctx.measureText(s).width <= max))) break;
        size -= 2;
      }
      const step = Math.min(height / rows.length, size * 1.1);
      rows.forEach((s, i) => ctx.fillText(s, width / 2, center + (i - (rows.length - 1) / 2) * step, max));
    }
    return {
      texture,
      paint(cues, index) {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, width, canvas.height);
        ctx.fillStyle = '#fff';
        for (let r = 0; r < 4; r++) draw(cues[index + r - 2]?.text, (r + 0.5) * row);
        texture.needsUpdate = true;
      },
    };
  }

  KOB.makeLyrics = function (THREE, mobile) {
    const audio = document.getElementById('song'), toggle = document.getElementById('songLyrics');
    const state = new THREE.Vector2(0, 0);
    const layouts = {
      long: atlas(THREE, 65 / 20.3, mobile ? 896 : 1536, false),
      end: atlas(THREE, 39 / 20.3, mobile ? 640 : 1024, false),
      tower: atlas(THREE, 14 / 20.55, mobile ? 320 : 512, true),
    };
    let cues = [], current = -1, enabled = true, scroll = false;
    try { enabled = localStorage.getItem('kob.lyrics') !== 'off'; } catch {}
    function label() {
      toggle.setAttribute('aria-pressed', String(enabled));
      toggle.textContent = enabled ? '歌词开' : '歌词关';
      toggle.title = cues.length ? '中央大屏和四座塔屏同步歌词' : '当前曲目无匹配的 LRC 歌词';
    }
    toggle.onclick = () => {
      enabled = !enabled;
      try { localStorage.setItem('kob.lyrics', enabled ? 'on' : 'off'); } catch {}
      label();
    };
    return {
      active: false,
      get index() { return state.x ? current : -1; },
      uniforms(kind) {
        return { uWords: { value: layouts[kind].texture }, uLyric: { value: state } };
      },
      select(text) {
        cues = KOB.parseLRC(text);
        current = -1;
        state.set(0, 0);
        label();
      },
      update() {
        state.x = 0;
        if (!enabled || !this.active || !cues.length || audio.readyState < 1) return;
        const ms = Math.round(audio.currentTime * 1000);
        if (ms < cues[0].ms) return;
        // Binary search also handles backward seeks, loops and skipped frames.
        if (current < 0 || ms < cues[current].ms || (current + 1 < cues.length && ms >= cues[current + 1].ms)) {
          let lo = 0, hi = cues.length;
          while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (cues[mid].ms <= ms) lo = mid + 1;
            else hi = mid;
          }
          scroll = !audio.paused && current >= 0 && lo - 1 === current + 1 && !!cues[current].text;
          current = lo - 1;
          for (const layout of Object.values(layouts)) layout.paint(cues, current);
        }
        if (!cues[current].text) return;
        const interval = (cues[current + 1]?.ms ?? Infinity) - cues[current].ms;
        const phase = Math.min(1, (ms - cues[current].ms) / Math.min(320, interval * 0.5));
        state.set(1, scroll ? (1 - phase) ** 3 : 0);
      },
    };
  };
})();
