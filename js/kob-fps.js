(window.KOB_FILES = window.KOB_FILES || {}).fps = '18';
(function () {
  'use strict';
  const KOB = window.KOB;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const eyeHeight = 1.65;

  KOB.isEditing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

  KOB.makeFPS = function (canvas, app, ui, terrain) {
    const walker = KOB.makeWalker(terrain), feet = walker.feet;
    let yaw, pitch;
    let view = -1, lens = 17;
    const keys = new Set();
    const stick = document.querySelector('#fpsStick'), knob = stick.querySelector('b');
    let pending = false, locked = false;
    let touch = false, stickId = null, lookId = null, lookX, lookY, side = 0, ahead = 0;
    let preferTouch = matchMedia('(pointer: coarse)').matches;
    function resetStick() {
      stickId = null;
      side = ahead = 0;
      knob.style.transform = '';
      stick.classList.remove('running');
    }
    function resetPad() {
      resetStick();
      lookId = null;
    }
    function turn(x, y) {
      yaw = (yaw - x) % (2 * Math.PI);
      pitch = clamp(pitch - y, -1.53, 1.53);
    }
    document.body.classList.toggle('touch-input', preferTouch);
    if (preferTouch) ui.setFPSLock(false);
    document.addEventListener('pointerdown', (e) => {
      if (locked) return;
      preferTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
      document.body.classList.toggle('touch-input', preferTouch);
    }, true);
    function steer(e) {
      const r = stick.getBoundingClientRect(), range = r.width * 0.35;
      const x = (e.clientX - r.left - r.width / 2) / range;
      const y = (e.clientY - r.top - r.height / 2) / range;
      const length = Math.hypot(x, y), k = 1 / Math.max(1, length);
      side = length > 0.12 && Math.abs(x) > 0.08 * length ? x * k : 0;
      ahead = length > 0.12 && Math.abs(y) > 0.08 * length ? -y * k : 0;
      stick.classList.toggle('running', length > 1.32);
      knob.style.transform = 'translate(' + side * range + 'px,' + -ahead * range + 'px)';
    }
    stick.addEventListener('pointerdown', e => {
      if (!touch || stickId !== null) return;
      e.preventDefault();
      stickId = e.pointerId;
      stick.setPointerCapture(stickId);
      steer(e);
    });
    canvas.addEventListener('pointerdown', e => {
      if (!touch || lookId !== null) return;
      e.preventDefault();
      lookId = e.pointerId; lookX = e.clientX; lookY = e.clientY;
      canvas.setPointerCapture(lookId);
    });
    document.addEventListener('pointermove', e => {
      if (e.pointerId === stickId) steer(e);
      if (e.pointerId === lookId) {
        const gain = 2.6 / Math.min(innerWidth, innerHeight);
        turn((e.clientX - lookX) * gain, (e.clientY - lookY) * gain);
        lookX = e.clientX; lookY = e.clientY;
      }
    });
    function endPointer(e) {
      if (e.pointerId === stickId) resetStick();
      if (e.pointerId === lookId) lookId = null;
    }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) document.addEventListener(type, endPointer);
    document.querySelector('#fpsJump').addEventListener('pointerdown', e => {
      if (touch) { e.preventDefault(); walker.jump(); }
    });
    document.querySelector('#fpsMenu').addEventListener('click', release);
    window.addEventListener('resize', resetPad);
    window.addEventListener('pagehide', release);
    // Elevated cameras have no floor at eye level. Keep their height, framing and
    // sightline without clamping them to the infield or dropping through the roof.
    function place(pos, tgt, focal = 17, index = -1) {
      keys.clear();
      resetPad();
      view = index;
      lens = focal;
      if (pos) {
        walker.reset(pos[0], pos[2], pos[1] - eyeHeight);
        const dx = tgt[0] - pos[0], dz = tgt[2] - pos[2];
        yaw = Math.atan2(-dx, -dz);
        pitch = clamp(Math.atan2(tgt[1] - pos[1], Math.hypot(dx, dz)), -1.53, 1.53);
      } else {
        walker.reset(55, 0);
        yaw = Math.PI / 2; pitch = 0.38;
      }
    }
    place();
    const ownsPointer = () => document.pointerLockElement === canvas;
    function setLocked(on, error) {
      pending = false;
      locked = on;
      if (!on) touch = false;
      document.body.classList.toggle('fps-touch', touch);
      resetPad();
      keys.clear();
      ui.setFPSLock(on, error);
    }
    function release() {
      setLocked(false);
      if (ownsPointer()) document.exitPointerLock();
    }
    function failed() {
      if (pending) setLocked(false, '鼠标锁定失败，请稍候再点画面重试');
    }
    function lock() {
      if (app.mode !== 'fps' || locked || pending || ownsPointer()) return;
      if (preferTouch) {
        touch = true;
        setLocked(true);
        return;
      }
      if (!canvas.requestPointerLock) {
        setLocked(false, '浏览器不支持鼠标锁定，请用桌面版 Chrome 打开');
        return;
      }
      pending = true;
      try {
        // Older browsers report failure only via pointerlockerror.
        canvas.requestPointerLock()?.catch(failed);
      } catch (_) { failed(); }
    }
    canvas.addEventListener('click', lock);
    document.addEventListener('pointerlockerror', failed);
    document.addEventListener('pointerlockchange', () => {
      if (ownsPointer()) {
        // A request may finish after a tab or mode change.
        if (!pending || app.mode !== 'fps' || document.hidden) release();
        else setLocked(true);
      } else if (locked && !touch) setLocked(false);
    });
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
    document.addEventListener('focusin', (e) => { if (KOB.isEditing(e.target)) keys.clear(); });
    document.addEventListener('mousemove', (e) => {
      if (!locked || !ownsPointer()) return;
      turn(e.movementX * 0.002, e.movementY * 0.002);
    });
    window.addEventListener('keydown', (e) => {
      if (!locked || (!touch && !ownsPointer())) return;
      if (e.key === 'Escape') { release(); return; }
      if (KOB.isEditing(e.target) || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) walker.jump();
      } else if (/^(Key[WASD]|ShiftLeft|ShiftRight)$/.test(e.code)) {
        e.preventDefault();
        if (!e.repeat) keys.add(e.code);
      }
    });
    window.addEventListener('keyup', (e) => keys.delete(e.code));

    function step(dt, camera, target) {
      dt = clamp(dt, 0, 0.1);
      let dx = 0, dz = 0;
      if (locked && (touch || ownsPointer()) && (keys.size || stickId !== null) && !KOB.isEditing(document.activeElement)) {
        const forward = ahead + keys.has('KeyW') - keys.has('KeyS');
        const right = side + keys.has('KeyD') - keys.has('KeyA');
        const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') || stick.classList.contains('running') ? 20 : 10.4;
        const stride = speed * dt / Math.max(1, Math.hypot(forward, right));
        const s = Math.sin(yaw), c = Math.cos(yaw);
        dx = (right * c - forward * s) * stride;
        dz = (-right * s - forward * c) * stride;
      }
      const elevated = walker.elevated;
      walker.move(dx, dz, dt);
      if (elevated !== walker.elevated) ui.setView(view);
      camera.position.set(feet.x, feet.y + eyeHeight, feet.z);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      // Give OrbitControls and the director a target on the current sightline.
      camera.getWorldDirection(target).multiplyScalar(35).add(camera.position);
    }
    return {
      lock, release, step, place,
      leave() { release(); walker.settle(); },
      get view() { return view; },
      get lens() { return lens; },
      get label() { return walker.elevated ? (app.VIEWS[view]?.cn || '当前视角') + ' · 定高' : '步行'; },
    };
  };
})();
