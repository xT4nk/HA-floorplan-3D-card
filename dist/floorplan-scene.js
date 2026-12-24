// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* Floorplan 3D Card — Three.js scene.
 *
 * Draws the plan produced by floorplan-geometry.js and handles the camera,
 * picking, room focus (other rooms become ghosts) and live overlays (room glow,
 * labels, roller shutters, open windows, light spots, climate air). It knows nothing about Home Assistant:
 * the card feeds it plain values.
 *
 * Rendering is on demand: a frame is drawn only when something changed, while
 * the camera is flying, while the optional auto-rotation is running, or (about
 * 25 frames a second) while a climate's air waves are moving.
 */
import * as THREE from './three.module.js?v=r128';

export { THREE };

const FLOORS = {
  wood: 0xb08d63, wood2: 0xa5825a, tile: 0x9fb1b5, carpet: 0x8f8798,
  concrete: 0x8e8a82, stone: 0xa8a196, dark: 0x5d564d,
};
const THEMES = {
  dark:  { bg: 0x0c1016, ground: 0x161b22, wall: 0xe9e3d8, cap: 0xf5f0e7, hemi: 0.32, sun: 0.30,
           glass: 0x8fc3e8, glassEm: 0x0a2a3a, glassOp: 0.38, label: 'rgba(255,255,255,.95)', sub: 'rgba(255,255,255,.62)' },
  light: { bg: 0x222a34, ground: 0x1b2129, wall: 0xefe9de, cap: 0xfaf6ee, hemi: 0.95, sun: 0.85,
           glass: 0xd9f1ff, glassEm: 0x9fd6f0, glassOp: 0.6, label: 'rgba(255,255,255,.97)', sub: 'rgba(255,255,255,.7)' },
};
/** Ground over a sky: a dark halo under the house that fades into the sky. */
function groundHalo() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, 'rgba(14,18,25,.92)'); r.addColorStop(0.32, 'rgba(14,18,25,.75)');
  r.addColorStop(0.62, 'rgba(14,18,25,.25)'); r.addColorStop(1, 'rgba(14,18,25,0)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

/** Climate air: colour [r, g, b] of each mode. Exported for tests. */
export const AIR = { cool: [70, 170, 255], heat: [255, 92, 58], dry: [60, 200, 175], fan: [190, 205, 220] };
const AIR_FRAME_MS = 40;      // waves move at ~25 frames a second, not 60: it is enough and spares tablets
const AIR_WAVE_MS = 2600;     // a wave moves one gap outwards in this time

// light spots and climate air: one plane per room, clipped by the room's shape, lit from a point or a segment
const SPOT_VERT = `varying vec2 vP;
void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SPOT_FRAG = `uniform vec3 uColor; uniform vec2 uA; uniform vec2 uB; uniform float uR; uniform float uK;
uniform float uFill; uniform float uRings; uniform float uTime;
varying vec2 vP;
void main() {
  vec2 ab = uB - uA;
  float t = clamp(dot(vP - uA, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
  float d = length(vP - uA - ab * t);
  float x = clamp(d / uR, 0.0, 1.0);
  if (uFill < 0.0) {                       // light: additive halo, bright core, soft edge
    float a = uK * (1.05 * pow(1.0 - x, 1.25) + 0.35 * pow(1.0 - x, 6.0));
    gl_FragColor = vec4(uColor * a, a);
    return;
  }
  float fill = uK * uFill * (0.14 + 0.56 * pow(1.0 - x, 1.3));
  float gap = uR / 4.6, s = d / gap - uTime;
  float r = abs(fract(s) - 0.5) * gap;     // cm to the nearest wave
  float ring = uRings * uK * (1.0 - smoothstep(1.0, 3.0, r)) * (0.32 - 0.24 * x) * smoothstep(0.0, gap * 0.7, d);
  float a = clamp(fill + ring, 0.0, 1.0);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), ring / max(a, 1e-3)), a);
}`;

const MAX_ROOM_LIGHTS = 12;   // point lights cost shader time on tablets: above this, glow is emissive only
const GHOST_OPACITY = 0.12;
const IDLE_RESUME_MS = 45000;

/** Mode icon of a climate badge, drawn around (0, 0) in a ~36 px box (no icon font in a canvas). */
function drawAirIcon(g, mode) {
  g.beginPath();
  if (mode === 'cool') {                     // snowflake: three bars with small branches
    for (let i = 0; i < 3; i++) {
      g.save(); g.rotate(i * Math.PI / 3);
      g.moveTo(0, -17); g.lineTo(0, 17);
      for (const s of [-1, 1]) { g.moveTo(0, s * 10); g.lineTo(-6, s * 16); g.moveTo(0, s * 10); g.lineTo(6, s * 16); }
      g.restore();
    }
    g.stroke();
  } else if (mode === 'heat') {              // flame
    g.moveTo(0, 18); g.bezierCurveTo(-16, 18, -17, 2, -8, -6); g.bezierCurveTo(-6, 0, -3, 2, -1, 1);
    g.bezierCurveTo(-4, -8, 2, -14, 4, -19); g.bezierCurveTo(8, -10, 16, -4, 15, 6); g.bezierCurveTo(14, 14, 8, 18, 0, 18);
    g.fill();
  } else if (mode === 'dry') {               // drop
    g.moveTo(0, -18); g.bezierCurveTo(6, -8, 14, 0, 14, 7); g.arc(0, 7, 14, 0, Math.PI); g.bezierCurveTo(-14, 0, -6, -8, 0, -18);
    g.fill();
  } else {                                   // fan: three blades
    for (let i = 0; i < 3; i++) {
      g.save(); g.rotate(i * Math.PI * 2 / 3);
      g.moveTo(0, 0); g.bezierCurveTo(-12, -6, -8, -19, 0, -18); g.bezierCurveTo(7, -17, 6, -8, 0, 0);
      g.restore();
    }
    g.fill();
  }
}

/** Free area of a w×h view once the inset {left, right, top, bottom} (px) is
 *  covered, and the view offset that centres the plan in it. Pure, exported for tests. */
export function insetView(w, h, inset) {
  const i = inset || {};
  const L = i.left || 0, R = i.right || 0, T = i.top || 0, B = i.bottom || 0;
  return { wa: Math.max(80, w - L - R), ha: Math.max(80, h - T - B), x: (R - L) / 2, y: (B - T) / 2 };
}

export class FloorplanScene {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} model   normalizeConfig() result
   * @param {object} plan    buildPlan() result
   * @param {object} opts    { theme: 'dark'|'light', autoRotate: bool, labels: bool, onPick(hit) }
   */
  constructor(canvas, model, plan, opts = {}) {
    this.canvas = canvas;
    this.model = model;
    this.plan = plan;
    this.opts = { theme: 'dark', autoRotate: false, labels: true, onPick: () => {}, ...opts };
    this.focused = null;
    this._raf = 0;
    this._active = true;
    this._fly = null;
    this._interacting = false;
    this._idleUntil = 0;
    this._reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this._tagged = [];
    this._ghosts = new Map();
    this._disposables = [];
    this._spots = new Map();      // light spots by key
    this._airs = new Map();       // climate air by key
    this._pickables = [];         // lamps and climate badges: a tap opens their device
    this._build();
    this._bindPointer();
    this.invalidate();
  }

  // ------------------------------------------------------------ public API
  /** Schedules one frame (cheap to call many times). */
  invalidate() {
    if (this._raf || !this._active || !this._w) return;
    this._raf = requestAnimationFrame(t => this._frame(t));
  }

  /** Pauses / resumes rendering (card detached, page hidden). */
  setActive(on) {
    this._active = on;
    if (!on && this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    if (!on) clearTimeout(this._airTimer);
    if (on) { this._last = 0; this.invalidate(); }
  }

  /** Shows another plan on the same canvas (the visual editor, while drawing). The camera stays where the user put
   *  it; glow, shutters and the other live values start again from their defaults. */
  setPlan(model, plan) {
    const v = this._userMoved ? { th: this._theta, ph: this._phi, r: this._radius, t: this._target.clone() } : null;
    this._free();
    this._disposables = []; this._tagged = []; this._pickables = [];
    this._ghosts.clear(); this._spots.clear(); this._airs.clear(); this._airN = 0;
    this.focused = null; this._fly = null;
    this.model = model; this.plan = plan;
    this._build();
    if (this._w) { this.camera.aspect = this._w / this._h; this.camera.updateProjectionMatrix(); this._applyInset(); }
    if (v) { this._theta = v.th; this._phi = v.ph; this._radius = v.r; this._target.copy(v.t); }
    else this._radius = this._homeRadius();
    this._updateCamera();
    this.invalidate();
  }

  setSize(w, h) {
    if (!w || !h) return;
    this._w = w; this._h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._applyInset();
    // until the user moves the camera, keep the whole plan framed
    if (!this._userMoved && !this._fly) {
      this._radius = this.focused ? this._roomRadius(this.focused) : this._homeRadius();
      this._updateCamera();
    }
    this.invalidate();
  }

  /** Space covered by panels/overlays, {left, right, top, bottom} in px (null = none):
   *  the plan is framed and centred in the free area. */
  setInset(inset) {
    const key = JSON.stringify(inset || null);
    if (key === this._insetKey) return;
    this._insetKey = key;
    this._inset = inset;
    this._applyInset();
    // overview untouched by the user: re-frame now (a room fly computes its own radius)
    if (!this._userMoved && !this._fly && !this.focused) { this._radius = this._homeRadius(); this._updateCamera(); }
    this.invalidate();
  }

  /** Camera distance that fits a plan of size S (cm) in the free part of the card. */
  _fit(S) {
    const w = this._w || 800, h = this._h || 500;
    const { wa, ha } = insetView(w, h, this._inset);
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), th = tv * (w / h);
    return Math.max(S / (2 * tv) * (h / ha), S / (2 * th) * (w / wa));
  }
  /** Camera distance of the overview: the nearest one that keeps the whole home — the corners of the rooms, from
   *  the floor to the room labels — inside the free part of the card, with a small margin. Measured along the
   *  real view direction, so a long, narrow home fills the card instead of being framed as a square. With
   *  auto-rotate the home is measured from all around, so it never leaves the card while it turns. */
  _homeRadius() {
    const B = this.model.bbox, O = this.model.options || {};
    const w = this._w || 800, h = this._h || 500, { wa, ha } = insetView(w, h, this._inset);
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), th = tv * (w / h);
    const M = 0.95;                                                  // the home spans at most 95% of the free area
    const ax = th * (wa / w) * M, ay = tv * (ha / h) * M;
    const top = (O.floor_height || 10) + (O.wall_height || 130) + 70; // labels float ~70 cm over the walls
    // the corners of the rooms (not of the bounding box: an L-shaped home leaves a corner of it empty)
    const pts = (this.model.rooms || []).flatMap(R => R.poly || []).map(([x, y]) => [x - B.cx, y - B.cy]);
    if (!pts.length) for (const x of [-B.w / 2, B.w / 2]) for (const z of [-B.h / 2, B.h / 2]) pts.push([x, z]);
    const ty = this._home.ty, p = this._home.phi;
    const thetas = this.opts.autoRotate ? Array.from({ length: 72 }, (_, i) => i * Math.PI / 36) : [this._home.theta];
    let r = 0;
    for (const t of thetas) {
      const u = [Math.sin(p) * Math.sin(t), Math.cos(p), Math.sin(p) * Math.cos(t)];       // target → camera
      const rl = Math.hypot(u[2], u[0]), right = [u[2] / rl, 0, -u[0] / rl];               // horizontal
      const up = [u[1] * right[2], u[2] * right[0] - u[0] * right[2], -u[1] * right[0]];   // u × right
      for (const [x, z] of pts) for (const y of [0, top]) {
        const q = [x, y - ty, z];
        const dot = v => q[0] * v[0] + q[1] * v[1] + q[2] * v[2];
        const k = dot(u);
        r = Math.max(r, k + Math.abs(dot(right)) / ax, k + Math.abs(dot(up)) / ay);
      }
    }
    return r;
  }
  _roomRadius(id) {
    const b = this.rooms[id].data.bbox;
    return Math.max(this._rMin, Math.min(this._rMax, this._fit(Math.max(b.w, b.h, 200)) * 1.8));
  }

  setTheme(name) {
    const T = THEMES[name] || THEMES.dark;
    this.opts.theme = name;
    if (this.opts.transparent) this.groundMat.color.setHex(0xffffff);   // the halo texture keeps its colour
    else { this.scene.background.setHex(T.bg); this.groundMat.color.setHex(T.ground); }
    this.wallMat.color.setHex(T.wall);
    this.capMat.color.setHex(T.cap);
    this.hemi.intensity = T.hemi;
    this.sun.intensity = T.sun;
    this.glassMat.color.setHex(T.glass);
    this.glassMat.emissive.setHex(T.glassEm);
    this.glassMat.opacity = T.glassOp;
    for (const r of Object.values(this.rooms)) if (r.label) this._drawLabel(r);
    this._refreshGhosts();
    this.invalidate();
  }

  setAutoRotate(on) { this.opts.autoRotate = !!on; this.invalidate(); }

  /** Room glow: intensity 0..1 (0 = off), color [r, g, b]. */
  setRoomGlow(id, intensity, color) {
    const r = this.rooms[id]; if (!r) return;
    const k = Math.max(0, Math.min(1, intensity || 0));
    const c = new THREE.Color(...(color || [255, 179, 92]).map(v => v / 255));
    r.mat.emissive.copy(c).multiplyScalar(k ? 0.18 + 0.22 * k : 0);
    if (r.lamp) { r.lamp.color.copy(c); r.lamp.intensity = k ? 0.5 + 0.9 * k : 0; }
    this.invalidate();
  }

  /** Second line under the room name (e.g. "21.4° · 48%"); null hides it. */
  setRoomSubLabel(id, text) {
    const r = this.rooms[id]; if (!r || !r.label || r.sub === text) return;
    r.sub = text; this._drawLabel(r); this.invalidate();
  }

  /** Roller shutter: closed 0..1 (0 = fully open, 1 = fully closed). */
  setShutter(id, closed) {
    const o = this.openings[id]; if (!o || !o.shutter) return;
    const k = Math.max(0.04, Math.min(1, closed));
    const s = o.shutter;
    s.mesh.scale.y = k;
    s.mesh.position.y = s.topY - s.drop * k / 2;
    this.invalidate();
  }

  /** Window/door contact: true = open (glass tinted amber). */
  setOpenAlert(id, open) {
    const o = this.openings[id]; if (!o || !o.glass) return;
    const mat = open ? this.glassOpenMat : this.glassMat;
    // ghosted (another room in focus): change the material that comes back with the overview, show its ghost
    if (o.glass.userData._mat) { o.glass.userData._mat = mat; o.glass.material = this._ghostOf(mat); }
    else o.glass.material = mat;
    this.invalidate();
  }

  /** Light with a place in the room: a halo on the floor around a point (`at`) or along a strip
   *  (`from`/`to`), clipped by the rooms it lights, and the lamp itself.
   *  desc { rooms: [ids], a: [x, y], b?: [x, y], radius, height } (built on the first call, then kept);
   *  intensity 0..1 (0 = off), color [r, g, b]. */
  setLightSpot(key, desc, intensity, color) {
    let o = this._spots.get(key);
    if (!o) { o = this._makeSpot(desc, true); this._spots.set(key, o); }
    const k = Math.max(0, Math.min(1, intensity || 0));
    const c = new THREE.Color(...(color || [255, 179, 92]).map(v => v / 255));
    o.u.uColor.value.copy(c);
    o.u.uK.value = k ? 0.35 + 0.65 * k : 0;
    o.u.uR.value = o.r0 * (0.3 + 0.7 * k);      // brighter = a wider halo
    o.lamp.material.color.copy(k ? c.clone().lerp(new THREE.Color(0xffffff), 0.45) : new THREE.Color(0x6b6f75));
    this._focusSpot(o);
    this.invalidate();
  }

  /** Climate air: a tint that spreads from the unit, with waves moving out while it works.
   *  desc { rooms: [ids], a: [x, y], radius, height } (built on the first call, then kept);
   *  state null (off) or { mode: cool|heat|dry|fan, active: bool, label: '22°' }. */
  setClimate(key, desc, state) {
    let o = this._airs.get(key);
    if (!o && !state) return;                  // built when it first runs
    if (!o) { o = this._makeSpot(desc, false); this._airs.set(key, o); }
    const was = o.moving;
    if (!state || !AIR[state.mode]) {
      o.u.uK.value = 0; o.moving = false; o.badge.visible = false;
    } else {
      o.u.uColor.value.setRGB(...AIR[state.mode].map(v => v / 255));
      o.u.uK.value = 1;
      o.u.uFill.value = !state.active ? 0.35 : state.mode === 'fan' ? 0.45 : 1;
      o.u.uRings.value = state.active ? 1 : 0;
      o.moving = !!state.active && !this._reduced;
      const sig = `${state.mode}|${state.label || ''}`;
      if (o.sig !== sig) { o.sig = sig; this._drawBadge(o, state); }
    }
    this._focusSpot(o);
    if (was !== o.moving) this._airN = [...this._airs.values()].filter(a => a.moving).length;
    this.invalidate();
  }

  _makeSpot(desc, light) {
    const O = this.model.options, a = desc.a, b = desc.b || desc.a;
    const u = { uColor: { value: new THREE.Color(1, 1, 1) }, uA: { value: new THREE.Vector2(a[0], a[1]) },
      uB: { value: new THREE.Vector2(b[0], b[1]) }, uR: { value: desc.radius }, uK: { value: 0 },
      uFill: { value: light ? -1 : 1 }, uRings: { value: 0 }, uTime: { value: 0 } };
    const mat = this._keep(new THREE.ShaderMaterial({ uniforms: u, vertexShader: SPOT_VERT, fragmentShader: SPOT_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: light ? THREE.AdditiveBlending : THREE.NormalBlending }));
    const o = { u, meshes: [], rooms: new Set(), moving: false, r0: desc.radius };
    for (const id of desc.rooms) {
      const R = this.rooms[id] && this.rooms[id].data; if (!R) continue;
      o.rooms.add(id); const p = this._parentOf && this._parentOf[id]; if (p) o.rooms.add(p);
      const geo = this._keep(new THREE.ShapeGeometry(new THREE.Shape(R.poly.map(([x, y]) => new THREE.Vector2(x, y)))));
      geo.rotateX(Math.PI / 2);                     // shape y → world z, as the floors
      const m = new THREE.Mesh(geo, mat);
      m.position.y = O.floor_height + (light ? 0.8 : 0.5);
      m.renderOrder = light ? 3 : 2;
      this.world.add(m); o.meshes.push(m);
    }
    const y = O.floor_height + (desc.height != null ? desc.height : light ? 80 : O.wall_height - 22);
    if (light) {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const geo = L > 1 ? new THREE.BoxGeometry(L, 4, 4) : new THREE.SphereGeometry(6, 16, 12);
      o.lamp = new THREE.Mesh(this._keep(geo), this._keep(new THREE.MeshBasicMaterial({ color: 0x6b6f75 })));
      o.lamp.position.set((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2);
      if (L > 1) o.lamp.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
      o.lamp.userData.entity = desc.entity;
      this.world.add(o.lamp);
      this._tag(o.lamp, desc.rooms);
      this._pickables.push(o.lamp);
    } else {
      o.canvas = document.createElement('canvas'); o.canvas.width = 192; o.canvas.height = 96;
      o.tex = this._keep(new THREE.CanvasTexture(o.canvas));
      o.badge = new THREE.Sprite(this._keep(new THREE.SpriteMaterial({ map: o.tex, transparent: true, depthTest: false })));
      o.badge.scale.set(72, 36, 1); o.badge.position.set(a[0], y + 34, a[1]); o.badge.renderOrder = 9;
      o.badge.visible = false;
      o.badge.userData.entity = desc.entity;
      this.world.add(o.badge);
      this._pickables.push(o.badge);
    }
    this._focusSpot(o);
    return o;
  }

  /** Badge over a climate unit: mode icon and target temperature. */
  _drawBadge(o, state) {
    const g = o.canvas.getContext('2d'), [r, gr, b] = AIR[state.mode];
    g.clearRect(0, 0, 192, 96);
    g.fillStyle = `rgba(${r},${gr},${b},${state.active ? 0.95 : 0.6})`;
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(48, 8); g.lineTo(144, 8); g.arc(144, 48, 40, -Math.PI / 2, Math.PI / 2);
    g.lineTo(48, 88); g.arc(48, 48, 40, Math.PI / 2, Math.PI * 1.5); g.closePath(); g.fill(); g.stroke();
    g.save(); g.translate(46, 48); g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 5; g.lineCap = 'round';
    drawAirIcon(g, state.mode); g.restore();
    g.fillStyle = '#fff'; g.font = '600 38px -apple-system,"Segoe UI",Roboto,sans-serif';
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(state.label || '', 78, 50, 100);
    o.tex.needsUpdate = true;
  }

  _focusSpot(o) {
    const id = this.focused;
    o.vis = !id || o.rooms.has(id);
    for (const m of o.meshes) m.visible = o.vis && o.u.uK.value > 0;   // off: not drawn at all
    if (o.badge) o.badge.visible = o.vis && o.u.uK.value > 0;
  }

  /** Zooms on a room (others become ghosts); null goes back to the overview. */
  focusRoom(id) {
    this.focused = id && this.rooms[id] ? id : null;
    this._applyFocus();
    if (this.focused) {
      const b = this.rooms[id].data.bbox;
      this._flyTo({ phi: 0.82, radius: this._roomRadius(id), tx: b.cx - this._cx, ty: 20, tz: b.cy - this._cy });
    } else {
      this._flyTo({ phi: this._home.phi, radius: this._homeRadius(), tx: 0, ty: this._home.ty, tz: 0 });
    }
  }

  /** Overview from the default angle. */
  resetView() {
    this.focused = null;
    this._applyFocus();
    this._userMoved = false;
    this._flyTo({ ...this._home, radius: this._homeRadius(), tx: 0, tz: 0 });
  }

  /** Adds a custom Object3D (plan coords, cm) that belongs to a room: it is
   *  ghosted with the room. Used by extensions (furniture, icons…). */
  addToRoom(roomId, object) {
    // object coords are plan coords: x → x, plan y → z, height → y
    this.world.add(object);
    object.traverse(m => { if (m.isMesh) this._tag(m, [roomId]); });
    this.invalidate();
    return object;
  }

  /** Frees what a plan put on the graphics card (not the renderer). */
  _free() {
    for (const d of this._disposables) d.dispose && d.dispose();
    for (const g of this._ghosts.values()) g.dispose();
    if (this.sun && this.sun.shadow && this.sun.shadow.map) this.sun.shadow.map.dispose();
  }

  dispose() {
    this.setActive(false);
    this._unbind && this._unbind();
    this._free();
    this.renderer.dispose();
    // the browser keeps few WebGL contexts (about 16): give this one back now, not at garbage collection,
    // or editing the card's YAML a few times loses the 3D view
    if (this.renderer.forceContextLoss) this.renderer.forceContextLoss();
  }

  // ------------------------------------------------------------ build
  _build() {
    const { options: O } = this.model;
    const T = THEMES[this.opts.theme] || THEMES.dark;
    const clear = !!this.opts.transparent;     // a sky behind the canvas: no background, a ground that fades out
    if (!this.renderer) {                      // setPlan() builds again on the same renderer
      const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: clear });
      if (clear) renderer.setClearColor(0x000000, 0);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer = renderer;
    }

    const scene = new THREE.Scene();
    scene.background = clear ? null : new THREE.Color(T.bg);
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(46, 1, 10, 20000);

    const B = this.model.bbox;
    this._cx = B.cx; this._cy = B.cy;
    const size = Math.max(B.w, B.h, 300);
    this._size = size;
    const world = new THREE.Group();
    world.position.set(-B.cx, 0, -B.cy);
    scene.add(world);
    this.world = world;

    this.hemi = new THREE.HemisphereLight(0xbfd0e8, 0x2a2118, T.hemi);
    scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xfff1de, T.sun);
    sun.position.set(size * 0.8, size * 1.4, size * 0.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const d = size;
    Object.assign(sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d, far: size * 4.5 });
    scene.add(sun);
    this.sun = sun;

    this.groundMat = this._keep(new THREE.MeshStandardMaterial(clear
      ? { color: 0xffffff, roughness: 1, map: this._keep(groundHalo()), transparent: true, depthWrite: false }
      : { color: T.ground, roughness: 1 }));
    const ground = new THREE.Mesh(this._keep(new THREE.CircleGeometry(size * 2.2, 48)), this.groundMat);
    ground.rotation.x = -Math.PI / 2; ground.position.y = -2; ground.receiveShadow = true;
    scene.add(ground);

    this.wallMat = this._keep(new THREE.MeshStandardMaterial({ color: T.wall, roughness: 0.92 }));
    this.capMat = this._keep(new THREE.MeshStandardMaterial({ color: T.cap, roughness: 0.9 }));
    this.frameMat = this._keep(new THREE.MeshStandardMaterial({ color: 0x4a4136, roughness: 0.6 }));
    this.shutterMat = this._keep(new THREE.MeshStandardMaterial({ color: 0x8d7b5e, roughness: 0.75 }));
    this.glassMat = this._keep(new THREE.MeshStandardMaterial({ color: T.glass, transparent: true,
      opacity: T.glassOp, roughness: 0.12, metalness: 0.05, emissive: T.glassEm }));
    this.glassOpenMat = this._keep(new THREE.MeshStandardMaterial({ color: 0xffb35c, transparent: true,
      opacity: 0.55, roughness: 0.2, emissive: 0x7a3d00 }));

    this._parentOf = {};
    for (const R of this.model.rooms) if (R.part_of) this._parentOf[R.id] = R.part_of;
    this._buildRooms(O);
    this._buildWalls(O);
    this._buildOpenings(O);
    this._buildRailings(O);

    // camera: orbit around the plan centre
    this._home = { theta: -0.62, phi: 0.92, ty: 30 };
    this._rMin = Math.max(250, size * 0.35);
    this._rMax = size * 4.5 + 1000;
    this._theta = this._home.theta; this._phi = this._home.phi; this._radius = this._homeRadius();
    this._target = new THREE.Vector3(0, this._home.ty, 0);
    this._updateCamera();
  }

  _keep(x) { this._disposables.push(x); return x; }
  /** Marks a mesh as belonging to rooms (for ghosting); a room that is part_of
   *  another one also belongs to that one, so it stays visible with it. */
  _tag(mesh, rooms) {
    const set = new Set(rooms);
    for (const id of rooms) { const p = this._parentOf && this._parentOf[id]; if (p) set.add(p); }
    mesh.userData.rooms = set;
    this._tagged.push(mesh);
  }

  _box(w, h, d, mat) {
    const m = new THREE.Mesh(this._keep(new THREE.BoxGeometry(w, h, d)), mat);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }

  /** Box along a plan segment: local x = along, local z = plan normal. */
  _place(mesh, center, angle, y) {
    mesh.position.set(center[0], y, center[1]);
    mesh.rotation.y = -angle;
    this.world.add(mesh);
    return mesh;
  }

  _buildRooms(O) {
    this.rooms = {};
    this._floorMeshes = [];
    const useLamps = this.model.rooms.length <= MAX_ROOM_LIGHTS;
    let alt = 0;
    for (const R of this.model.rooms) {
      const shape = new THREE.Shape(R.poly.map(([x, y]) => new THREE.Vector2(x, y)));
      const geo = this._keep(new THREE.ExtrudeGeometry(shape, { depth: O.floor_height, bevelEnabled: false }));
      geo.rotateX(Math.PI / 2);            // shape y → world z, extrusion → down
      geo.translate(0, O.floor_height, 0);  // top face at floor_height
      const color = this._floorColor(R.floor, alt++);
      const mat = this._keep(new THREE.MeshStandardMaterial({ color, roughness: 0.85, emissive: 0x000000 }));
      const floor = new THREE.Mesh(geo, mat);
      floor.receiveShadow = true;
      floor.userData.roomId = R.id;
      this.world.add(floor);
      this._floorMeshes.push(floor);
      this._tag(floor, [R.id]);

      const [lx, ly] = R.labelAt;
      let lamp = null;
      if (useLamps && R.walls) {
        lamp = new THREE.PointLight(0xffb35c, 0, Math.max(R.bbox.w, R.bbox.h) * 1.4 + 150, 2);
        lamp.position.set(lx, O.floor_height + O.wall_height - 14, ly);
        this.world.add(lamp);
      }
      const room = { data: R, floor, mat, lamp, label: null, sub: null, name: R.name || R.id };
      if (this.opts.labels) {
        room.canvas = document.createElement('canvas');
        room.canvas.width = 320; room.canvas.height = 120;
        room.tex = this._keep(new THREE.CanvasTexture(room.canvas));
        room.tex.minFilter = THREE.LinearFilter;
        const sp = new THREE.Sprite(this._keep(new THREE.SpriteMaterial({ map: room.tex, transparent: true, depthTest: false })));
        const k = Math.max(0.6, Math.min(1.2, this._size / 1100));
        sp.scale.set(290 * k, 109 * k, 1);
        sp.renderOrder = 10;
        sp.position.set(lx, O.floor_height + (R.walls ? O.wall_height + 70 : 80), ly);
        this.world.add(sp);
        room.label = sp;
        this._drawLabel(room);
      }
      this.rooms[R.id] = room;
    }
  }

  setRoomName(id, name) {
    const r = this.rooms[id]; if (!r || r.name === name) return;
    r.name = name; if (r.label) { this._drawLabel(r); this.invalidate(); }
  }

  _floorColor(f, i) {
    if (typeof f === 'string' && /^#?[0-9a-f]{6}$/i.test(f)) return parseInt(f.replace('#', ''), 16);
    if (f && FLOORS[f] !== undefined) return FLOORS[f];
    return i % 2 ? FLOORS.wood2 : FLOORS.wood;
  }

  _drawLabel(room) {
    const T = THEMES[this.opts.theme] || THEMES.dark;
    const cv = room.canvas, ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 10;
    ctx.font = '400 26px -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = T.label;
    ctx.fillText(room.name, 160, room.sub ? 60 : 72, 310);
    if (room.sub) {
      ctx.font = '400 21px -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = T.sub;
      ctx.fillText(room.sub, 160, 92, 310);
    }
    room.tex.needsUpdate = true;
  }

  _buildWalls(O) {
    for (const W of this.plan.walls) {
      const h = W.y1 - W.y0;
      const wall = this._place(this._box(W.length, h, O.wall_thickness, this.wallMat),
        W.center, W.angle, O.floor_height + W.y0 + h / 2);
      this._tag(wall, W.rooms);
      if (W.kind === 'wall') {
        const cap = this._place(this._box(W.length, 3, O.wall_thickness, this.capMat),
          W.center, W.angle, O.floor_height + W.y1 + 1.5);
        cap.castShadow = false;
        this._tag(cap, W.rooms);
      }
    }
  }

  _buildOpenings(O) {
    this.openings = {};
    this._openingMeshes = [];
    const T = O.wall_thickness;
    for (const P of this.plan.openings) {
      const entry = { data: P, glass: null, shutter: null };
      this.openings[P.id] = entry;
      if (P.type !== 'window') continue;
      const L = P.length, gh = O.wall_height - P.sill;
      const cy = O.floor_height + P.sill + gh / 2;
      const g = new THREE.Group();
      g.position.set(P.center[0], 0, P.center[1]);
      g.rotation.y = -P.angle;
      this.world.add(g);
      const add = (mesh, x, y, z) => {
        mesh.position.set(x, y, z);
        mesh.userData.openingId = P.id;
        g.add(mesh);
        this._openingMeshes.push(mesh);
        this._tag(mesh, P.rooms);
        return mesh;
      };
      // frame
      add(this._box(L, 4, 5, this.frameMat), 0, cy + gh / 2 - 2, 0);
      add(this._box(L, 4, 5, this.frameMat), 0, cy - gh / 2 + 2, 0);
      add(this._box(4, gh - 8, 5, this.frameMat), -L / 2 + 2, cy, 0);
      add(this._box(4, gh - 8, 5, this.frameMat), L / 2 - 2, cy, 0);
      const glass = add(this._box(Math.max(1, L - 8), gh - 8, 2.5, this.glassMat), 0, cy, 0);
      glass.castShadow = false;
      entry.glass = glass;
      // roller shutter on the outdoor side (local +z = plan normal)
      if (P.shutter) {
        const n = [-Math.sin(P.angle), Math.cos(P.angle)];
        const side = P.outward ? Math.sign(n[0] * P.outward[0] + n[1] * P.outward[1]) || 1 : 1;
        const z = side * (T / 2 + 4);
        add(this._box(L + 8, 12, 12, this.frameMat), 0, O.floor_height + O.wall_height - 6, z);
        const drop = gh - 12, topY = O.floor_height + O.wall_height - 12;
        const telo = add(this._box(Math.max(1, L - 4), drop, 5, this.shutterMat), 0, topY - drop / 2, z);
        entry.shutter = { mesh: telo, topY, drop };
        this.setShutter(P.id, 0.04);
      }
    }
  }

  _buildRailings(O) {
    const rails = this.plan.railings || [];
    if (!rails.length) return;
    const mat = this._keep(new THREE.MeshStandardMaterial({ color: 0x5b6470, roughness: 0.6, metalness: 0.3 }));
    const h = Math.round(O.wall_height * 0.43);
    for (const R of rails) {
      const m = this._place(this._box(R.length, h, 4, mat), R.center, R.angle, O.floor_height + h / 2);
      this._tag(m, R.rooms);
    }
  }

  // ------------------------------------------------------------ focus / ghosts
  _ghostOf(m) {
    let g = this._ghosts.get(m);
    if (!g) { g = m.clone(); g.transparent = true; g.opacity = GHOST_OPACITY; g.depthWrite = false; this._ghosts.set(m, g); }
    return g;
  }

  /** Ghosts are copies of the materials: after a change of colours, new copies for the ghosted meshes. */
  _refreshGhosts() {
    for (const g of this._ghosts.values()) g.dispose();
    this._ghosts.clear();
    for (const m of this._tagged) if (m.userData._mat) m.material = this._ghostOf(m.userData._mat);
  }

  _applyFocus() {
    const id = this.focused;
    for (const m of this._tagged) {
      const full = !id || m.userData.rooms.has(id);
      if (full) {
        if (m.userData._mat) { m.material = m.userData._mat; m.castShadow = m.userData._cast; delete m.userData._mat; }
      } else if (!m.userData._mat) {
        m.userData._mat = m.material; m.userData._cast = m.castShadow;
        m.material = this._ghostOf(m.material); m.castShadow = false;
      }
    }
    for (const [rid, r] of Object.entries(this.rooms)) {
      const vis = !id || rid === id || r.data.part_of === id;
      if (r.lamp) r.lamp.visible = vis;
      if (r.label) r.label.visible = vis;
    }
    for (const o of this._spots.values()) this._focusSpot(o);
    for (const o of this._airs.values()) this._focusSpot(o);
    this.invalidate();
  }

  // ------------------------------------------------------------ camera
  _updateCamera() {
    this._phi = Math.max(0.18, Math.min(1.38, this._phi));
    this._radius = Math.max(this._rMin, Math.min(this._rMax, this._radius));
    const t = this._target, r = this._radius, p = this._phi, th = this._theta;
    this.camera.position.set(t.x + r * Math.sin(p) * Math.sin(th), t.y + r * Math.cos(p), t.z + r * Math.sin(p) * Math.cos(th));
    this.camera.lookAt(t);
  }

  _applyInset() {
    const w = this._w, h = this._h;
    if (!w || !h) return;
    const v = insetView(w, h, this._inset);
    if (v.x || v.y) this.camera.setViewOffset(w, h, v.x, v.y, w, h);
    else if (this.camera.view && this.camera.view.enabled) this.camera.clearViewOffset();
  }

  _flyTo(to, dur = 650) {
    const f = { theta: this._theta, phi: this._phi, radius: this._radius, tx: this._target.x, ty: this._target.y, tz: this._target.z };
    this._fly = { t0: performance.now(), dur: this._reduced ? 1 : dur, from: f, to: { ...f, ...to } };
    this.invalidate();
  }

  _stepFly(now) {
    const F = this._fly; if (!F) return false;
    const k = Math.min(1, (now - F.t0) / F.dur);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    const a = F.from, b = F.to, mix = (x, y) => x + (y - x) * e;
    this._theta = mix(a.theta, b.theta); this._phi = mix(a.phi, b.phi); this._radius = mix(a.radius, b.radius);
    this._target.set(mix(a.tx, b.tx), mix(a.ty, b.ty), mix(a.tz, b.tz));
    this._updateCamera();
    if (k >= 1) this._fly = null;
    return true;
  }

  _rotating(now) {
    return this.opts.autoRotate && !this.focused && !this._reduced && !this._interacting && now >= this._idleUntil;
  }

  _frame(now) {
    this._raf = 0;
    const dt = this._last ? Math.min(50, now - this._last) : 16;
    this._last = now;
    const flying = this._stepFly(now);
    const rotating = !flying && this._rotating(now);
    if (rotating) { this._theta += dt * 0.000045; this._updateCamera(); }
    if (this._airN) for (const o of this._airs.values()) if (o.moving) o.u.uTime.value = (now / AIR_WAVE_MS) % 1000;
    this.renderer.render(this.scene, this.camera);
    if (flying || rotating) this.invalidate();
    else {
      if (this._airN) {                      // air waves: the next frame a little later, not at once
        clearTimeout(this._airTimer);
        this._airTimer = setTimeout(() => this.invalidate(), AIR_FRAME_MS);
      }
      this._last = 0;
      // auto-rotation paused by the user: wake up when the idle time is over
      if (this.opts.autoRotate && !this.focused && !this._reduced && now < this._idleUntil) {
        clearTimeout(this._idleTimer);
        this._idleTimer = setTimeout(() => this.invalidate(), this._idleUntil - now + 20);
      }
    }
  }

  // ------------------------------------------------------------ input
  _bindPointer() {
    const c = this.canvas, pointers = new Map();
    let down = null, pinch = 0, mid = null;
    const bump = () => { this._idleUntil = performance.now() + IDLE_RESUME_MS; };
    const pan = (dx, dy) => {
      const k = this._radius * 0.0011;
      const fwd = new THREE.Vector3(Math.sin(this._theta), 0, Math.cos(this._theta));
      const right = new THREE.Vector3(fwd.z, 0, -fwd.x);
      this._target.addScaledVector(right, dx * k).addScaledVector(fwd, dy * k);
      const lim = this._size * 0.7;
      this._target.x = Math.max(-lim, Math.min(lim, this._target.x));
      this._target.z = Math.max(-lim, Math.min(lim, this._target.z));
    };
    const on = (type, fn, o) => { c.addEventListener(type, fn, o); return () => c.removeEventListener(type, fn, o); };
    const offs = [
      on('pointerdown', e => {
        c.setPointerCapture(e.pointerId);
        this._interacting = true; bump();
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 1) down = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false };
        if (pointers.size === 2) {
          const p = [...pointers.values()];
          pinch = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
          mid = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
        }
      }),
      on('pointermove', e => {
        if (!pointers.has(e.pointerId)) return;
        const prev = pointers.get(e.pointerId);
        const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        this._fly = null; this._userMoved = true;
        if (pointers.size === 1) {
          if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 9) down.moved = true;
          if (e.buttons === 2 || e.shiftKey) pan(dx, dy);
          else { this._theta -= dx * 0.0055; this._phi -= dy * 0.0045; }
        } else if (pointers.size === 2) {
          const p = [...pointers.values()];
          const nd = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
          const nm = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
          if (pinch > 0) this._radius *= pinch / nd;
          if (mid) pan(nm.x - mid.x, nm.y - mid.y);
          pinch = nd; mid = nm;
          if (down) down.moved = true;
        }
        this._updateCamera(); this.invalidate();
      }),
      on('pointerup', e => {
        pointers.delete(e.pointerId);
        pinch = 0; mid = null;
        if (down && !down.moved && Date.now() - down.t < 420 && pointers.size === 0) this._pick(e.clientX, e.clientY);
        if (pointers.size === 0) { down = null; this._interacting = false; bump(); this.invalidate(); }
      }),
      on('pointercancel', e => { pointers.delete(e.pointerId); pinch = 0; if (!pointers.size) this._interacting = false; }),
      on('wheel', e => {
        e.preventDefault();
        this._fly = null; this._userMoved = true;
        // by the distance scrolled, not by the event: a trackpad sends dozens of tiny ones
        const px = e.deltaY * (e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? 400 : 1);
        this._radius *= Math.exp(Math.max(-60, Math.min(60, px)) * 0.0015);   // one mouse notch ≈ 9%
        bump(); this._updateCamera(); this.invalidate();
      }, { passive: false }),
      on('contextmenu', e => e.preventDefault()),
      // the GPU took the context away (standby, too many 3D pages) and gave it back: three.js
      // rebuilds its state, but nothing would draw until something changes in the home
      on('webglcontextrestored', () => { this.renderer.shadowMap.needsUpdate = true; this.invalidate(); }),
    ];
    this._unbind = () => { offs.forEach(f => f()); clearTimeout(this._idleTimer); };
    this._ray = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
  }

  _pick(px, py) {
    const rect = this.canvas.getBoundingClientRect();
    this._ndc.set(((px - rect.left) / rect.width) * 2 - 1, -((py - rect.top) / rect.height) * 2 + 1);
    this._ray.setFromCamera(this._ndc, this.camera);
    // badges are drawn over everything: they win; a lamp wins when it is in front
    const dev = this._ray.intersectObjects(this._pickables.filter(m => m.visible && (!m.isSprite || m.material.opacity > 0)))
      .sort((a, b) => (b.object.isSprite - a.object.isSprite) || a.distance - b.distance)[0];
    if (dev && (dev.object.isSprite || !this.focused || dev.object.userData.rooms.has(this.focused))) {
      this.opts.onPick({ kind: 'device', id: dev.object.userData.entity });
      return;
    }
    const hitO = this._ray.intersectObjects(this._openingMeshes)[0];
    const hitF = this._ray.intersectObjects(this._floorMeshes)[0];
    let hit = null;
    if (hitO && (!hitF || hitO.distance < hitF.distance)) {
      const op = this.openings[hitO.object.userData.openingId].data;
      hit = { kind: 'opening', id: op.id, opening: op };
    } else if (hitF) {
      hit = { kind: 'room', id: hitF.object.userData.roomId };
    }
    this.opts.onPick(hit);
  }
}
