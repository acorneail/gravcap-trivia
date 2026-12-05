// GravCap 8-Ball phone: the 3D table (three.js). Table coordinates from public/felt/physics.js (x along, y across, metres) map to three.js as (x, 0, y).
// Two cameras: behind the cue ball looking down the aim line (your shot), or a high view of the whole table (watching, or waiting).
import * as THREE from "three";
import { L, W, R, POCKETS, POCKET_R, ballColor } from "../public/felt/physics.js";

function tex(w, h, draw) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
const ballTex = (n) => tex(256, 128, (g, w, h) => {
  const col = n === 0 ? "#f7f6f2" : ballColor(n);
  g.fillStyle = n > 8 || n === 0 ? "#f7f6f2" : col; g.fillRect(0, 0, w, h);
  if (n > 8) { g.fillStyle = col; g.fillRect(0, h * 0.27, w, h * 0.46); }
  if (n > 0) for (const u of [0.25, 0.75]) { g.fillStyle = "#f7f6f2"; g.beginPath(); g.arc(w * u, h / 2, h * 0.2, 0, 7); g.fill(); g.fillStyle = "#13241a"; g.font = `900 ${n > 9 ? 30 : 38}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), w * u, h / 2 + 2); }
});

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(); scene.background = new THREE.Color("#0f1a13"); scene.fog = new THREE.Fog("#0f1a13", 6, 13);
  const camera = new THREE.PerspectiveCamera(52, 1, 0.05, 20);
  scene.add(new THREE.HemisphereLight("#fff1d8", "#2a1c10", 1.15));
  const key = new THREE.DirectionalLight("#ffe8c4", 1.7); key.position.set(L / 2, 3, W / 2 + 0.6); scene.add(key);
  const lamp = new THREE.PointLight("#f0a92c", 0.7, 4); lamp.position.set(L / 2, 1.1, W / 2); scene.add(lamp);

  // room floor + table
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ color: "#1a120c", roughness: 1 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.78; scene.add(floor);
  const feltTex = tex(256, 256, (g, w, h) => { g.fillStyle = "#0f5a3b"; g.fillRect(0, 0, w, h); for (let i = 0; i < 5000; i++) { g.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,.035)" : "rgba(0,0,0,.05)"; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); } });
  const felt = new THREE.Mesh(new THREE.PlaneGeometry(L, W), new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.95 })); felt.rotation.x = -Math.PI / 2; felt.position.set(L / 2, 0, W / 2); scene.add(felt);
  const wood = new THREE.MeshStandardMaterial({ color: "#5a3a22", roughness: 0.55 }), cush = new THREE.MeshStandardMaterial({ color: "#0c4a31", roughness: 0.9 });
  const box = (x, y, z, sx, sy, sz, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); b.position.set(x, y, z); scene.add(b); return b; };
  const RW = 0.11, CH = 0.045;
  box(L / 2, CH / 2, -RW / 2 - 0.0, L + 2 * RW, CH + 0.02, RW, wood); box(L / 2, CH / 2, W + RW / 2, L + 2 * RW, CH + 0.02, RW, wood);
  box(-RW / 2, CH / 2, W / 2, RW, CH + 0.02, W, wood); box(L + RW / 2, CH / 2, W / 2, RW, CH + 0.02, W, wood);
  box(L / 2, CH / 2 - 0.008, -0.012, L, CH, 0.024, cush); box(L / 2, CH / 2 - 0.008, W + 0.012, L, CH, 0.024, cush); box(-0.012, CH / 2 - 0.008, W / 2, 0.024, CH, W, cush); box(L + 0.012, CH / 2 - 0.008, W / 2, 0.024, CH, W, cush);
  box(L / 2, -0.37, W / 2, L + 0.3, 0.7, W + 0.3, new THREE.MeshStandardMaterial({ color: "#2a1a10", roughness: 0.8 }));
  POCKETS.forEach(([px, py], i) => { const c = new THREE.Mesh(new THREE.CircleGeometry(POCKET_R[i] * 0.95, 24), new THREE.MeshBasicMaterial({ color: "#050505" })); c.rotation.x = -Math.PI / 2; c.position.set(Math.max(0.0, Math.min(L, px)), 0.003, Math.max(0, Math.min(W, py))); scene.add(c); });
  for (const f of [0.25, 0.5, 0.75]) for (const z of [-0.055, W + 0.055]) { const d = new THREE.Mesh(new THREE.CircleGeometry(0.008, 10), new THREE.MeshBasicMaterial({ color: "#f0a92c" })); d.rotation.x = -Math.PI / 2; d.position.set(L * f, CH + 0.012, z); scene.add(d); }

  // balls (0 = cue), with a soft shadow disc each
  const balls = new Map(), shadowMat = new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.35 });
  for (let n = 0; n <= 15; n++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(R, 28, 18), new THREE.MeshStandardMaterial({ map: ballTex(n), roughness: 0.28, metalness: 0.05 }));
    m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6); m.visible = false;
    const sh = new THREE.Mesh(new THREE.CircleGeometry(R * 1.15, 16), shadowMat); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.002; sh.visible = false;
    scene.add(m, sh); balls.set(n, { m, sh, x: 0, y: 0, init: false });
  }
  // aim line (a flat strip), the ghost ball and the object ball's path
  const strip = (color, opacity, w) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.002, w), new THREE.MeshBasicMaterial({ color, transparent: true, opacity })); m.visible = false; scene.add(m); return m; };
  const aimStrip = strip("#fae4b6", 0.85, 0.009), objStrip = strip("#f0a92c", 0.8, 0.009);
  const place = (m, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy); m.visible = len > 0.003; m.scale.x = Math.max(len, 0.0001); m.position.set((a[0] + b[0]) / 2, R * 0.55 + 0.004, (a[1] + b[1]) / 2); m.rotation.y = -Math.atan2(dy, dx); };
  const ghost = new THREE.Mesh(new THREE.RingGeometry(R * 0.9, R * 1.05, 32), new THREE.MeshBasicMaterial({ color: "#fae4b6", transparent: true, opacity: 0.9, side: THREE.DoubleSide })); ghost.rotation.x = -Math.PI / 2; ghost.visible = false; scene.add(ghost);
  const bihRing = new THREE.Mesh(new THREE.RingGeometry(R * 1.5, R * 1.8, 32), new THREE.MeshBasicMaterial({ color: "#f0a92c", transparent: true, opacity: 0.9, side: THREE.DoubleSide })); bihRing.rotation.x = -Math.PI / 2; bihRing.visible = false; scene.add(bihRing);
  const callRing = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.092, 32), new THREE.MeshBasicMaterial({ color: "#f0a92c", side: THREE.DoubleSide })); callRing.rotation.x = -Math.PI / 2; callRing.visible = false; scene.add(callRing);
  // the cue stick
  const cueG = new THREE.Group(), stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0115, 1.45, 14), new THREE.MeshStandardMaterial({ color: "#d9b985", roughness: 0.5 }));
  stick.rotation.z = Math.PI / 2; stick.position.x = -0.725 - 0.01; cueG.add(stick);
  const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0093, 0.0108, 0.5, 14), new THREE.MeshStandardMaterial({ color: "#2a1a10" })); wrap.rotation.z = Math.PI / 2; wrap.position.x = -1.05; cueG.add(wrap);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.014, 12), new THREE.MeshStandardMaterial({ color: "#6f9ac0" })); tip.rotation.z = Math.PI / 2; tip.position.x = -0.005; cueG.add(tip);
  cueG.visible = false; scene.add(cueG);

  let camMode = "over", camAng = 0, camPos = new THREE.Vector3(), camLook = new THREE.Vector3(L / 2, 0, W / 2), first = true, lastT = performance.now();
  function resize() { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function setBalls(list, cueOverride) {
    const seen = new Set();
    for (const b of list) {
      const e = balls.get(b.n); seen.add(b.n);
      let x = b.x, y = b.y; if (b.n === 0 && cueOverride) { x = cueOverride[0]; y = cueOverride[1]; }
      const vis = b.vis == null ? 1 : b.vis;
      if (e.init) { const dx = x - e.x, dy = y - e.y, d = Math.hypot(dx, dy); if (d > 1e-5 && d < 0.5) { const ax = new THREE.Vector3(dy, 0, -dx).normalize(); e.m.rotateOnWorldAxis(ax, d / R); } }
      e.x = x; e.y = y; e.init = true; e.m.position.set(x, R + 0.001, y); e.sh.position.set(x + 0.004, 0.003, y + 0.004);
      e.m.visible = vis > 0; e.sh.visible = vis > 0; e.m.scale.setScalar(0.4 + 0.6 * vis);
    }
    for (const [n, e] of balls) if (!seen.has(n)) { e.m.visible = false; e.sh.visible = false; e.init = false; }
  }
  // aim: angle (rad), the preview from physics.aimLine, pull 0..1 (how far the cue is drawn back), show = my shot
  function setAim(show, angle, line, pull, cue, bih) {
    cueG.visible = show && !!cue; aimStrip.visible = objStrip.visible = ghost.visible = false; bihRing.visible = !!(show && bih && cue);
    if (cue && bih) bihRing.position.set(cue[0], 0.004, cue[1]);
    if (!show || !cue) return;
    cueG.position.set(cue[0] - Math.cos(angle) * (pull * 0.3), R * 1.25 + 0.01, cue[1] - Math.sin(angle) * (pull * 0.3)); cueG.rotation.set(0, -angle, -0.045);
    if (line) {
      place(aimStrip, cue, line.end);
      if (line.ghost) { ghost.visible = true; ghost.position.set(line.ghost[0], R * 0.55 + 0.005, line.ghost[1]); const o = line.objFrom, a = line.after; place(objStrip, o, [o[0] + a[0] * 0.28, o[1] + a[1] * 0.28]); }
    }
  }
  function setCall(i) { if (i == null || i < 0) { callRing.visible = false; return; } callRing.visible = true; callRing.position.set(Math.max(0, Math.min(L, POCKETS[i][0])), 0.006, Math.max(0, Math.min(W, POCKETS[i][1]))); }
  function setView(mode, angle, cue) { camMode = mode; if (mode === "shoot") { camAng = angle; } camCue = cue; }
  let camCue = [L / 4, W / 2];
  function render() {
    const now = performance.now(), k = 1 - Math.exp(-Math.min(0.1, (now - lastT) / 1000) * 7); lastT = now;
    let tp, tl;
    if (camMode === "shoot") { const cx = camCue[0], cy = camCue[1], c = Math.cos(camAng), s = Math.sin(camAng); tp = new THREE.Vector3(cx - c * 0.9, 0.6, cy - s * 0.9); tl = new THREE.Vector3(cx + c * 0.62, 0.0, cy + s * 0.62); camera.up.set(0, 1, 0); }
    else { tp = new THREE.Vector3(L / 2 + 0.12, 4.3, W / 2); tl = new THREE.Vector3(L / 2 + 0.12, 0, W / 2); }
    if (first) { camPos.copy(tp); camLook.copy(tl); first = false; }
    const f = camMode === "shoot" ? Math.min(1, k * 2.2) : k; camPos.lerp(tp, f); camLook.lerp(tl, f);
    camera.position.copy(camPos); if (camMode === "over") camera.up.set(1, 0, 0); camera.lookAt(camLook); renderer.render(scene, camera);
  }
  // screen point -> table coordinates (the cloth plane), and table point -> screen
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -R);
  function unproject(cx, cy) { const r = canvas.getBoundingClientRect(), v = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); ray.setFromCamera(v, camera); const p = new THREE.Vector3(); return ray.ray.intersectPlane(plane, p) ? [p.x, p.z] : null; }
  function project(x, y) { const r = canvas.getBoundingClientRect(), v = new THREE.Vector3(x, R, y).project(camera); return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height]; }
  return { resize, setBalls, setAim, setCall, setView, render, unproject, project, renderer };
}
