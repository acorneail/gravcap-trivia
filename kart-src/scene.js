// GravCap Grand Prix phone: the 3D first-person world (three.js). Look and props follow the approved mockup
// (gravcap-kart-mockup/scene3d.js): gravel-pit quarry, gold/cream curbs, GravCap gantries, gravel piles, dump truck, tanks.
import * as THREE from "three";
import { PTS, CUM, TOTAL_PX, S, HALF_PX, SHOULDER_PX, DIRT } from "../public/kart/track.js";

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const rr = (a, b) => a + (b - a) * rnd();
const FONT = '800 {s}px -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
const N = PTS.length;
// track helpers in metres: x = svgX*S, z = svgY*S
const P = PTS.map(([x, y]) => new THREE.Vector3(x * S, 0, y * S));
const TG = P.map((p, i) => P[(i + 1) % N].clone().sub(P[(i - 1 + N) % N]).normalize());
const LEFT = TG.map((t) => new THREE.Vector3(t.z, 0, -t.x)); // left of travel
const at = (i, off = 0) => { i = ((Math.round(i) % N) + N) % N; return { p: P[i].clone().addScaledVector(LEFT[i], off), tg: TG[i], l: LEFT[i] }; };
const idxAt = (f) => { const s = (((f % 1) + 1) % 1) * TOTAL_PX; let i = 0; while (i < N - 1 && CUM[i + 1] < s) i++; return i; };
const HW = HALF_PX * S, SW = SHOULDER_PX * S;

function noiseTex(base, specks, size = 256, repeat = 1) {
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d");
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < size * 14; i++) { g.fillStyle = specks[Math.floor(rnd() * specks.length)]; g.globalAlpha = rr(0.25, 0.8); g.beginPath(); g.arc(rnd() * size, rnd() * size, rr(0.6, 2.4), 0, 7); g.fill(); }
  g.globalAlpha = 1; const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function textTex(w, h, draw) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

export function createScene(canvas, myColor) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
  const scene = new THREE.Scene(); const FOG = new THREE.Color("#d9c59c"); scene.fog = new THREE.Fog(FOG, 35, 190);
  // sky dome + sun glow
  { const geo = new THREE.SphereGeometry(520, 32, 24), pos = geo.attributes.position, col = [];
    const top = new THREE.Color("#2d5d63"), mid = new THREE.Color("#8fb4b0"), hz = new THREE.Color("#e6d3a8");
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i) / 520, c = new THREE.Color(); if (y > 0.28) c.copy(mid).lerp(top, Math.min(1, (y - 0.28) / 0.5)); else if (y > 0) c.copy(hz).lerp(mid, Math.min(1, y / 0.28)); else c.copy(hz); col.push(c.r, c.g, c.b); }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false })); sky.position.set(80, 0, 50); scene.add(sky);
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTex(256, 256, (g, w, h) => { const gr = g.createRadialGradient(128, 128, 2, 128, 128, 126); gr.addColorStop(0, "rgba(255,244,214,1)"); gr.addColorStop(0.15, "rgba(255,230,170,0.7)"); gr.addColorStop(1, "rgba(255,220,150,0)"); g.fillStyle = gr; g.fillRect(0, 0, w, h); }), fog: false, depthWrite: false, transparent: true }));
    sun.scale.set(150, 150, 1); sun.position.set(220, 105, -380); scene.add(sun); }
  scene.add(new THREE.HemisphereLight("#cfe6e6", "#8a6e48", 0.95));
  const sunL = new THREE.DirectionalLight("#ffe2b0", 2.6); sunL.castShadow = true; sunL.shadow.mapSize.set(1024, 1024);
  Object.assign(sunL.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 }); sunL.shadow.bias = -0.0004; sunL.shadow.normalBias = 0.04;
  scene.add(sunL, sunL.target);

  // ground: dusty near the road, greener and hillier far away
  const cx = 725 * S, cz = 440 * S;
  { const gGeo = new THREE.PlaneGeometry(700, 700, 100, 100); gGeo.rotateX(-Math.PI / 2); const pos = gGeo.attributes.position, cols = [];
    const few = P.filter((_, i) => i % 6 === 0);
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i) + cx, z = pos.getZ(i) + cz; let d = 1e9; for (const q of few) d = Math.min(d, Math.hypot(q.x - x, q.z - z));
      const far = Math.min(1, Math.max(0, (d - 26) / 90)), bump = (Math.sin(x * 0.07) * Math.cos(z * 0.06) + Math.sin(x * 0.19 + z * 0.13) * 0.4) * (2.2 + far * 9);
      pos.setY(i, -0.15 + bump * far); const c = new THREE.Color("#9a8658").lerp(new THREE.Color("#5d7a4a"), Math.min(1, far * 1.2)).multiplyScalar(0.92 + rnd() * 0.12); cols.push(c.r, c.g, c.b); }
    gGeo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3)); gGeo.computeVertexNormals();
    const ground = new THREE.Mesh(gGeo, new THREE.MeshStandardMaterial({ map: noiseTex("#8c7b55", ["#a8946a", "#6e6040", "#b9a679", "#5c5a3a"], 256, 70), vertexColors: true, roughness: 1 }));
    ground.position.set(cx, 0, cz); ground.receiveShadow = true; scene.add(ground); }

  function ribbon(i0, i1, o0, o1, y, mat) { // closed-loop strip between sample indices i0..i1 (i1 may exceed N)
    const pos = [], uv = [], idx = []; let k = 0;
    for (let i = i0; i <= i1; i++, k++) { const a = at(i, o0).p, b = at(i, o1).p; pos.push(a.x, y, a.z, b.x, y, b.z); uv.push(0, k * 0.25, 1, k * 0.25); if (i < i1) { const j = k * 2; idx.push(j, j + 2, j + 1, j + 1, j + 2, j + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m); return m;
  }
  const dirtTex = noiseTex("#d9bb86", ["#ecd5a6", "#b89a66", "#9a7e52", "#f6e6c0"], 256, 1); dirtTex.repeat.set(2, 1);
  const asphTex = noiseTex("#3a3b41", ["#4a4b52", "#2a2b30", "#55565e"], 256, 1); asphTex.repeat.set(2, 1);
  const d0 = idxAt(DIRT[0]), d1 = idxAt(DIRT[1]);
  ribbon(0, N, -SW, SW, 0.005, new THREE.MeshStandardMaterial({ color: "#c9b088", roughness: 1 }));
  ribbon(d1, d0 + N, -HW, HW, 0.03, new THREE.MeshStandardMaterial({ map: asphTex, roughness: 0.85 }));
  ribbon(d0, d1, -HW, HW, 0.03, new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 1 }));
  for (const o of [-1.5, 1.5]) ribbon(d0, d1, o - 0.35, o + 0.35, 0.04, new THREE.MeshStandardMaterial({ color: "#8a6e48", roughness: 1, transparent: true, opacity: 0.5 }));
  // start / finish chequers
  { const tex = textTex(256, 32, (g) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? "#111" : "#f4efe2"; g.fillRect(i * 16, j * 16, 16, 16); } });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, 1.2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 })); const a = at(0); m.rotation.x = -Math.PI / 2; m.rotation.z = Math.atan2(-a.tg.x, -a.tg.z); m.position.set(a.p.x, 0.045, a.p.z); m.receiveShadow = true; scene.add(m); }
  // curbs (gold / cream) and centre dashes, instanced
  { const box = new THREE.BoxGeometry(0.7, 0.16, 1.7), dash = new THREE.BoxGeometry(0.28, 0.04, 1.5);
    const step = 1.6 / S, count = Math.floor(TOTAL_PX / step);
    const gold = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: "#f0a92c", roughness: 0.6 }), count + 2), cream = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: "#f4efe2", roughness: 0.6 }), count + 2);
    const dashes = new THREE.InstancedMesh(dash, new THREE.MeshStandardMaterial({ color: "#f0c14a", roughness: 0.7 }), count);
    const o = new THREE.Object3D(); let ng = 0, nc = 0, nd = 0;
    for (let k = 0; k < count; k++) { const f = (k * step) / TOTAL_PX, i = idxAt(f), a = at(i); const ang = Math.atan2(a.tg.x, a.tg.z);
      for (const s of [-1, 1]) { const q = at(i, s * (HW + 0.35)).p; o.position.set(q.x, 0.08, q.z); o.rotation.set(0, ang, 0); o.updateMatrix(); if (k % 2) gold.setMatrixAt(ng++, o.matrix); else cream.setMatrixAt(nc++, o.matrix); }
      const inDirt = f > DIRT[0] && f < DIRT[1]; if (k % 2 === 0 && !inDirt) { o.position.set(a.p.x, 0.07, a.p.z); o.updateMatrix(); dashes.setMatrixAt(nd++, o.matrix); } }
    gold.count = ng; cream.count = nc; dashes.count = nd; gold.castShadow = cream.castShadow = true; scene.add(gold, cream, dashes); }

  // scenery
  const rockMats = ["#c9ad7c", "#b8996a", "#a68a5e", "#d4bc90"].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
  function pile(x, z, r, h) { const g = new THREE.ConeGeometry(r, h, 9, 3), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + (rnd() - 0.5) * 0.28; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    g.computeVertexNormals(); const m = new THREE.Mesh(g, rockMats[Math.floor(rnd() * 4)]); m.position.set(x, h / 2 - 0.1, z); m.rotation.y = rnd() * 6; m.castShadow = m.receiveShadow = true; scene.add(m); }
  [[1080, 70], [1180, 55], [1288, 95], [1360, 180], [1368, 268], [520, 210], [640, 218], [900, 208], [1020, 200], [500, 36], [700, 30], [880, 34], [560, 400], [620, 360], [500, 450], [70, 470], [40, 830], [1000, 640], [1100, 660], [880, 650]]
    .forEach(([x, y]) => pile(x * S, y * S, rr(3.2, 5.2), rr(3, 4.8)));
  // terraced quarry walls all around the circuit
  const terraceCols = ["#d2b886", "#c0a272", "#a98a5c", "#8f7449", "#74603d"];
  for (const [x0, z0, x1, z1] of [[-30, -25, 190, -25], [190, -25, 190, 125], [190, 125, -30, 125], [-30, 125, -30, -25]]) {
    const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0), ox = (z1 - z0) / len, oz = -(x1 - x0) / len;
    for (let k = 0; k < 5; k++) { const h = (k + 1) * 4.2, w = 9; const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, len + 40), new THREE.MeshStandardMaterial({ color: terraceCols[k], roughness: 1, flatShading: true }));
      b.position.set((x0 + x1) / 2 + ox * k * w, h / 2 - 0.1, (z0 + z1) / 2 + oz * k * w); b.rotation.y = ang; b.receiveShadow = true; scene.add(b); } }
  // brewery tanks (infield) and the tap wall nod
  for (const [x, y] of [[800, 430], [880, 430]]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 9, 20), new THREE.MeshStandardMaterial({ color: "#c8d0d6", metalness: 0.7, roughness: 0.3 })); c.position.set(x * S, 4.5, y * S); c.castShadow = true; scene.add(c); }
  // dump truck
  { const g = new THREE.Group(), orange = new THREE.MeshStandardMaterial({ color: "#f26a1b", roughness: 0.5 }), dark = new THREE.MeshStandardMaterial({ color: "#1b1b1d", roughness: 0.9 });
    const mk = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    mk(new THREE.BoxGeometry(2.6, 0.5, 8), dark, 0, 1.5, 0); mk(new THREE.BoxGeometry(3, 1.7, 5), orange, 0, 2.6, 1.2).rotation.x = -0.14; mk(new THREE.ConeGeometry(1.45, 1.1, 8), rockMats[0], 0, 3.8, 1.3);
    mk(new THREE.BoxGeometry(2.7, 2.1, 2.2), orange, 0, 2.55, -3.1); mk(new THREE.BoxGeometry(2.5, 0.9, 0.12), new THREE.MeshStandardMaterial({ color: "#8fd0ee", roughness: 0.2, metalness: 0.4 }), 0, 3.0, -4.22);
    for (const [wx, wz] of [[-1.5, -3], [1.5, -3], [-1.55, 1.2], [1.55, 1.2], [-1.55, 3.2], [1.55, 3.2]]) mk(new THREE.CylinderGeometry(1.05, 1.05, 0.9, 16), dark, wx, 1.05, wz).rotation.z = Math.PI / 2;
    g.position.set(630 * S, 0, 520 * S); g.rotation.y = 0.9; scene.add(g); }
  // GravCap gantries
  function sign(label, sub, i, w, h, y) {
    const a = at(i), g = new THREE.Group();
    const tex = textTex(1024, 256, (c, W, Hh) => { const gr = c.createLinearGradient(0, 0, 0, Hh); gr.addColorStop(0, "#1e3a2a"); gr.addColorStop(1, "#13241a"); c.fillStyle = gr; c.fillRect(0, 0, W, Hh);
      c.strokeStyle = "#f0a92c"; c.lineWidth = 14; c.strokeRect(10, 10, W - 20, Hh - 20); c.fillStyle = "#f0a92c"; c.font = FONT.replace("{s}", 120); c.textAlign = "center"; c.fillText(label, W / 2, 150);
      c.fillStyle = "#f4efe2"; c.font = FONT.replace("{s}", 52); c.fillText(sub, W / 2, 222); });
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), dk = new THREE.MeshStandardMaterial({ color: "#13241a" });
    const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.3), [dk, dk, dk, dk, face, face]); board.position.y = y; board.castShadow = true; g.add(board);
    const pm = new THREE.MeshStandardMaterial({ color: "#d8d2c4", metalness: 0.4, roughness: 0.5 });
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, y + h / 2, 10), pm); p.position.set(s * (w / 2 - 0.3), (y + h / 2) / 2, 0); g.add(p); }
    g.position.copy(a.p); g.rotation.y = Math.atan2(-a.tg.x, -a.tg.z); scene.add(g);
  }
  sign("GRAVCAP", "START · FINISH", 0, 13, 3.1, 6.6);
  sign("GRAVCAP", "GRAVEL PIT HAIRPIN", d0, 13, 3.1, 6.6);
  sign("GRAVCAP", "BREWHOUSE BEND", idxAt(0.62), 13, 3.1, 6.6);
  // hairpin chevron boards on the outside
  const chev = new THREE.MeshStandardMaterial({ map: textTex(128, 128, (c, w, h) => { c.fillStyle = "#f0c14a"; c.fillRect(0, 0, w, h); c.fillStyle = "#16120a"; c.beginPath(); c.moveTo(78, 22); c.lineTo(36, 64); c.lineTo(78, 106); c.lineTo(94, 106); c.lineTo(52, 64); c.lineTo(94, 22); c.fill(); }) });
  for (let k = 0; k < 6; k++) { const i = d0 + Math.round(((d1 - d0) * (k + 1)) / 7), a = at(i, -(SW + 0.6)), side = at(i, SW + 0.6);
    for (const q of [a, side]) { const m = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 0.2), chev); m.position.set(q.p.x, 1.7, q.p.z); m.lookAt(q.p.x - q.tg.x, 1.7, q.p.z - q.tg.z); m.castShadow = true; scene.add(m); } }
  // ambient dust
  const dustTex = textTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, "rgba(236,214,172,0.85)"); gr.addColorStop(0.5, "rgba(226,200,156,0.35)"); gr.addColorStop(1, "rgba(220,195,150,0)"); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  for (let k = 0; k < 22; k++) { const a = at(d0 + rnd() * (d1 - d0), rr(-12, 12)); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, transparent: true, opacity: rr(0.15, 0.3), depthWrite: false })); s.position.set(a.p.x, rr(1.2, 5), a.p.z); s.scale.setScalar(rr(8, 18)); scene.add(s); }

  // ---- karts ----
  function nameTag(text, color) {
    const mat = new THREE.SpriteMaterial({ depthTest: false, transparent: true, sizeAttenuation: false }); const s = new THREE.Sprite(mat); s.scale.set(0.2, 0.0417, 1); s.renderOrder = 10;
    s.setText = (t) => { if (s._t === t) return; s._t = t; if (mat.map) mat.map.dispose(); mat.map = textTex(384, 80, (c, w) => { c.fillStyle = "rgba(10,16,12,0.88)"; c.beginPath(); c.roundRect(4, 8, w - 8, 64, 32); c.fill(); c.strokeStyle = color; c.lineWidth = 5; c.stroke();
      c.fillStyle = color; c.beginPath(); c.arc(40, 40, 14, 0, 7); c.fill(); c.fillStyle = "#f7f6f2"; c.font = FONT.replace("{s}", 34); c.textAlign = "left"; c.fillText(t, 68, 52); }); mat.needsUpdate = true; };
    s.setText(text); return s;
  }
  function kart(color, accent) {
    const g = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.15 }), acc = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.5 }), dk = new THREE.MeshStandardMaterial({ color: "#1a1a1c", roughness: 0.9 });
    const mk = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    mk(new THREE.BoxGeometry(1.15, 0.38, 2.1), body, 0, 0.5, 0); mk(new THREE.BoxGeometry(0.8, 0.3, 0.9), body, 0, 0.62, -0.95); mk(new THREE.BoxGeometry(1.3, 0.1, 0.5), acc, 0, 0.35, -1.18);
    mk(new THREE.BoxGeometry(1.3, 0.07, 0.42), acc, 0, 1.2, 0.96); for (const s of [-1, 1]) mk(new THREE.BoxGeometry(0.07, 0.5, 0.3), acc, s * 0.55, 0.95, 0.96);
    mk(new THREE.SphereGeometry(0.34, 14, 12), acc, 0, 1.05, 0.15); mk(new THREE.SphereGeometry(0.3, 14, 12), body, 0, 1.08, 0.15); mk(new THREE.BoxGeometry(0.48, 0.5, 0.4), acc, 0, 0.78, 0.35);
    for (const [x, z, r] of [[-0.68, -0.78, 0.3], [0.68, -0.78, 0.3], [-0.72, 0.78, 0.38], [0.72, 0.78, 0.38]]) mk(new THREE.CylinderGeometry(r, r, 0.34, 16), dk, x, r, z).rotation.z = Math.PI / 2;
    const tag = nameTag("", color); tag.position.set(0, 2.3, 0); g.add(tag); g.tag = tag; scene.add(g); return g;
  }

  // ---- camera + cockpit (player's colour) ----
  const camera = new THREE.PerspectiveCamera(66, 2, 0.1, 700); camera.rotation.order = "YXZ"; scene.add(camera);
  const cp = new THREE.Group(); camera.add(cp); let wheel;
  { const hoodG = new THREE.BoxGeometry(1.7, 0.3, 2.1), hp = hoodG.attributes.position;
    for (let i = 0; i < hp.count; i++) if (hp.getZ(i) < 0) { hp.setX(i, hp.getX(i) * 0.58); hp.setY(i, hp.getY(i) - 0.02); }
    hoodG.computeVertexNormals();
    const hood = new THREE.Mesh(hoodG, new THREE.MeshStandardMaterial({ color: myColor, roughness: 0.28, metalness: 0.18 })); hood.position.set(0, -0.66, -2.0); hood.rotation.x = -0.1; cp.add(hood);
    const goldM = new THREE.MeshStandardMaterial({ color: "#f0a92c", roughness: 0.4 });
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 2.1), goldM); stripe.position.set(0, -0.5, -2.0); stripe.rotation.x = -0.1; cp.add(stripe);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 0.4), goldM); nose.position.set(0, -0.74, -3.05); cp.add(nose);
    for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.34, 20), new THREE.MeshStandardMaterial({ color: "#1a1a1c", roughness: 0.9 })); w.rotation.z = Math.PI / 2; w.position.set(s * 1.05, -0.85, -2.8); cp.add(w); }
    const dash = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.22, 0.6), new THREE.MeshStandardMaterial({ color: "#0f1812", roughness: 0.6 })); dash.position.set(0, -0.78, -0.9); dash.rotation.x = 0.2; cp.add(dash);
    const wh = new THREE.Group();
    wh.add(new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.05, 14, 40), new THREE.MeshStandardMaterial({ color: "#1c1c1e", roughness: 0.6 })));
    const g2 = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.012, 8, 40), new THREE.MeshStandardMaterial({ color: "#f0a92c", roughness: 0.3, metalness: 0.5 })); g2.position.z = 0.05; wh.add(g2);
    const sm = new THREE.MeshStandardMaterial({ color: "#f0a92c", roughness: 0.35, metalness: 0.4 });
    for (const a of [Math.PI / 2, Math.PI * 1.05, Math.PI * 1.95]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.045, 0.045), sm); sp.position.set(Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0); sp.rotation.z = a; wh.add(sp); }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 20), new THREE.MeshStandardMaterial({ color: "#13241a", roughness: 0.4 })); hub.rotation.x = Math.PI / 2; hub.position.z = 0.02; wh.add(hub);
    for (const s of [-1, 1]) { const hand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), new THREE.MeshStandardMaterial({ color: "#f3c39a", roughness: 0.7 })); hand.scale.set(1.2, 1, 1); hand.position.set(s * 0.32, 0, 0.04); wh.add(hand); }
    const pivot = new THREE.Group(); pivot.position.set(0, -0.5, -0.9); pivot.rotation.x = -1.0; pivot.add(wh); cp.add(pivot); wheel = wh;
    const kl = new THREE.PointLight("#fff1d6", 6, 6); kl.position.set(0.2, 0.6, -0.3); cp.add(kl); }

  const others = new Map();
  function resize() { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 1 ? 82 : 66; camera.updateProjectionMatrix(); }
  addEventListener("resize", resize); resize();

  return {
    /** me: {x,y (svg px), h (rad), steer (-1..1), v}; cars: [{id,x,y,h,color,accent,label}] */
    render(me, cars) {
      const mx = me.x * S, mz = me.y * S, ry = Math.atan2(-Math.cos(me.h), -Math.sin(me.h));
      camera.position.set(mx, 1.28, mz); camera.rotation.set(-0.05, ry, -me.steer * 0.05);
      wheel.rotation.z = -me.steer * 1.2;
      sunL.position.set(mx + 55, 60, mz + 25); sunL.target.position.set(mx, 0, mz);
      const seen = new Set();
      for (const c of cars) { let k = others.get(c.id); if (!k) { k = kart(c.color, c.accent); others.set(c.id, k); }
        seen.add(c.id); k.visible = true; k.position.set(c.x * S, 0, c.y * S); k.rotation.y = Math.atan2(-Math.cos(c.h), -Math.sin(c.h)); k.tag.setText(c.label); }
      for (const [id, k] of others) if (!seen.has(id)) k.visible = false;
      renderer.render(scene, camera);
    },
    resize,
  };
}
