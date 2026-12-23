/* Garden Layout Designer: 3D view of every layer of the layout being edited (view only; painting stays on the 2D
   grid). Loaded by app.js the first time the 3D button is pressed. three.js r187 from ../shared/vendor (MIT).
   One InstancedMesh per block type; draws only when something changes or the camera moves. */
import * as THREE from '../shared/vendor/three.min.js';

const SIZE = 96, HALF = SIZE / 2;

// How each block looks: [width, height, opts]. Default is a full block.
const SHAPE = {
  w: [1, 0.88, { opacity: 0.62 }],           // water
  g: [1, 1, { opacity: 0.32 }],              // glass
  f: [1, 0.94],                              // farmland
  s: [1, 0.5],                               // slab
  t: [1, 0.19],                              // trapdoor
  T: [0.16, 0.62, { glow: 1 }],              // torch
  l: [1, 1, { glow: 0.55 }], L: [1, 1, { glow: 0.45 }], j: [1, 1, { glow: 0.5 }],
  W: [0.72, 0.55, { plant: 1 }], C: [0.72, 0.4, { plant: 1 }], P: [0.72, 0.4, { plant: 1 }], N: [0.72, 0.45, { plant: 1 }],
  K: [0.26, 0.7, { plant: 1 }], M: [0.26, 0.7, { plant: 1 }],
  r: [0.86, 0.06, { opacity: 0.55 }],        // fruit spot marker
  c: [0.5, 0.55, { plant: 1 }],              // cocoa pod
  X: [0.875, 1],                             // cactus
  U: [0.36, 1, { plant: 1 }],                // sugar cane
  R: [0.42, 0.42, { plant: 1 }], B: [0.42, 0.42, { plant: 1 }],
  F: [0.6, 1.8, { plant: 1 }], E: [0.6, 1.8, { plant: 1 }],  // two blocks tall
  O: [0.6, 0.8, { plant: 1 }],
};

export function mount(host) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });   // throws without WebGL: app.js shows a message
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.innerHTML = '';
  host.appendChild(renderer.domElement);
  host.insertAdjacentHTML('beforeend',
    '<div class="gd-3d-help">Drag to turn · right-drag or Shift-drag to slide · scroll or pinch to zoom · north is the far side at the start</div>' +
    '<button class="btn small ghost gd-3d-reset" type="button">Reset view</button>' +
    '<div class="gd-3d-msg" hidden></div>');
  const msg = host.querySelector('.gd-3d-msg');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0e1016');
  scene.fog = new THREE.Fog('#0e1016', 240, 480);
  scene.add(new THREE.HemisphereLight('#dfe8ff', '#3a2f22', 1.6));
  const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
  sun.position.set(-40, 90, 60);
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 600);
  const target = new THREE.Vector3(0, 0, 0);
  const cam = { theta: 0, phi: 0.9, r: 165 };
  const startR = () => 165 / Math.min(1, camera.aspect || 1);   // step back on narrow screens so the whole plot fits
  function placeCamera() {
    cam.phi = Math.max(0.12, Math.min(1.52, cam.phi));
    cam.r = Math.max(6, Math.min(340, cam.r));
    camera.position.set(
      target.x + cam.r * Math.sin(cam.phi) * Math.sin(cam.theta),
      target.y + cam.r * Math.cos(cam.phi),
      target.z + cam.r * Math.sin(cam.phi) * Math.cos(cam.theta));
    camera.lookAt(target);
    render();
  }
  function resetView() { target.set(0, 0, 0); Object.assign(cam, { theta: 0, phi: 0.9, r: startR() }); placeCamera(); }
  host.querySelector('.gd-3d-reset').addEventListener('click', resetView);

  // ground plate with the 8-block grid the 2D view has
  const plate = new THREE.Mesh(new THREE.BoxGeometry(SIZE, 0.4, SIZE), new THREE.MeshLambertMaterial({ color: '#1a1e29' }));
  scene.add(plate);
  const grid = new THREE.GridHelper(SIZE, SIZE / 8, '#3a4258', '#2a3042');
  scene.add(grid);

  const unit = new THREE.BoxGeometry(1, 1, 1);
  unit.translate(0, 0.5, 0);   // origin at the bottom so heights grow up from the block's floor
  let meshes = [];
  const matCache = {};
  function material(code, color) {
    if (matCache[code]) return matCache[code];
    const o = (SHAPE[code] || [])[2] || {};
    const c = new THREE.Color(color);
    const m = new THREE.MeshLambertMaterial({ color: c });
    if (o.glow) { m.emissive = c.clone(); m.emissiveIntensity = o.glow; }
    if (o.opacity) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
    return (matCache[code] = m);
  }

  let lastKey = '';
  function update({ cells, blocks, layer, upTo }) {
    const layers = Object.keys(cells).map(Number).filter(k => cells[k].some(c => c !== '.' && c !== '_'));
    const key = layers.map(k => k + ':' + cells[k].join('')).join('|') + '#' + (upTo ? layer : '');
    if (key === lastKey) return render();
    lastKey = key;
    for (const m of meshes) { scene.remove(m); m.dispose(); }
    meshes = [];
    msg.hidden = layers.length > 0;
    msg.textContent = 'Nothing placed yet: paint on the 2D grid, or Start from a crop.';
    const low = layers.length ? Math.min(...layers) : 0;
    plate.position.y = low - 0.2; grid.position.y = low + 0.002;
    const byCode = {};
    for (const k of layers) {
      if (upTo && k > layer) continue;
      const row = cells[k];
      for (let i = 0; i < row.length; i++) {
        const c = row[i];
        if (c === '.' || c === '_' || !blocks[c]) continue;
        (byCode[c] = byCode[c] || []).push(i, k);
      }
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (const [code, list] of Object.entries(byCode)) {
      const [w, h] = SHAPE[code] || [1, 1];
      const n = list.length / 2;
      const mesh = new THREE.InstancedMesh(unit, material(code, blocks[code].color), n);
      for (let j = 0; j < n; j++) {
        const i = list[j * 2], y = list[j * 2 + 1];
        p.set((i % SIZE) - HALF + 0.5, y, Math.floor(i / SIZE) - HALF + 0.5);
        s.set(w, h, w);
        mesh.setMatrixAt(j, m4.compose(p, q, s));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.material.transparent) mesh.renderOrder = 1;
      scene.add(mesh);
      meshes.push(mesh);
    }
    render();
  }

  let queued = false;
  function render() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; renderer.render(scene, camera); });
  }
  function resize() {
    const w = host.clientWidth || 600, h = host.clientHeight || 600;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    placeCamera();
  }

  // ── orbit controls: one finger / left button turns, two fingers / right button / Shift slides, wheel or pinch zooms
  const el = renderer.domElement;
  const pts = new Map();
  let lastPinch = 0;
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button, shift: e.shiftKey }); lastPinch = 0; });
  const end = e => { pts.delete(e.pointerId); lastPinch = 0; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointermove', e => {
    const pt = pts.get(e.pointerId);
    if (!pt) return;
    const dx = e.clientX - pt.x, dy = e.clientY - pt.y;
    pt.x = e.clientX; pt.y = e.clientY;
    if (pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastPinch) cam.r *= lastPinch / d;
      lastPinch = d;
      pan(dx / 2, dy / 2);
    } else if (pt.b === 2 || pt.shift) pan(dx, dy);
    else { cam.theta -= dx * 0.008; cam.phi -= dy * 0.008; }
    placeCamera();
  });
  function pan(dx, dy) {
    const k = cam.r / 700;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
    const fwd = new THREE.Vector3(Math.sin(cam.theta), 0, Math.cos(cam.theta));
    target.addScaledVector(right, -dx * k).addScaledVector(fwd, -dy * k);
    target.x = Math.max(-HALF, Math.min(HALF, target.x));
    target.z = Math.max(-HALF, Math.min(HALF, target.z));
  }
  el.addEventListener('wheel', e => { e.preventDefault(); cam.r *= Math.exp(e.deltaY * 0.0012); placeCamera(); }, { passive: false });

  resize();
  resetView();
  return { update, resize, renderer };
}
