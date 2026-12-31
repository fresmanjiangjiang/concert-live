(window.KOB_FILES = window.KOB_FILES || {}).stage = '20';
(function () {
  'use strict';
  const KOB = window.KOB;
  // The imported stair strips have no treads and rise away from the stage.
  // Rebuild them in world metres, sharing the same geometry with the walker.
  KOB.prepareStage = function (THREE, nodes, components) {
    const unit = new THREE.BoxGeometry().toNonIndexed().attributes.position;
    const rails = [], edges = [];
    function box(out, x, y, z, w, h, d) {
      for (let i = 0; i < unit.count; i++) {
        out.push(x + unit.getX(i) * w, y + unit.getY(i) * h, z + unit.getZ(i) * d);
      }
    }
    function install(mesh, vertices) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      g.computeVertexNormals();
      mesh.geometry = g;
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(mesh.parent.matrixWorld).invert();
      mesh.updateMatrixWorld(true);
    }
    const openings = [], links = [];
    const bounds = mesh => new THREE.Box3().setFromObject(mesh, true);
    const ring = bounds(nodes.SM_Ring_Apron_Top), floor = bounds(nodes.SM_Floor_Base);
    const audience = bounds(nodes.AU_Block_Decks);
    for (const mesh of Object.values(nodes)) {
      if (!mesh.isMesh || !mesh.name.startsWith('SM_Stair_')) continue;
      const { min, max } = bounds(mesh);
      const axis = max.x - min.x < max.z - min.z ? 'x' : 'z';
      const cross = axis === 'x' ? 'z' : 'x';
      const sign = Math.sign(min[axis]), outer = Math.max(Math.abs(min[axis]), Math.abs(max[axis]));
      const width = max[cross] - min[cross], center = (min[cross] + max[cross]) / 2;
      const count = 15, run = (max[axis] - min[axis]) / count;
      const base = 0.724, top = 3.30;
      const steps = [], sideFlight = Math.abs(center) > 15;
      openings.push({ axis, cross, outer, center, width });
      function part(out, distance, offset, length, span, bottom, height) {
        const y = bottom + height / 2;
        if (axis === 'x') box(out, sign * distance, y, offset, length, height, span);
        else box(out, offset, y, sign * distance, span, height, length);
      }
      for (let i = 0; i < count; i++) {
        const y = base + (top - base) * (i + 1) / count;
        const front = outer - i * run;
        // Extend the landing over the gap at the rounded corners of the deck.
        const length = run + (i === count - 1 ? (sideFlight ? 1.65 : 0.30) : 0);
        part(steps, front - length / 2, center, length, width, 0, y);
        part(edges, front - 0.014, center, 0.028, width - 0.24, y, 0.006);
        for (const side of [-1, 1]) {
          const offset = center + side * (width / 2 - 0.06);
          part(rails, front - length / 2, offset, length, 0.12, y, 0.82);
          part(edges, front - length / 2, offset, length, 0.12, y + 0.82, 0.008);
        }
      }
      // Bridge both lips of the raised ring with three treads. The fourth
      // rise is the ring itself. Extend the last tread under curved corners.
      function connect(edge, direction, low, overlap) {
        const span = width - 0.24;
        for (let i = 3; i >= 1; i--) {
          const front = edge + direction * i * run;
          const depth = run + (i === 1 ? overlap : 0);
          const y = low + (ring.max.y - low) * (4 - i) / 4;
          part(links, front - direction * depth / 2, center, depth, span, low - 0.05, y - low + 0.05);
          part(edges, front - direction * 0.014, center, 0.028, span - 0.24, y, 0.006);
        }
      }
      connect(ring.max[axis], 1, top, sideFlight ? 1.9 : 0.02);
      if (!sideFlight) {
        // The rounded inner lip cuts into the last 0.5 m at the short ends.
        const inset = axis === 'z' ? 0.55 : 0;
        connect(floor.max[axis] - inset, -1, floor.max.y, inset + 0.02);
      }
      // Only the cleared aisles get a step from the pitch onto the audience deck.
      part(links, audience.max[axis] + 0.19, center, 0.42, 3.6, 0.29, 0.22);
      install(mesh, steps);
    }
    const access = new THREE.Mesh(undefined, nodes.SM_Ring_Apron_Top.material);
    access.name = 'SM_Stage_Access';
    nodes.SM_Ring_Apron_Top.parent.add(access);
    install(access, links);
    nodes[access.name] = access;
    // Split the four continuous crowd barriers at each flight of stairs.
    for (const side of [-1, 1]) {
      for (const z of [-27, 27]) box(rails, side * 34.2, 1, z, 0.32, 1.10, 32);
      for (const x of [-35, -12.5, 12.5, 35]) {
        box(rails, x, 1, side * 50.4, Math.abs(x) > 20 ? 22 : 7, 1.10, 0.32);
      }
    }
    install(nodes.AU_Block_Rails, rails);
    const trim = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ color: 0xffc478 }));
    trim.name = 'Stage_Step_Lights';
    nodes.AU_Block_Rails.parent.add(trim);
    install(trim, edges);

    // Remove whole chairs before crowd sampling. Keep a central aisle to
    // each stair and clear the entire landing, including the two side rails.
    const inAisle = p => openings.some(s => {
      const distance = Math.abs(p[s.axis]), offset = Math.abs(p[s.cross] - s.center);
      return distance >= s.outer - 3 && (offset < 1.9 || (distance < s.outer + 1.8 && offset < s.width / 2 + 0.5));
    });
    for (const mesh of Object.values(nodes)) {
      if (mesh.isMesh && /^AU_Block_(East|West|North|South)_[AB]$/.test(mesh.name)) {
        components(mesh, 0, inAisle);
      }
    }
  };
})();
