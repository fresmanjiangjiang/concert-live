(window.KOB_FILES = window.KOB_FILES || {}).terrain = '20';
(function () {
  'use strict';
  const KOB = window.KOB;

  // Static world-space surfaces, indexed once. A tread occupies the entire
  // column underneath it, including where the GLB only draws an open shell.
  KOB.makeTerrain = function (THREE, meshes, performer) {
    const cells = new Map();
    const cell = x => Math.floor(x / 2);
    const key = (i, j) => i * 1024 + j;
    const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
    function put(face, x0, z0, x1, z1) {
      for (let i = cell(x0); i <= cell(x1); i++) {
        for (let j = cell(z0); j <= cell(z1); j++) {
          const id = key(i, j);
          if (!cells.has(id)) cells.set(id, []);
          cells.get(id).push(face);
        }
      }
    }
    function triangle(seat, stair) {
      const bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z;
      const det = bx * cz - bz * cx;
      if (det >= -1e-7) return; // only upward-facing triangles in Y-up space
      put({
        x: a.x, z: a.z, y: a.y, by: b.y - a.y, cy: c.y - a.y, seat, stair,
        ux: cz / det, uz: -cx / det, vx: -bz / det, vz: bx / det,
      }, Math.min(a.x, b.x, c.x), Math.min(a.z, b.z, c.z),
      Math.max(a.x, b.x, c.x), Math.max(a.z, b.z, c.z));
    }
    for (const mesh of meshes) {
      const name = mesh.name;
      if (/^(TW_Tower_|BS_Plinth_|TH_Throne|SM_Box_Shell)/.test(name)) {
        const { min, max } = new THREE.Box3().setFromObject(mesh, true);
        barrier(min, max);
        continue;
      }
      if (name === 'SM_Col_Steel' || name === 'SM_Col_Rings') {
        // Each mesh contains four disconnected support columns.
        const bounds = Array.from({ length: 4 }, () => new THREE.Box3());
        const pa = mesh.geometry.attributes.position;
        for (let i = 0; i < pa.count; i++) {
          a.fromBufferAttribute(pa, i).applyMatrix4(mesh.matrixWorld);
          bounds[(a.x > 0 ? 1 : 0) + (a.z > 0 ? 2 : 0)].expandByPoint(a);
        }
        for (const box of bounds) if (!box.isEmpty()) barrier(box.min, box.max);
        continue;
      }
      if (name === 'AU_Block_Rails') {
        const pa = mesh.geometry.attributes.position;
        // prepareStage emits one non-indexed box (12 triangles) per rail section.
        for (let start = 0; start < pa.count; start += 36) {
          const box = new THREE.Box3();
          for (let i = start; i < start + 36; i++) box.expandByPoint(a.fromBufferAttribute(pa, i).applyMatrix4(mesh.matrixWorld));
          box.min.y = 0;
          box.max.y += 1.5; // continuous side guard even during a jump
          barrier(box.min, box.max);
        }
        continue;
      }
      const stair = name.startsWith('SM_Stair_') || name === 'SM_Stage_Access';
      if (!stair && !/^(BW_Bowl_(Tiers003$|Gangways|Seats_|Detail_Coping)|AU_Block_Decks|SM_(Deck_TopCap|Deck_Lawn|Floor_Base|Ring_Apron_Top)|FL_Pitch)/.test(name)) continue;
      const g = mesh.geometry, pos = g.attributes.position, idx = g.index;
      const seat = name.startsWith('BW_Bowl_Seats_');
      const read = (v, i) => v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      for (let i = 0, n = idx ? idx.count : pos.count; i < n; i += 3) {
        read(a, i); read(b, i + 1); read(c, i + 2);
        triangle(seat, stair);
      }
    }

    function barrier(min, max) {
      put({ min, max }, min.x - 0.24, min.z - 0.24, max.x + 0.24, max.z + 0.24);
    }
    function blocked(x, z, feetY) {
      const faces = cells.get(key(cell(x), cell(z)));
      if (!faces) return false;
      for (const { min, max } of faces) {
        if (min && feetY < max.y && feetY + 1.82 > min.y &&
          x > min.x - 0.24 && x < max.x + 0.24 && z > min.z - 0.24 && z < max.z + 0.24) return true;
      }
      return false;
    }

    function surface(x, z, contact) {
      // FL_Apron, FL_Track and FL_Infield are coplanar at Y=0.30.
      let y = (x / 66) ** 2 + (z / 110) ** 2 < 1 ? 0.30 : -Infinity;
      const faces = cells.get(key(cell(x), cell(z)));
      let seat = -Infinity;
      if (faces) for (const f of faces) {
        if (f.min) continue;
        const dx = x - f.x, dz = z - f.z;
        const u = dx * f.ux + dz * f.uz, v = dx * f.vx + dz * f.vz;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001) {
          const top = f.y + u * f.by + v * f.cy;
          if (f.stair) contact.stair = true;
          if (f.seat) seat = Math.max(seat, top);
          else y = Math.max(y, top);
        }
      }
      // Seats stand ~34 cm above the tread. They support the feet but do not
      // count as an extra row when deciding whether a jump has cleared a riser.
      contact.tread = Math.max(contact.tread, y);
      return Number.isFinite(y) ? Math.max(y, seat) : -Infinity;
    }

    // Sample a 24 cm radius at the feet. A missing surface at the outer edge
    // blocks the entire footprint instead of dropping the player behind the bowl.
    const rim = Array.from({ length: 8 }, (_, i) => [0.24 * Math.cos(i * Math.PI / 4), 0.24 * Math.sin(i * Math.PI / 4)]);
    function groundHeight(x, z, contact = {}) {
      contact.tread = -Infinity;
      contact.stair = false;
      let y = surface(x, z, contact);
      if (!Number.isFinite(y)) return Infinity;
      for (const [dx, dz] of rim) {
        const h = surface(x + dx, z + dz, contact);
        if (!Number.isFinite(h)) return Infinity;
        y = Math.max(y, h);
      }
      return y;
    }
    function approachesPerformer(feet, x, z) {
      if (!performer?.visible || feet.y > performer.pos.y + 2.2) return false;
      const p = performer.pos;
      const distance = (x - p.x) ** 2 + (z - p.z) ** 2;
      return distance < 0.95 ** 2 && distance < (feet.x - p.x) ** 2 + (feet.z - p.z) ** 2;
    }
    return { groundHeight, blocked, approachesPerformer };
  };

  KOB.makeWalker = function (terrain) {
    const feet = { x: 0, y: 0, z: 0 };
    const contact = {};
    let floor, tread, plane, exterior, velocity, grounded, climbed, launch, onStair;
    const gravity = 30;
    const outside = (x, z) => (x / 165) ** 2 + (z / 185) ** 2 > 1;
    function settle() {
      feet.y = floor;
      velocity = 0;
      grounded = true;
      climbed = false;
      launch = floor;
    }
    function reset(x, z, height) {
      let ground = terrain.groundHeight(x, z, contact);
      exterior = outside(x, z);
      if ((!Number.isFinite(ground) && !exterior && !(height > 75)) ||
          terrain.blocked(x, z, Math.max(ground, height ?? ground))) {
        // A free camera may have been inside the hollow stadium shell.
        x = 55; z = 0; height = null;
        ground = terrain.groundHeight(x, z, contact);
      }
      feet.x = x; feet.z = z;
      plane = height != null && (!Number.isFinite(ground) || height > ground + 0.01) ? height : -Infinity;
      floor = Number.isFinite(ground) ? Math.max(plane, ground) : plane;
      tread = Math.max(plane, contact.tread);
      onStair = contact.stair;
      settle();
    }
    function jump() {
      if (!grounded) return;
      grounded = false;
      launch = floor;
      // The front coping rises 1.48 m and the upper tier joint is ~2 m.
      const peak = onStair ? 0.86 : floor > 32 ? 2.25 : (floor < 1 || floor > 18) ? 1.72 : 1.20;
      velocity = Math.sqrt(2 * gravity * peak);
    }
    function attempt(dx, dz) {
      const x = feet.x + dx, z = feet.z + dz;
      if (terrain.blocked(x, z, feet.y) || terrain.approachesPerformer(feet, x, z)) return false;
      if (plane > 75 || exterior) {
        if (plane <= 75 && !outside(x, z)) return false;
        feet.x = x; feet.z = z;
        return true;
      }
      const ground = terrain.groundHeight(x, z, contact);
      if (!Number.isFinite(ground)) return false;
      const next = Math.max(plane, ground), row = Math.max(plane, contact.tread);
      const rise = row - tread;
      // Ordinary steps clear this limit. Higher bowl rows still require a jump.
      const riser = rise > 0.32;
      if (riser && (grounded || climbed)) return false;
      if (next > feet.y + (grounded ? 0.39 : 0.001)) return false;
      if (floor - next > 2.55 || (!grounded && launch - next > 2.55)) return false;
      if (riser) climbed = true;
      if (ground >= plane) plane = -Infinity;
      feet.x = x; feet.z = z;
      onStair = contact.stair;
      tread = row;
      floor = next;
      if (grounded) {
        if (feet.y - floor > 0.39) { grounded = false; launch = feet.y; }
        else feet.y = floor;
      }
      return true;
    }
    function slide(dx, dz) {
      if (attempt(dx, 0) || attempt(0, dz)) return;
      // Near a curved riser both world axes may point into the wall. Project
      // onto successively steeper tangents, keeping only forward progress.
      const sx = Math.sign(dx), sz = Math.sign(dz);
      for (const slope of [0.125, 0.35, 0.65, 1]) {
        const alongZ = (Math.abs(dz) - slope * Math.abs(dx)) / (1 + slope * slope);
        const alongX = (Math.abs(dx) - slope * Math.abs(dz)) / (1 + slope * slope);
        if (alongZ > 0 && attempt(-sx * slope * alongZ, sz * alongZ)) return;
        if (alongX > 0 && attempt(sx * alongX, -sz * slope * alongX)) return;
      }
    }
    function move(dx, dz, dt) {
      // Substeps stay below half the body radius even on a long sprint frame.
      const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.10), Math.ceil(dt * 120));
      const delta = dt / count;
      // Ignore floating point residue at cardinal yaw angles when sliding.
      dx = Math.abs(dx) < 1e-9 ? 0 : dx / count;
      dz = Math.abs(dz) < 1e-9 ? 0 : dz / count;
      for (let i = 0; i < count; i++) {
        if (!grounded) {
          const y = feet.y + velocity * delta - 0.5 * gravity * delta * delta;
          if (terrain.blocked(feet.x, feet.z, y)) {
            if (velocity > 0) velocity = 0;
            else { floor = feet.y; settle(); }
          } else feet.y = y;
          velocity -= gravity * delta;
          if (velocity <= 0 && feet.y <= floor) settle();
        }
        if ((dx || dz) && !attempt(dx, dz) && dx && dz) slide(dx, dz);
      }
    }
    return { feet, reset, jump, move, settle, get elevated() { return Number.isFinite(plane); } };
  };
})();
