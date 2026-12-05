// GravCap Lanes phone: the first-person 3D lane (three.js). Look and props follow the approved mockup
// (gravcap-bowling-mockup/scene3d.js): wood lane with arrows and dots, gutters, GravCap back-wall sign, barrels, warm spots.
// Lane coordinates from public/bowl/lane.js (x across, z down the lane) map to three.js as (x, y, -z).
import * as THREE from "three";
import { PINS, HEAD_Z, LANE_HW, ALL_PINS } from "../public/bowl/lane.js";

let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const rr = (a, b) => a + (b - a) * rnd();
const START_Z = 3.3; // where the ball waits on screen; the first metres of a roll are squeezed so the ball starts in view
export const showZ = (z) => (z >= HEAD_Z ? z : START_Z + ((Math.max(0.15, z) - 0.15) * (HEAD_Z - START_Z)) / (HEAD_Z - 0.15));

function noiseTex(base, specks, size = 256, rx = 1, ry = 1) {
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d");
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < size * 16; i++) { g.fillStyle = specks[Math.floor(rnd() * specks.length)]; g.globalAlpha = rr(0.2, 0.7); g.fillRect(rnd() * size, rnd() * size, rr(0.6, 2.8), rr(0.6, 2.8)); }
  g.globalAlpha = 1; const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function textTex(w, h, draw) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

export function createScene(canvas, myColor) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.28;
  const scene = new THREE.Scene(); scene.background = new THREE.Color("#1a1410"); scene.fog = new THREE.Fog("#1a1410", 22, 42);

  const woodTex = textTex(256, 1024, (g, w, h) => {
    const planks = 8, pw = w / planks, tones = ["#c4a06a", "#b8925c", "#d0ac78", "#a88250", "#c8a870"];
    for (let i = 0; i < planks; i++) {
      g.fillStyle = tones[i % tones.length]; g.fillRect(i * pw, 0, pw, h); g.fillStyle = "rgba(80,50,20,0.28)"; g.fillRect((i + 1) * pw - 1.5, 0, 2, h);
      for (let y = 0; y < h; y += 3) { g.globalAlpha = 0.08 + rnd() * 0.1; g.fillStyle = rnd() > 0.5 ? "#8a5a28" : "#e8d0a0"; g.fillRect(i * pw + rnd() * (pw - 2), y, rr(4, pw - 4), 1.4); }
      g.globalAlpha = 1;
    }
    const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, "rgba(255,230,180,0)"); gr.addColorStop(0.5, "rgba(255,236,200,0.18)"); gr.addColorStop(1, "rgba(255,230,180,0)"); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping; woodTex.repeat.set(1, 2);
  const gutterTex = noiseTex("#161412", ["#2a2420", "#0c0b0a", "#3a322c"], 128, 2, 8);
  const wallTex = noiseTex("#1f3a2a", ["#163022", "#284a36", "#13241a"], 256, 2, 2);

  // lighting
  scene.add(new THREE.HemisphereLight("#e8dcc0", "#3a2a18", 0.7));
  const key = new THREE.DirectionalLight("#ffe6c0", 1.6); key.position.set(3, 10, 4); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 8, bottom: -4, near: 1, far: 40 }); key.shadow.bias = -0.0004; scene.add(key);
  for (const z of [2, -2, -7, -12, -17]) { const sp = new THREE.SpotLight("#fff1d0", 3.2, 14, Math.PI / 5, 0.5, 1); sp.position.set(0, 5.2, z); sp.target.position.set(0, 0, z - 1.5); scene.add(sp, sp.target); }
  const pinLight = new THREE.SpotLight("#fff7e6", 6, 16, Math.PI / 7, 0.35, 1); pinLight.position.set(0, 6, -14); pinLight.target.position.set(0, 0.2, -18.3); pinLight.castShadow = true; scene.add(pinLight, pinLight.target);

  // alley
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(28, 50), new THREE.MeshStandardMaterial({ color: "#2a241c", roughness: 0.9, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, -0.12, -10); floor.receiveShadow = true; scene.add(floor);
  const approach = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.04, 4.2), new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.45, metalness: 0.05 }));
  approach.position.set(0, 0, 2.1); approach.receiveShadow = true; scene.add(approach);
  const LANE_W = LANE_HW * 2, LANE_L = 18.4;
  const lane = new THREE.Mesh(new THREE.BoxGeometry(LANE_W, 0.05, LANE_L), new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.32, metalness: 0.08 }));
  lane.position.set(0, 0, -LANE_L / 2); lane.receiveShadow = true; scene.add(lane);
  const gutterMat = new THREE.MeshStandardMaterial({ map: gutterTex, color: "#1a1816", roughness: 0.85, metalness: 0.15 });
  for (const s of [-1, 1]) { const gt = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, LANE_L + 0.4, 16, 1, false, 0, Math.PI), gutterMat); gt.rotation.z = (s * Math.PI) / 2; gt.rotation.y = Math.PI / 2; gt.position.set(s * (LANE_W / 2 + 0.12), -0.02, -LANE_L / 2); gt.receiveShadow = true; scene.add(gt); }
  const foul = new THREE.Mesh(new THREE.BoxGeometry(LANE_W + 0.08, 0.012, 0.04), new THREE.MeshStandardMaterial({ color: "#f7f6f2", roughness: 0.5 })); foul.position.set(0, 0.032, 0); scene.add(foul);
  const decal = new THREE.MeshStandardMaterial({ color: "#6a4a28", roughness: 0.6, side: THREE.DoubleSide });
  for (const x of [-0.42, -0.28, -0.14, 0, 0.14, 0.28, 0.42]) { const sh = new THREE.Shape(); sh.moveTo(0, 0.09); sh.lineTo(-0.055, -0.07); sh.lineTo(0.055, -0.07); sh.closePath(); const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), decal); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.032, -4.5); scene.add(m); }
  const dotMat = new THREE.MeshStandardMaterial({ color: "#5a3a1e", roughness: 0.6 });
  const dot = (x, z, r = 0.028) => { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 16), dotMat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.031, z); scene.add(m); };
  [-0.28, 0, 0.28].forEach((x) => dot(x, -2.1)); [-0.14, 0, 0.14].forEach((x) => dot(x, -8.2)); dot(0, -13.4, 0.024);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 1.4), new THREE.MeshStandardMaterial({ color: "#8a6a40", roughness: 0.5 })); deck.position.set(0, 0, -18.9); deck.receiveShadow = true; scene.add(deck);
  const pit = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.1, 0.8), new THREE.MeshStandardMaterial({ color: "#0c0b0a", roughness: 0.9 })); pit.position.set(0, 0.45, -19.95); scene.add(pit);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85, color: "#1f3a2a" });
  const barrelMat = new THREE.MeshStandardMaterial({ color: "#6b4428", roughness: 0.7 }), hoopMat = new THREE.MeshStandardMaterial({ color: "#c4a468", roughness: 0.4, metalness: 0.4 });
  for (const s of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 28), wallMat); wall.position.set(s * 3.2, 2.9, -10); scene.add(wall);
    for (const z of [-3, -9, -15]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.7, 16), barrelMat); b.position.set(s * 2.15, 0.35, z); b.castShadow = true; scene.add(b);
      for (const y of [0.2, 0.5]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.02, 8, 20), hoopMat); h.rotation.x = Math.PI / 2; h.position.set(s * 2.15, y, z); scene.add(h); } }
  }
  const ceil = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 32), new THREE.MeshStandardMaterial({ color: "#163022", roughness: 0.9 })); ceil.position.set(0, 6.1, -10); scene.add(ceil);
  const fixMat = new THREE.MeshStandardMaterial({ color: "#c4a468", roughness: 0.4, metalness: 0.5, emissive: "#fae4b6", emissiveIntensity: 0.35 });
  for (const z of [2, -2, -7, -12, -17]) { const f = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.35), fixMat); f.position.set(0, 5.85, z); scene.add(f); }
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(6.4, 6, 0.2), wallMat); backWall.position.set(0, 2.9, -20.4); scene.add(backWall);
  const signTex = textTex(1024, 256, (g, w, h) => { g.fillStyle = "#13241a"; g.fillRect(0, 0, w, h); g.strokeStyle = "#f0a92c"; g.lineWidth = 14; g.strokeRect(18, 18, w - 36, h - 36); g.fillStyle = "#f0a92c"; g.font = '800 110px -apple-system, "Segoe UI", Roboto, Arial, sans-serif'; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("GRAVCAP  LANES", w / 2, h / 2 + 6); });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.15), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.5, metalness: 0.1 })); sign.position.set(0, 3.4, -20.28); scene.add(sign);
  for (const s of [-1, 1]) { const mask = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 2.2), new THREE.MeshStandardMaterial({ color: "#13241a", roughness: 0.8 })); mask.position.set(s * 1.15, 0.8, -19.2); scene.add(mask); }

  // pins
  const pinGeo = new THREE.LatheGeometry([[0, 0], [0.025, 0], [0.035, 0.012], [0.048, 0.055], [0.062, 0.11], [0.058, 0.155], [0.036, 0.21], [0.022, 0.25], [0.024, 0.295], [0.036, 0.335], [0.032, 0.365], [0.016, 0.38], [0, 0.382]].map(([a, b]) => new THREE.Vector2(a, b)), 24);
  const pinMat = new THREE.MeshStandardMaterial({ color: "#f4f0e8", roughness: 0.35, metalness: 0.05 }), stripeMat = new THREE.MeshStandardMaterial({ color: "#c43a2a", roughness: 0.5 });
  const stripeGeo = new THREE.TorusGeometry(0.025, 0.004, 8, 24);
  const pins = PINS.map(([x, z]) => {
    const grp = new THREE.Group(), body = new THREE.Mesh(pinGeo, pinMat); body.castShadow = true; body.receiveShadow = true; grp.add(body);
    for (const y of [0.255, 0.238]) { const s = new THREE.Mesh(stripeGeo, stripeMat); s.position.y = y; s.rotation.x = Math.PI / 2; grp.add(s); }
    grp.position.set(x, 0.025, -z); scene.add(grp); return grp;
  });

  // the player's ball: dark with a gold swirl and a ring in their colour
  const BR = 0.108, ball = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(BR, 48, 32), new THREE.MeshStandardMaterial({ color: "#1c1a1d", roughness: 0.22, metalness: 0.25 })); body.castShadow = true; ball.add(body);
  const spinGrp = new THREE.Group(); ball.add(spinGrp);
  const swirl = new THREE.Mesh(new THREE.TorusGeometry(BR * 0.72, 0.012, 8, 40), new THREE.MeshStandardMaterial({ color: "#f0a92c", roughness: 0.3, metalness: 0.55 })); swirl.rotation.set(0.7, 0.5, 0); spinGrp.add(swirl);
  const holeMat = new THREE.MeshStandardMaterial({ color: "#050505", roughness: 1 });
  for (const [ax, ay] of [[-0.03, 0.07], [0.03, 0.07], [0, 0.03]]) { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.04, 12), holeMat); h.position.set(ax, ay, BR * 0.72); h.lookAt(0, 0, 0); spinGrp.add(h); }
  const ringMat = new THREE.MeshStandardMaterial({ color: myColor, roughness: 0.35, metalness: 0.3 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(BR * 0.98, 0.006, 8, 40), ringMat); ring.rotation.x = 1.15; spinGrp.add(ring);
  scene.add(ball);

  // aim line: dashes in the player's colour + a gold arrow, laid along the predicted path
  const aimMat = new THREE.MeshStandardMaterial({ color: myColor, emissive: myColor, emissiveIntensity: 0.55, roughness: 0.4 });
  const dashMat = new THREE.MeshStandardMaterial({ color: "#f0a92c", emissive: "#f0a92c", emissiveIntensity: 0.4, roughness: 0.4 });
  const dashGeo = new THREE.BoxGeometry(0.034, 0.006, 0.34), dashes = [];
  for (let i = 0; i < 30; i++) { const d = new THREE.Mesh(dashGeo, i % 2 ? dashMat : aimMat); scene.add(d); dashes.push(d); }
  const arrSh = new THREE.Shape(); arrSh.moveTo(0, 0.11); arrSh.lineTo(-0.07, -0.08); arrSh.lineTo(0.07, -0.08); arrSh.closePath();
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(arrSh), aimMat); arrow.rotation.x = -Math.PI / 2; scene.add(arrow);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 80);
  const CAM0 = { z: 0.85, y: 1.18 };
  let roll = null, idleX = 0, camZ = CAM0.z, camY = CAM0.y, standing = ALL_PINS, lastR = performance.now();

  function resize() { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w > h ? 45 : 62; camera.updateProjectionMatrix(); }
  resize();
  function setPins(mask) { standing = mask; pins.forEach((p, i) => { p.visible = !!(mask & (1 << i)); p.position.set(PINS[i][0], 0.025, -PINS[i][1]); p.rotation.set(0, 0, 0); }); }
  setPins(ALL_PINS);
  function setAim(pts, show) {
    const on = show && pts.length > 1;
    // resample the path to evenly spaced dashes
    const L = []; let acc = 0; for (let i = 0; i < pts.length; i++) { if (i) acc += Math.hypot(pts[i][0] - pts[i - 1][0], showZ(pts[i][1]) - showZ(pts[i - 1][1])); L.push(acc); }
    const at = (d) => { let i = 1; while (i < L.length - 1 && L[i] < d) i++; const f = Math.max(0, Math.min(1, (d - L[i - 1]) / ((L[i] - L[i - 1]) || 1))); const a = pts[i - 1], b = pts[i]; return [a[0] + (b[0] - a[0]) * f, showZ(a[1]) + (showZ(b[1]) - showZ(a[1])) * f]; };
    dashes.forEach((d, i) => { const dd = 0.35 + i * 0.52; d.visible = on && dd < acc - 0.3; if (!d.visible) return; const [x, z] = at(dd), [x2, z2] = at(dd + 0.2); d.position.set(x, 0.036, -z); d.rotation.y = Math.atan2(-(x2 - x), (z2 - z)) ; });
    arrow.visible = on; if (on) { const d = Math.min(acc * 0.74, acc - 0.5), [x, z] = at(d), [x2, z2] = at(d + 0.3); arrow.position.set(x, 0.04, -z); arrow.rotation.z = Math.atan2(-(x2 - x), (z2 - z)); }
  }
  function setIdle(x) { idleX = x; }
  function startRoll(m, offsetMs = 0) { roll = { m, t0: performance.now() - offsetMs, track: new Map(m.pins.map((p) => [p.i, p])), spin: m.spin }; setPins(m.standingBefore); }
  function endRoll() { roll = null; }
  const rolling = () => !!roll;

  function render() {
    const t = performance.now();
    let bx = idleX, bz = START_Z, by = BR + 0.025, camTargetZ = CAM0.z, camTargetY = CAM0.y;
    if (roll) {
      const m = roll.m, e = t - roll.t0, fs = e / 50, path = m.path;
      const j = Math.min(path.length - 1, Math.max(0, fs)), j0 = Math.floor(j), j1 = Math.min(path.length - 1, j0 + 1), f = j - j0;
      const x = path[j0][0] + (path[j1][0] - path[j0][0]) * f, z = path[j0][1] + (path[j1][1] - path[j0][1]) * f;
      bx = x; bz = showZ(z); if (m.gutter && Math.abs(x) > LANE_HW) by = 0.0;
      ball.visible = bz < HEAD_Z + 1.15;
      const dist = bz - START_Z; spinGrp.rotation.x = -dist / BR; spinGrp.rotation.z = (roll.spin || 0) * dist * 0.6;
      camTargetZ = -Math.min(Math.max(0, bz - 4.2), 11.5) + CAM0.z; camTargetY = CAM0.y - Math.min(0.25, Math.max(0, bz - 4.2) * 0.03);
      pins.forEach((p, i) => {
        if (!(m.standingBefore & (1 << i))) { p.visible = false; return; }
        const tr = roll.track.get(i); p.visible = true;
        if (tr && fs >= tr.k && tr.pts.length) {
          const jj = Math.min(tr.pts.length - 1, fs - tr.k), a0 = Math.floor(jj), a1 = Math.min(tr.pts.length - 1, a0 + 1), ff = jj - a0, A = tr.pts[a0], B = tr.pts[a1];
          if (A[2]) { p.visible = false; return; }
          const px = A[0] + (B[0] - A[0]) * ff, pz = A[1] + (B[1] - A[1]) * ff;
          p.position.set(px, 0.025, -pz);
          if (tr.down) { const dx = px - PINS[i][0], dz = pz - PINS[i][1], L = Math.hypot(dx, dz) || 1, amt = Math.min(1, (fs - tr.k) / 6) * (Math.PI / 2) * 0.96;
            p.rotation.set((dz / L) * -amt, 0, (dx / L) * -amt); p.position.y = 0.025 + Math.sin(amt) * 0.06; }
        } else if (e > m.dur + 350 && (m.knocked & (1 << i))) p.visible = false;
      });
    } else { ball.visible = true; spinGrp.rotation.set(0, 0, 0); }
    ball.position.set(bx, by, -bz);
    const k = 1 - Math.exp(-Math.min(0.1, (t - lastR) / 1000) * 4.5); lastR = t; // frame-rate independent camera follow
    camZ += (camTargetZ - camZ) * k; camY += (camTargetY - camY) * k;
    camera.position.set(0, camY, camZ); camera.lookAt(0.03, 0.08, -18.3);
    renderer.render(scene, camera);
  }
  return { resize, setPins, setAim, setIdle, startRoll, endRoll, rolling, render, get standing() { return standing; } };
}
