(window.KOB_FILES = window.KOB_FILES || {}).music = '20';
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const modes = ['列表循环', '单曲循环', '随机播放'];
  const title = name => name.split('/').pop().replace(/\.[^.]+$/, '');

  KOB.makeMusic = function (app, fmt) {
    const audio = $('song'), seek = $('songSeek'), play = $('songPlay'), list = $('songList');
    const hasManifest = Array.isArray(window.KOB_PLAYLIST);
    let tracks = (hasManifest ? window.KOB_PLAYLIST : [])
      .filter(p => typeof p === 'string' && !p.split('/').some(part => !part || part === '..'))
      .map(name => ({ name, url: 'music/' + name.split('/').map(encodeURIComponent).join('/'), lrc: window.KOB_LYRICS?.[name] }));
    const key = name => title(name).normalize('NFC').toLowerCase();
    const catalog = window.KOB_CATALOG || [];
    const normalize = s => s.normalize('NFC').toLowerCase().replace(/^\d+[. _-]+/, '').trim();
    function match(name) {
      const value = normalize(title(name));
      return catalog.find(t => {
        const [song, artist] = t.split(' - ');
        return [t, song, artist + ' - ' + song].some(part => normalize(part) === value);
      });
    }
    let binding = null;
    const localLyrics = new Map();
    for (const track of tracks) {
      const id = key(track.name);
      // Do not guess between same-named songs in different folders.
      localLyrics.set(id, localLyrics.has(id) ? null : track.lrc);
    }
    let enhanced = location.protocol !== 'file:', objectURL = null;
    let index = 0, mode = 0, local = false, dragging = false, problem = '', request = 0;
    const panel = $('player'), meter = $('songMeter').getContext('2d');
    for (const button of panel.querySelectorAll('[data-jump]')) {
      button.onclick = () => {
        const section = panel.querySelector('.' + button.dataset.jump);
        panel.scrollTop = button.dataset.jump === 'now-playing' ? 0
          : section.offsetTop - panel.querySelector('header').offsetHeight - panel.clientTop - 18;
      };
    }

    // The media clock updates the meter only while the panel is visible.
    function drawMeter() {
      if (!panel.classList.contains('is-on')) return;
      meter.clearRect(0, 0, 96, 28);
      const data = KOBAudio.analyse();
      if (!data) return;
      meter.fillStyle = '#f0b85a';
      let from = 0;
      for (let i = 0; i < 16; i++) {
        const end = Math.round(2 ** ((i + 1) * 9 / 16));
        let peak = 0;
        while (from < end) peak = Math.max(peak, data.spectrum[from++]);
        meter.fillRect(i * 6, 28, 4, -Math.max(2, peak / 9.2));
      }
    }

    function progress() {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      seek.disabled = !duration;
      seek.max = duration;
      if (!dragging) seek.value = audio.currentTime;
      const t = Number(seek.value);
      seek.style.setProperty('--fill', (duration ? t / duration * 100 : 0) + '%');
      $('songTime').textContent = fmt(t);
      $('songDuration').textContent = duration ? fmt(duration) : '--:--';
    }

    function render() {
      app.lyrics.active = local;
      const active = local && !audio.paused;
      const label = active ? '暂停' : '播放';
      play.title = label;
      play.setAttribute('aria-label', label);
      play.querySelector('path').setAttribute('d', active ? 'M5 5h5v14H5zm9 0h5v14h-5z' : 'M6 4l14 8-14 8z');
      $('songStatus').textContent = !local ? '演出原声' : active ? '正在播放' : '歌曲已暂停';
      $('songCount').textContent = tracks.length ? (index + 1) + ' / ' + tracks.length : '0 首';
      $('songTitle').textContent = tracks.length ? (tracks[index].slot || title(tracks[index].name)) : '暂无本地歌曲';
      $('songTitle').title = tracks[index]?.name || '';
      if (catalog.length && !tracks.length) {
        $('songTitle').textContent = '万兽之王 · 演出歌单';
        $('songCount').textContent = catalog.length + ' 首';
      }
      $('songOriginal').disabled = !local;
      $('songMute').textContent = KOBAudio.isOn() ? '一键静音' : '取消静音';
      const msg = problem || (!tracks.length
        ? (hasManifest ? '歌单为空。' : '未找到歌单。') + '把歌曲放入 music，双击「更新歌单」后刷新。'
        : local && !KOBAudio.isOn() ? '总声音已静音 · 按 M 或点「取消静音」' : '');
      $('songMessage').textContent = msg;
      $('songMessage').hidden = !msg;
      document.querySelector('.rail [data-tab="music"]').classList.toggle('playing', active);
      progress();
      drawMeter();
    }

    function original() {
      request++;
      audio.pause();
      local = false;
      KOBAudio.original();
      render();
    }

    function fail() {
      problem = '无法播放，请检查文件和浏览器格式支持，或换一首。';
      original();
    }

    async function start() {
      if (!tracks.length) return;
      if (audio.error) audio.load();
      const id = ++request;
      problem = '';
      try {
        KOBAudio.useSong(audio, enhanced);
        local = true;
        await audio.play();
      } catch (error) {
        if (id !== request) return;
        if (error.name === 'NotAllowedError') {
          problem = '浏览器阻止了播放，请再点一次播放。';
          original();
        } else fail();
      }
      render();
    }

    function choose(i, autoplay) {
      $('lyricNotice').hidden = true;
      request++;
      audio.pause();
      dragging = false;
      problem = '';
      list.children[index]?.removeAttribute('aria-current');
      index = i;
      const track = tracks[i];
      app.lyrics.select(track.lrc);
      if (objectURL) URL.revokeObjectURL(objectURL);
      objectURL = track.file ? URL.createObjectURL(track.file) : null;
      audio.src = objectURL || track.url;
      audio.load();
      list.children[i].setAttribute('aria-current', 'true');
      list.scrollTop = list.children[i].offsetTop;
      if (autoplay) start();
      render();
    }

    function next(direction) {
      const n = tracks.length;
      if (!n) return;
      if (mode === 2 && n > 1) direction *= 1 + Math.floor(Math.random() * (n - 1));
      choose((index + direction + n) % n, true);
    }

    function library(keepPlaying = false) {
      $('pickLyrics').disabled = !tracks.length;
      list.replaceChildren();
      tracks.forEach((track, i) => {
        const row = document.createElement('button');
        row.textContent = track.slot || title(track.name);
        row.title = track.name;
        row.addEventListener('click', () => { choose(i, true); panel.scrollTop = 0; });
        list.append(row);
      });
      if (catalog.length) {
        $('pickSongs').textContent = '添加歌曲';
        const remaining = catalog.filter(name => !tracks.some(t => t.slot === name));
        if (remaining.length) {
          const hint = document.createElement('div');
          hint.className = 'catalog-hint';
          hint.textContent = '演出歌单 · 点曲名关联本机音频';
          list.append(hint);
        }
        for (const name of remaining) {
          const row = document.createElement('button');
          row.className = 'catalog-song';
          row.textContent = name;
          row.onclick = () => { binding = name; $('bindSong').click(); };
          list.append(row);
        }
      }
      for (const b of document.querySelectorAll('.song-controls button')) b.disabled = !tracks.length;
      $('songHelp').textContent = enhanced
        ? (catalog.length ? '音频和歌词仅在本机使用，刷新后重新添加。' : '歌曲混响与频谱可用 · 选择文件仅替换本次歌单')
        : '双击网页时混响只作用于现场声。点「选择文件」多选歌曲，可为本次歌单启用歌曲混响与频谱。';
      $('songHelp').textContent += ' 可同时选入同名 LRC。也可点「选歌词」为当前歌曲单选一份 LRC，多选时按文件名匹配。文件仅在本机读取。';
      if (keepPlaying) {
        list.children[index].setAttribute('aria-current', 'true');
        app.lyrics.select(tracks[index].lrc);
        render();
      } else if (tracks.length) choose(0, false);
      else { app.lyrics.select(''); render(); }
    }

    $('pickSongs').onclick = () => $('songFiles').click();
    // Some mobile file pickers hide .lrc when an audio MIME filter is present.
    $('pickLyrics').onclick = () => $('lyricFiles').click();
    function notice(message) {
      $('lyricNotice').textContent = message;
      $('lyricNotice').hidden = false;
    }
    let selection = 0;
    $('bindSong').onchange = $('lyricFiles').onchange = $('songFiles').onchange = async e => {
      const slot = e.target === $('bindSong') ? binding : null;
      const lyricsOnly = e.target === $('lyricFiles');
      const selected = tracks[index];
      const files = [...e.target.files];
      e.target.value = '';
      if (!files.length) return;
      const id = ++selection;
      const sidecars = files.filter(f => /\.lrc$/i.test(f.name));
      const songs = lyricsOnly ? [] : files.filter(f => !/\.lrc$/i.test(f.name));
      const texts = new Map();
      for (const file of sidecars) {
        try {
          const bytes = await file.arrayBuffer();
          const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : 'utf-8';
          let text = new TextDecoder(encoding).decode(bytes);
          if (text.includes('\uFFFD')) text = new TextDecoder('gb18030').decode(bytes);
          if (KOB.parseLRC(text).length) texts.set(key(file.name), text);
        }
        catch { /* A missing sidecar must not prevent audio playback. */ }
      }
      if (selection !== id) return;
      if (!songs.length) {
        if (!texts.size) return notice('请选择带时间戳的 .lrc 歌词文件。');
        if (!tracks.length) return notice('请先选择歌曲，或同时选择音频和同名 LRC。');
        let matched = 0;
        for (const track of tracks) {
          const text = lyricsOnly && files.length === 1
            ? (track === selected ? texts.values().next().value : null)
            : texts.get(key(track.name)) || texts.get(normalize(track.slot || ''));
          if (text) { track.lrc = text; matched++; }
        }
        app.lyrics.select(tracks[index]?.lrc);
        notice(matched ? '已为 ' + matched + ' 首歌曲匹配歌词' : '未匹配，请检查歌曲与歌词是否同名。');
        return;
      }
      if (catalog.length) {
        const previous = tracks[index];
        for (const file of songs) {
          const name = slot || match(file.name);
          const existing = tracks.find(t => name ? t.slot === name : key(t.name) === key(file.name));
          const lrc = texts.get(key(file.name)) || texts.get(normalize(name || ''));
          if (existing) {
            if (lrc) existing.lrc = lrc;
          } else tracks.push({ name: file.name, slot: name, file, lrc });
        }
        const rank = t => t.slot ? catalog.indexOf(t.slot) : catalog.length;
        tracks.sort((a,b) => rank(a) - rank(b));
        if (previous) index = tracks.indexOf(previous);
        enhanced = true;
        problem = '';
        library(!!previous);
        if (slot) choose(tracks.findIndex(t => t.slot === slot), true);
        notice('本机可播放 ' + tracks.length + ' 首 · 已配歌词 ' + tracks.filter(t => t.lrc).length + ' 首');
        panel.scrollTop = 0;
        return;
      }
      original();
      const order = new Intl.Collator('zh-CN', { numeric: true });
      tracks = songs.sort((a, b) => order.compare(a.name, b.name)).map(file => ({
        name: file.name, file, lrc: texts.get(key(file.name)) || localLyrics.get(key(file.name)),
      }));
      enhanced = true;
      library();
      if (sidecars.length) notice('已匹配歌词 ' + tracks.filter(t => t.lrc).length + ' / ' + tracks.length + ' 首');
      panel.scrollTop = 0;
    };
    play.onclick = () => {
      if (audio.paused) start();
      else { request++; audio.pause(); }
    };
    $('songPrev').onclick = () => next(-1);
    $('songNext').onclick = () => next(1);
    $('songMode').onclick = e => {
      mode = (mode + 1) % modes.length;
      e.currentTarget.textContent = modes[mode];
      audio.loop = mode === 1;
    };
    audio.onended = () => { if (local && audio.ended) next(1); };
    audio.onerror = () => { if (audio.error) fail(); };
    audio.onplay = audio.onpause = render;
    audio.ontimeupdate = () => {
      if (panel.classList.contains('is-on')) { progress(); drawMeter(); }
    };
    audio.ondurationchange = audio.onloadedmetadata = progress;
    seek.oninput = () => { dragging = true; progress(); };
    seek.onpointerup = () => { dragging = false; };
    seek.onchange = () => {
      dragging = false;
      if (Number.isFinite(audio.duration)) audio.currentTime = Number(seek.value);
      progress();
    };
    seek.onpointercancel = seek.onblur = () => { dragging = false; progress(); };

    $('songOriginal').onclick = original;
    $('songMute').onclick = () => app.toggleSound();
    $('songReverb').onclick = e => {
      const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
      e.currentTarget.setAttribute('aria-pressed', String(on));
      KOBAudio.reverb(on);
    };
    for (const [key, name, value] of [['master', '总音量', KOB.params.volume], ['song', '歌曲', 0.85], ['crowd', '观众', 1], ['fx', '特效', 1]]) {
      const label = document.createElement('label'), input = document.createElement('input'), meter = document.createElement('span');
      input.type = 'range'; input.min = 0; input.max = 100; input.value = Math.round(value * 100);
      input.id = 'mix-' + key;
      input.setAttribute('aria-label', name);
      input.oninput = () => {
        meter.textContent = input.value;
        input.style.setProperty('--fill', input.value + '%');
        KOBAudio.setLevel(key, Number(input.value) / 100);
      };
      label.append(name, input, meter);
      $('songMix').append(label);
      input.oninput();
    }
    library();
    return {
      sound: render,
      open() {
        panel.scrollTop = 0;
        if (list.children[index]) list.scrollTop = list.children[index].offsetTop;
        render();
      },
    };
  };
})();
