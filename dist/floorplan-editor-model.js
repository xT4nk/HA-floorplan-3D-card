// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* Floorplan 3D Card — the visual editor's model (pure, no DOM, no Three.js).
 *
 * Holds the plan while it is being drawn and turns it back into the card's configuration. Three rules:
 *  1. Lossless. What the editor does not touch goes back exactly as it came: unknown options, the order of the
 *     keys, `rect` or `points`, the entities. A plan opened and closed without changes is the same plan.
 *  2. Walls are shared. The card derives the walls from the rooms, so the wall between two rooms is an edge of
 *     both: moving it moves both rooms (a longer neighbour gets a step), with the doors and windows on it.
 *  3. Always valid. A change that would fold a room on itself is refused; an opening left without a wall is
 *     reported (the card needs every opening on a room edge).
 *
 * Coordinates are the card's: centimetres, x to the right, y down.
 */
import { polygonArea, pointInPolygon, labelPoint, wallInsets, innerOutline, normalizeConfig, buildPlan, DEFAULTS } from './floorplan-geometry.js?v=0.6.0';
import { AREA } from './floorplan-entities.js?v=0.6.0';

const ON_LINE = 1.5;          // cm: closer than this, two edges are on the same wall line (as in the geometry)
const MIN_AREA = 2500;        // cm²: a room is never smaller than half a metre by half a metre
const HISTORY = 200;
const MIN_OPENING = 30;       // cm: the narrowest door or window
export const OPENING_TYPES = ['door', 'window', 'opening'];
const ONLY_WINDOWS = ['cover', 'contact', 'sill', 'shutter'];      // the card ignores them on doors and passages
export const FLOOR_NAMES = ['wood', 'wood2', 'tile', 'carpet', 'concrete', 'stone', 'dark'];

const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const round = v => Math.round(v * 10) / 10 + 0;                    // 0.1 cm; + 0 turns -0 into 0
const same = (a, b, e = 0.5) => Math.hypot(a[0] - b[0], a[1] - b[1]) < e;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isPt = p => Array.isArray(p) && p.length === 2 && p.every(isNum);

// ---------------------------------------------------------------- polygons
/** The outline of a room as the user wrote it. */
export function outline(raw) {
  if (raw.rect !== undefined) {
    const [x, y, w, h] = raw.rect;
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  }
  const pts = raw.points.map(p => [p[0], p[1]]);
  if (pts.length > 3 && same(pts[0], pts[pts.length - 1], 1)) pts.pop();
  return pts;
}

/** Direction, normal and length of the edge i → i + 1. */
export function edge(pts, i) {
  const p = pts[i], q = pts[(i + 1) % pts.length], L = dist(p, q) || 1;
  const d = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
  return { p, q, L, d, n: [-d[1], d[0]] };
}

/** [x, y, width, depth] when the outline is an upright rectangle, else null. */
export function asRect(pts) {
  if (pts.length !== 4) return null;
  const xs = [...new Set(pts.map(p => p[0]))], ys = [...new Set(pts.map(p => p[1]))];
  if (xs.length !== 2 || ys.length !== 2) return null;
  for (let i = 0; i < 4; i++) {
    const a = pts[i], b = pts[(i + 1) % 4];
    if ((a[0] === b[0]) === (a[1] === b[1])) return null;            // a diagonal: the corners are out of order
  }
  const x = Math.min(...xs), y = Math.min(...ys);
  return [x, y, round(Math.max(...xs) - x), round(Math.max(...ys) - y)];
}

/** Drops repeated corners and, with `straight`, the ones in the middle of a straight wall. */
export function tidy(pts, straight = false) {
  let out = pts.filter((p, i) => !same(p, pts[(i + 1) % pts.length]));
  if (straight) out = out.filter((p, i) => {
    const a = out[(i - 1 + out.length) % out.length], b = out[(i + 1) % out.length], L = dist(a, b) || 1;
    return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L > 0.05;
  });
  return out;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** The two segments cross at an inner point of both. */
function crossing(a, b, c, d) {
  const E = 1e-6, s1 = cross(a, b, c), s2 = cross(a, b, d), s3 = cross(c, d, a), s4 = cross(c, d, b);
  return ((s1 > E && s2 < -E) || (s1 < -E && s2 > E)) && ((s3 > E && s4 < -E) || (s3 < -E && s4 > E));
}

/** A room that can be drawn: at least three corners, some floor, walls that do not cross or fold back. */
export function isValid(pts, sign = 0) {
  if (pts.length < 3 || !pts.every(isPt)) return false;
  const A = polygonArea(pts);
  if (Math.abs(A) < MIN_AREA || (sign && Math.sign(A) !== sign)) return false;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], c = pts[(i + 2) % n];
    // a wall that turns back on the one before it
    if (Math.abs(cross(a, b, c)) < 1e-6 && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0) return false;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const u = pts[j], v = pts[(j + 1) % n];
      if (crossing(a, b, u, v)) return false;
      // a corner resting on a wall that is not its own: the room would touch itself
      for (const [p, s, t] of [[u, a, b], [v, a, b], [a, u, v], [b, u, v]])
        if (onSegment(p, s, t)) return false;
    }
  }
  return true;
}

function onSegment(p, a, b, tol = 0.5) {
  const L = dist(a, b); if (L < 1e-6) return same(p, a, tol);
  const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L;
  return t > -tol && t < L + tol && Math.abs(cross(a, b, p)) / L < tol;
}

/** The floor two rooms share, in cm²: exact, any shape (cut in bands at every corner and crossing). */
export function sharedFloor(a, b) {
  const E = [a, b].map(P => P.map((p, i) => [p, P[(i + 1) % P.length]])), ys = new Set([...a, ...b].map(p => p[1]));
  for (const [p, q] of E[0]) for (const [u, v] of E[1]) if (crossing(p, q, u, v)) {
    const s1 = cross(u, v, p), s2 = cross(u, v, q); ys.add(p[1] + (q[1] - p[1]) * s1 / (s1 - s2));
  }
  const Y = [...ys].sort((m, n) => m - n); let sum = 0;
  for (let i = 0; i + 1 < Y.length; i++) {
    const h = Y[i + 1] - Y[i], y = (Y[i] + Y[i + 1]) / 2; if (h < 1e-6) continue;
    const [A, B] = E.map(P => P.filter(([p, q]) => (p[1] > y) !== (q[1] > y)).map(([p, q]) => p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1])).sort((m, n) => m - n));
    for (let k = 0; k + 1 < A.length; k += 2) for (let l = 0; l + 1 < B.length; l += 2)
      sum += h * Math.max(0, Math.min(A[k + 1], B[l + 1]) - Math.max(A[k], B[l]));
  }
  return sum;
}
/** Two rooms overlap: more than a strip of 1 cm by 4 m (touching walls and rounding do not count). */
export const overlap = (a, b) => sharedFloor(a, b) > 400;

/** Where the line through `from` and `corner` meets the wall moved by v; null when the two are on one line. */
function slide(from, corner, other, v) {
  const d1 = [corner[0] - from[0], corner[1] - from[1]], d2 = [other[0] - corner[0], other[1] - corner[1]];
  const L1 = Math.hypot(...d1) || 1, L2 = Math.hypot(...d2) || 1, k = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(k) / (L1 * L2) < 0.02) return null;
  const c = [corner[0] + v[0], corner[1] + v[1]];
  const t = ((c[0] - from[0]) * d2[1] - (c[1] - from[1]) * d2[0]) / k;
  return [from[0] + d1[0] * t, from[1] + d1[1] * t];
}

/** Moves the wall i by the vector v. The walls next to it get longer or shorter; where the wall goes on straight,
 *  a step appears. */
export function shiftEdge(pts, i, v) {
  const n = pts.length, j = (i + 1) % n, p = pts[i], q = pts[j];
  const p2 = slide(pts[(i - 1 + n) % n], p, q, v), q2 = slide(pts[(j + 1) % n], q, p, v);
  const out = [];
  for (let k = 0; k < n; k++) {
    if (k === i) out.push(...(p2 ? [p2] : [p, [p[0] + v[0], p[1] + v[1]]]));
    else if (k === j) out.push(...(q2 ? [q2] : [[q[0] + v[0], q[1] + v[1]], q]));
    else out.push(pts[k]);
  }
  return tidy(out.map(c => [round(c[0]), round(c[1])]));
}

/** The part [t0, t1] of the segment p → q covered by u → w, when they are on one line; else null. */
function shared(p, q, u, w) {
  const L = dist(p, q); if (L < ON_LINE) return null;
  const d = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
  const off = c => Math.abs((c[0] - p[0]) * -d[1] + (c[1] - p[1]) * d[0]);
  if (off(u) > ON_LINE || off(w) > ON_LINE) return null;
  const at = c => (c[0] - p[0]) * d[0] + (c[1] - p[1]) * d[1];
  const t0 = Math.max(0, Math.min(at(u), at(w))), t1 = Math.min(L, Math.max(at(u), at(w)));
  return t1 - t0 > ON_LINE ? [t0, t1] : null;
}

/** Moves only the part [t0, t1] of the wall i (cm from its first corner). */
function shiftSpan(pts, i, t0, t1, v) {
  const { p, d, L } = edge(pts, i), add = [];
  if (t0 > ON_LINE) add.push([p[0] + d[0] * t0, p[1] + d[1] * t0]);
  if (t1 < L - ON_LINE) add.push([p[0] + d[0] * t1, p[1] + d[1] * t1]);
  return shiftEdge([...pts.slice(0, i + 1), ...add, ...pts.slice(i + 1)], i + (t0 > ON_LINE ? 1 : 0), v);
}

// ---------------------------------------------------------------- openings
const ends = o => (o.from !== undefined ? [o.from, o.to] : null);
export const openingCentre = o => (o.from !== undefined ? [(o.from[0] + o.to[0]) / 2, (o.from[1] + o.to[1]) / 2] : o.at);
function moveOpening(o, v) {
  const m = p => [round(p[0] + v[0]), round(p[1] + v[1])];
  if (o.from !== undefined) { o.from = m(o.from); o.to = m(o.to); } else o.at = m(o.at);
}
/** The opening lies on the segment p → q. */
function sitsOn(o, p, q, tol = 12) {
  const { d, L } = edge([p, q], 0), c = openingCentre(o);
  const t = (c[0] - p[0]) * d[0] + (c[1] - p[1]) * d[1], off = Math.abs((c[0] - p[0]) * -d[1] + (c[1] - p[1]) * d[0]);
  if (off > tol || t < -ON_LINE || t > L + ON_LINE) return false;
  const e = ends(o);                                                  // drawn from … to: along the wall, not across it
  return !e || Math.abs((e[1][0] - e[0][0]) * -d[1] + (e[1][1] - e[0][1]) * d[0]) <= tol;
}

// ---------------------------------------------------------------- wall runs
/** The straight walls of the plan, joined across the rooms: { d, n, c, t0, t1, corners, rooms }. A point of the run is
 *  n·c + d·t; `corners` are the t of every corner on it (where another wall may start). Openings live on runs, not on
 *  the wall of one room: a passage can open on two rooms. */
export function wallRuns(rooms) {
  const lines = [];
  for (const r of rooms) if (r.raw.walls !== false) r.pts.forEach((_, i) => {
    let { p, q, L, d } = edge(r.pts, i); if (L < ON_LINE) return;
    if (d[0] < -1e-9 || (Math.abs(d[0]) <= 1e-9 && d[1] < 0)) { d = [-d[0], -d[1]]; [p, q] = [q, p]; }
    const n = [-d[1] + 0, d[0]], c = n[0] * p[0] + n[1] * p[1], t = v => d[0] * v[0] + d[1] * v[1];
    let l = lines.find(z => Math.abs(z.d[0] * d[1] - z.d[1] * d[0]) < 1e-3 && Math.abs(z.c - c) < ON_LINE);
    if (!l) lines.push(l = { d, n, c, spans: [] });
    l.spans.push({ t0: t(p), t1: t(q), key: r.key });
  });
  const out = [];
  for (const l of lines) {
    l.spans.sort((a, b) => a.t0 - b.t0); let run = null;
    for (const s of l.spans) {
      if (!run || s.t0 > run.t1 + ON_LINE) out.push(run = { d: l.d, n: l.n, c: l.c, t0: s.t0, t1: s.t1, corners: [], rooms: [] });
      run.t1 = Math.max(run.t1, s.t1); run.corners.push(s.t0, s.t1); if (!run.rooms.includes(s.key)) run.rooms.push(s.key);
    }
  }
  for (const u of out) { u.corners.sort((a, b) => a - b); u.corners = u.corners.filter((t, i) => !i || t - u.corners[i - 1] > ON_LINE); }
  return out;
}
export const runPoint = (u, t) => [round(u.n[0] * u.c + u.d[0] * t), round(u.n[1] * u.c + u.d[1] * t)];
const runAt = (u, p) => u.d[0] * p[0] + u.d[1] * p[1];
const runOff = (u, p) => Math.abs(u.n[0] * p[0] + u.n[1] * p[1] - u.c);
/** The wall run closest to a point, within `max` cm: { run, t, off } or null. */
export function nearestRun(runs, x, y, max = Infinity) {
  let best = null;
  for (const run of runs) {
    const P = [x, y], t = Math.max(run.t0, Math.min(run.t1, runAt(run, P))), q = [run.n[0] * run.c + run.d[0] * t, run.n[1] * run.c + run.d[1] * t], off = dist(P, q);
    if (off <= max && (!best || off < best.off)) best = { run, t, off };
  }
  return best;
}

// ---------------------------------------------------------------- places inside the rooms
const asList = v => (Array.isArray(v) ? v : v === undefined || v === null || v === false ? [] : [v]);
const idOf = x => (typeof x === 'string' ? x : x && x.entity);
/** The closest point to p that is inside the outline and at least m cm from its walls (as far as the room allows). */
export function insideRoom(pts, p, m = 6) {
  const inward = i => { const e = edge(pts, i), c = [(e.p[0] + e.q[0]) / 2, (e.p[1] + e.q[1]) / 2]; return pointInPolygon([c[0] + e.n[0] * 0.5, c[1] + e.n[1] * 0.5], pts) ? e.n : [-e.n[0], -e.n[1]]; };
  const wall = q => { let b = null; pts.forEach((_, i) => { const e = edge(pts, i), t = Math.max(0, Math.min(e.L, (q[0] - e.p[0]) * e.d[0] + (q[1] - e.p[1]) * e.d[1])), z = [e.p[0] + e.d[0] * t, e.p[1] + e.d[1] * t], d = dist(q, z);
    if (!b || d < b.d - 1e-6) b = { d, z, i }; }); return b; };
  let q = p;
  if (!pointInPolygon(q, pts)) { const w = wall(q), n = inward(w.i); q = [w.z[0] + n[0] * m, w.z[1] + n[1] * m]; }
  for (let k = 0; k < 4; k++) {
    let moved = false;
    pts.forEach((_, i) => { const e = edge(pts, i), n = inward(i), t = (q[0] - e.p[0]) * e.d[0] + (q[1] - e.p[1]) * e.d[1], off = (q[0] - e.p[0]) * n[0] + (q[1] - e.p[1]) * n[1];
      if (t > -m && t < e.L + m && off > -m && off < m - 1e-6) { q = [q[0] + n[0] * (m - off), q[1] + n[1] * (m - off)]; moved = true; } });
    if (!moved) break;
  }
  return pointInPolygon(q, pts) ? [round(q[0]), round(q[1])] : labelPoint(pts).map(round);
}
/** p moved onto the nearest wall of the outline when it is within tol: things that hang on walls (climate units). */
export function onWall(pts, p, tol, m = 6) {
  let b = null;
  pts.forEach((_, i) => { const e = edge(pts, i), t = (p[0] - e.p[0]) * e.d[0] + (p[1] - e.p[1]) * e.d[1], off = Math.abs((p[0] - e.p[0]) * e.n[0] + (p[1] - e.p[1]) * e.n[1]);
    if (t >= 0 && t <= e.L && off <= tol + m && (!b || off < b.off)) b = { off, q: [e.p[0] + e.d[0] * t, e.p[1] + e.d[1] * t] }; });
  return b ? insideRoom(pts, b.q, m) : insideRoom(pts, p, m);
}

// ---------------------------------------------------------------- the plan
const slug = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

export class PlanModel {
  constructor(config = {}) {
    this.base = clone(config);
    this.state = {
      rooms: (this.base.rooms || []).map((raw, i) => ({ raw, pts: outline(raw), key: String(raw.id ?? raw.area ?? `room_${i + 1}`),
        dirty: false, fresh: false })),
      openings: (this.base.openings || []).map(raw => ({ raw, dirty: false })),
    };
    this._past = []; this._next = [];
    this._first = JSON.stringify(this.state);
  }

  get rooms() { return this.state.rooms; }
  get openings() { return this.state.openings; }
  get changed() { return JSON.stringify(this.state) !== this._first; }
  get canUndo() { return this._past.length > 0; }
  get canRedo() { return this._next.length > 0; }
  index(key) { return this.rooms.findIndex(r => r.key === key); }
  room(key) { return this.rooms.find(r => r.key === key) || null; }
  name(r) { return r.raw.name ?? (this.areaName && this.areaName(r.raw.area)) ?? r.key; }

  // ---- history: a step is a whole gesture (a drag is one undo, however long)
  /** Runs a change as one undoable step; `fn` returns false to refuse it. */
  step(fn) {
    const before = JSON.stringify(this.state), was = this._places();
    if (fn() === false || JSON.stringify(this.state) === before) { this.state = JSON.parse(before); return false; }
    this._settle(was); this._push(before);
    return true;
  }
  _push(before) { this._past.push(before); if (this._past.length > HISTORY) this._past.shift(); this._next = []; }
  /** Starts a gesture: every drag() works on the plan as it was here. */
  begin() { this._base = JSON.stringify(this.state); }
  /** One frame of the gesture. A change that is refused leaves the last good one on screen. */
  drag(fn) {
    const last = this.state;
    this.state = JSON.parse(this._base);
    const was = this._places();
    if (fn() === false) { this.state = last; return false; }
    this._settle(was);
    return true;
  }
  end() {
    const b = this._base; this._base = null;
    if (b && JSON.stringify(this.state) !== b) { this._push(b); return true; }
    return false;
  }
  cancel() { if (this._base) { this.state = JSON.parse(this._base); this._base = null; } }
  undo() { if (!this.canUndo) return false; this._next.push(JSON.stringify(this.state)); this.state = JSON.parse(this._past.pop()); return true; }
  redo() { if (!this.canRedo) return false; this._past.push(JSON.stringify(this.state)); this.state = JSON.parse(this._next.pop()); return true; }

  _places() { return { rooms: this.rooms.map(r => [r.key, r.pts]), spots: this.spots() }; }
  /** After the walls moved: a lamp left outside comes back into its room, a climate unit hung on a wall goes with the wall. */
  _settle(was) {
    const m = this.half;
    for (const s of was.spots) {
      const x = this.spot(s.key, s.list, s.entity), own = this.room(s.key); if (!x || !own) continue;
      for (const f of s.at ? ['at'] : ['from', 'to']) {
        const p = s[f], host = was.rooms.find(([k, pts]) => k === s.key && pointInPolygon(p, pts)) || was.rooms.find(([, pts]) => pointInPolygon(p, pts));
        if (!host || !isPt(x[f]) || !same(x[f], p, 1e-6)) continue;                  // it was outside already, or it has moved with its room
        const now = this.room(host[0]), old = host[1];
        if (!now) { x[f] = insideRoom(own.pts, p, m); own.dirty = true; continue; }
        if (now.pts.length === old.length && now.pts.every((c, i) => same(c, old[i], 1e-6))) continue;
        let q = p;
        if (s.list === 'climate' && now.pts.length === old.length) old.forEach((_, i) => {
          const e = edge(old, i), g = edge(now.pts, i), t = (p[0] - e.p[0]) * e.d[0] + (p[1] - e.p[1]) * e.d[1], off = Math.abs((p[0] - e.p[0]) * e.n[0] + (p[1] - e.p[1]) * e.n[1]);
          if (t >= 0 && t <= e.L && off <= m + 3 && Math.abs(e.d[0] * g.d[0] + e.d[1] * g.d[1]) > 0.999) { const k = (g.p[0] - e.p[0]) * e.n[0] + (g.p[1] - e.p[1]) * e.n[1]; q = [q[0] + e.n[0] * k, q[1] + e.n[1] * k]; }
        });
        if (!pointInPolygon(q, now.pts) || same(insideRoom(old, p, m), p, 0.2)) q = insideRoom(now.pts, q, m);
        if (!same(q, p, 1e-6)) { x[f] = q.map(round); own.dirty = true; }
      }
    }
  }

  // ---- rooms
  _newKey(want = 'room') {
    let k = want, i = 2; const used = new Set(this.rooms.map(r => r.key));
    if (want === 'room') { i = 1; k = null; }
    while (k === null || used.has(k)) k = `${want}_${i++}`;
    return k;
  }

  /** Adds a rectangular room; returns its key, or null when it is too small. */
  addRoom(x, y, w, h, props = {}) {
    const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(p => p.map(round));
    if (!isValid(pts)) return null;
    const key = this._newKey();
    this.rooms.push({ raw: { name: `Room ${key.replace(/^room_/, '')}`, floor: 'wood', ...props, rect: asRect(pts) }, pts, key, dirty: true, fresh: true });
    return key;
  }

  /** A copy to the right of the room (without its area and devices: they belong to one room). */
  duplicate(key) {
    const r = this.room(key); if (!r) return null;
    const xs = r.pts.map(p => p[0]), w = Math.max(...xs) - Math.min(...xs), k = this._newKey();
    const raw = clone(r.raw);
    for (const f of ['id', 'area', 'entities', 'exclude_entities', 'lights', 'climate', 'temperature', 'humidity', 'label']) delete raw[f];
    raw.name = `${this.name(r)} 2`;
    this.rooms.push({ raw, pts: r.pts.map(p => [round(p[0] + w), p[1]]), key: k, dirty: true, fresh: true });
    return k;
  }

  /** Deletes a room, and the openings that no other room's wall holds. Returns how many openings went with it. */
  remove(key) {
    const i = this.index(key); if (i < 0) return 0;
    const [gone] = this.rooms.splice(i, 1);
    for (const r of this.rooms) {                                      // nothing may point to a room that is not there
      if (r.raw.part_of != null && String(r.raw.part_of) === key) delete r.raw.part_of;
      for (const c of Array.isArray(r.raw.climate) ? r.raw.climate : [r.raw.climate])
        if (c && Array.isArray(c.spread)) { c.spread = c.spread.filter(id => String(id) !== key); if (!c.spread.length) delete c.spread; }
    }
    const n = this.openings.length;
    this.state.openings = this.openings.filter(o => !this._holds(gone, o) || this.rooms.some(r => this._holds(r, o)));
    return n - this.openings.length;
  }
  /** A wall of the room holds the opening (an open area has no walls: a balcony does not hold the window beside it). */
  _holds(r, o) { return r.raw.walls !== false && r.pts.some((_, i) => sitsOn(o.raw, r.pts[i], r.pts[(i + 1) % r.pts.length])); }

  setProp(key, prop, value) {
    const r = this.room(key); if (!r) return false;
    if (value === undefined || value === null || value === '') delete r.raw[prop]; else r.raw[prop] = value;
    return true;
  }

  /** Moves a whole room, with its lamps, climate units, label and the openings of its own walls. */
  moveRoom(key, dx, dy) {
    const r = this.room(key), v = [dx, dy]; if (!r) return false;
    for (const o of this.openings)
      if (this._holds(r, o) && !this.rooms.some(q => q !== r && this._holds(q, o))) { moveOpening(o.raw, v); o.dirty = true; }
    const m = p => [round(p[0] + dx), round(p[1] + dy)];
    r.pts = r.pts.map(m); r.dirty = true;
    if (isPt(r.raw.label)) r.raw.label = m(r.raw.label);
    for (const list of [r.raw.lights, Array.isArray(r.raw.climate) ? r.raw.climate : [r.raw.climate]])
      for (const x of Array.isArray(list) ? list : []) if (x && typeof x === 'object')
        for (const f of ['at', 'from', 'to']) if (isPt(x[f])) x[f] = m(x[f]);
    return true;
  }

  /** Moves the wall i of a room by `by` cm along its normal. With `linked` the rooms on the other side follow. */
  moveWall(key, i, by, linked = true) {
    const r = this.room(key); if (!r) return false;
    const { p, q, n } = edge(r.pts, i), v = [n[0] * by, n[1] * by], todo = [[r, shiftEdge(r.pts, i, v)]];
    if (linked) for (const o of this.rooms) {
      if (o === r) continue;
      // the walls to move are found first: moving one changes the numbering of the others
      const hits = o.pts.map((c, k) => [c, o.pts[(k + 1) % o.pts.length]]).filter(([a, b]) => shared(a, b, p, q));
      let pts = o.pts;
      for (const [a, b] of hits) {
        const k = pts.findIndex((c, z) => same(c, a) && same(pts[(z + 1) % pts.length], b));
        if (k < 0) continue;
        const [t0, t1] = shared(a, b, p, q);
        pts = shiftSpan(pts, k, t0, t1, v);
      }
      if (hits.length) todo.push([o, pts]);
    }
    for (const [room, pts] of todo) if (!isValid(pts, Math.sign(polygonArea(room.pts)))) return false;
    // with the old outlines still in place: an opening stays when a wall that does not move holds it too
    const moved = new Set(todo.map(([room]) => room));
    const go = this.openings.filter(o => sitsOn(o.raw, p, q) && todo.some(([room]) => this._holds(room, o)) && !this.rooms.some(x => !moved.has(x) && this._holds(x, o)));
    for (const [room, pts] of todo) { room.pts = pts; room.dirty = true; }
    for (const o of go) { moveOpening(o.raw, v); o.dirty = true; }
    return true;
  }

  /** Moves a corner. Between two walls at a right angle both walls move and stay straight; `free` moves only the point. */
  moveCorner(key, i, dx, dy, { linked = true, free = false } = {}) {
    const r = this.room(key); if (!r) return false;
    const n = r.pts.length, h = (i - 1 + n) % n, a = edge(r.pts, h), b = edge(r.pts, i);
    if (!free && Math.abs(a.d[0] * b.d[0] + a.d[1] * b.d[1]) < 0.02) {
      const da = dx * a.n[0] + dy * a.n[1], db = dx * b.n[0] + dy * b.n[1];
      if (!this.moveWall(key, h, da, linked)) return false;
      const c = [b.p[0] + a.n[0] * da, b.p[1] + a.n[1] * da], k = this.room(key).pts.findIndex(p => same(p, c, 1));
      return k >= 0 && this.moveWall(key, k, db, linked);
    }
    const from = r.pts[i], to = [round(from[0] + dx), round(from[1] + dy)], todo = [];
    for (const o of linked ? this.rooms : [r]) {
      const k = o === r ? i : o.pts.findIndex(p => same(p, from, ON_LINE)); if (k < 0) continue;
      const pts = o.pts.map((p, z) => (z === k ? to : p));
      if (!isValid(pts, Math.sign(polygonArea(o.pts)))) return false;
      todo.push([o, k, pts]);
    }
    const done = new Set(), moved = new Set(todo.map(([o]) => o));
    for (const op of this.openings) if (this.rooms.some(x => !moved.has(x) && this._holds(x, op))) done.add(op);
    for (const [o, k, pts] of todo) for (const f of [o.pts[(k - 1 + o.pts.length) % o.pts.length], o.pts[(k + 1) % o.pts.length]])
      for (const op of this.openings) if (!done.has(op) && sitsOn(op.raw, f, from)) { done.add(op); this._turn(op, f, from, to); }
    for (const [o, , pts] of todo) { o.pts = pts; o.dirty = true; }
    return true;
  }
  /** An opening on the wall fixed → old keeps its distance from the fixed end when that wall becomes fixed → next. */
  _turn(op, fixed, old, next) {
    const a = edge([fixed, old], 0), b = edge([fixed, next], 0), o = op.raw;
    const m = p => { const t = Math.min(b.L, (p[0] - fixed[0]) * a.d[0] + (p[1] - fixed[1]) * a.d[1]);
      return [round(fixed[0] + b.d[0] * t), round(fixed[1] + b.d[1] * t)]; };
    if (o.from !== undefined) { o.from = m(o.from); o.to = m(o.to); } else o.at = m(o.at);
    op.dirty = true;
  }

  /** Sets the length of a wall by moving the wall after it. */
  /** A room as you measure it, from wall to wall: { pts, L: the length of each wall, area (cm²) }. In the YAML and in `pts` the
   *  outline runs along the middle of the walls. */
  inside(r) {
    const pts = innerOutline(r.pts, wallInsets(r.pts, this.rooms.filter(q => q.raw.walls !== false).map(q => q.pts), this.openings.map(o => o.raw).filter(o => o.type === 'opening'), this.half));
    return { pts, area: Math.abs(polygonArea(pts)), L: r.pts.map((_, i) => { const { d } = edge(r.pts, i), a = pts[i], b = pts[(i + 1) % pts.length]; return Math.max(0, (b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1]); }) };
  }
  /** Gives the wall i the length L measured inside the room. */
  setInsideLength(key, i, L, linked = true) {
    const r = this.room(key); return !!r && L > 0 && this.setWallLength(key, i, L + edge(r.pts, i).L - this.inside(r).L[i], linked);
  }
  setWallLength(key, i, L, linked = true) {
    const r = this.room(key); if (!r || !(L > 0)) return false;
    const n = r.pts.length, j = (i + 1) % n, w = edge(r.pts, i), next = edge(r.pts, j), by = L - w.L;
    if (Math.abs(by) < 0.05) return false;
    const k = w.d[0] * next.n[0] + w.d[1] * next.n[1];                 // how much of a step along i crosses the next wall
    if (Math.abs(k) < 0.2) return false;                                // the wall goes on straight: nothing to push
    return this.moveWall(key, j, by * k, linked);
  }

  /** Splits a wall in two: each half can then be moved on its own (an L-shaped room, a niche). Returns the new corner. */
  splitWall(key, i, t = 0.5) {
    const r = this.room(key); if (!r) return -1;
    const { p, d, L } = edge(r.pts, i); if (L < 40) return -1;
    r.pts = [...r.pts.slice(0, i + 1), [round(p[0] + d[0] * L * t), round(p[1] + d[1] * L * t)], ...r.pts.slice(i + 1)];
    r.dirty = true;
    return i + 1;
  }
  removeCorner(key, i) {
    const r = this.room(key); if (!r || r.pts.length < 4) return false;
    const pts = r.pts.filter((_, k) => k !== i);
    if (!isValid(pts)) return false;
    r.pts = pts; r.dirty = true;
    return true;
  }
  // ---- doors, windows and passages
  /** cm of wall that an opening leaves at a corner: half of the wall that meets it there. */
  get half() { return (+this.base.wall_thickness || DEFAULTS.wall_thickness) / 2; }
  /** The width a new opening of this type gets, and the one the card uses when the YAML gives none. */
  widthOf(type) { return type === 'window' ? +this.base.window_width || DEFAULTS.window_width : +this.base.door_width || DEFAULTS.door_width; }
  /** Where an opening is: { run, a, b } (t of its two ends on its wall run), or null when it is on no wall. */
  span(i, runs = wallRuns(this.rooms)) {
    const o = this.openings[i] && this.openings[i].raw; if (!o) return null;
    const c = openingCentre(o), e = ends(o); let best = null;
    for (const run of runs) {
      const off = e ? Math.max(runOff(run, e[0]), runOff(run, e[1])) : runOff(run, c), t = runAt(run, c);
      if (off > 12 || t < run.t0 - ON_LINE || t > run.t1 + ON_LINE || (best && off >= best.off)) continue;
      const w = (e ? Math.abs(runAt(run, e[1]) - runAt(run, e[0])) : o.width ?? this.widthOf(o.type || 'door')) / 2;
      best = { run, a: t - w, b: t + w, off };
    }
    return best;
  }
  /** The free pieces of a wall run, without the openings already there (except the one numbered `but`). */
  _gaps(run, runs, but = -1) {
    const m = this.half, same = u => u && u.run === run;
    let free = [[run.t0 + m, run.t1 - m]];
    this.openings.forEach((_, i) => { const s = i === but ? null : this.span(i, runs); if (!same(s)) return;
      free = free.flatMap(([a, b]) => [[a, Math.min(b, s.a)], [Math.max(a, s.b), b]]).filter(([a, b]) => b - a > 0.5); });
    return free;
  }
  /** Puts the opening on t = a … b of a run, in the form it was written in. */
  _put(i, run, a, b) {
    const o = this.openings[i], q = o.raw, w = round(b - a);
    if (q.from !== undefined) { const flip = runAt(run, q.from) > runAt(run, q.to), e = [runPoint(run, a), runPoint(run, b)]; [q.from, q.to] = flip ? e.reverse() : e; }
    else {                                                              // half a millimetre: the middle of two tenths, so that neither end moves
      q.at = [0, 1].map(k => Math.round((run.n[k] * run.c + run.d[k] * (round(a) + round(b)) / 2) * 20) / 20 + 0); if (q.width !== undefined || w !== this.widthOf(q.type || 'door')) q.width = w;
    }
    o.dirty = true;
  }

  /** Adds an opening on the wall closest to (x, y), as near as the free wall allows; narrower where there is little room.
   *  Returns its number, or -1 when no wall is within `max` cm or it does not fit. */
  addOpening(type, x, y, max = 60, snap = null) {
    const runs = wallRuns(this.rooms), hit = nearestRun(runs, x, y, max); if (!hit) return -1;
    const want = this.widthOf(type), gaps = this._gaps(hit.run, runs).filter(([a, b]) => b - a >= Math.min(want, 40));
    if (!gaps.length) return -1;
    const away = ([a, b]) => Math.max(0, a - hit.t, hit.t - b), g = gaps.reduce((m, q) => (away(q) < away(m) ? q : m)), w = Math.min(want, g[1] - g[0]);
    let t = snap ? snap(hit.run, hit.t, w) : hit.t; t = Math.max(g[0] + w / 2, Math.min(g[1] - w / 2, t));
    this.openings.push({ raw: { type, at: runPoint(hit.run, t) }, dirty: true });
    const i = this.openings.length - 1; if (round(w) !== want) this.openings[i].raw.width = round(w);
    return i;
  }
  removeOpening(i) { if (!this.openings[i]) return false; this.openings.splice(i, 1); return true; }

  /** Moves an opening towards (x, y): along its wall, or onto another one that is close enough. */
  slideOpening(i, x, y, max = 60, snap = null) {
    const runs = wallRuns(this.rooms), s = this.span(i, runs), hit = nearestRun(runs, x, y, max);
    const run = hit ? hit.run : s && s.run; if (!run) return false;
    const w = s ? s.b - s.a : this.openings[i].raw.width ?? this.widthOf(this.openings[i].raw.type || 'door');
    let t = Math.max(run.t0, Math.min(run.t1, runAt(run, [x, y]))); if (snap) t = snap(run, t, w);
    const gaps = this._gaps(run, runs, i).filter(([a, b]) => b - a >= w - 0.1); if (!gaps.length) return false;
    const spot = ([a, b]) => Math.max(a + w / 2, Math.min(b - w / 2, t)), c = gaps.map(spot).reduce((m, q) => (Math.abs(q - t) < Math.abs(m - t) ? q : m));
    this._put(i, run, c - w / 2, c + w / 2);
    return true;
  }
  /** Moves one end (0: the first along the wall, 1: the other); the other end stays. */
  stretchOpening(i, end, t) {
    const runs = wallRuns(this.rooms), s = this.span(i, runs); if (!s) return false;
    const fix = end ? s.a : s.b, g = this._gaps(s.run, runs, i).find(([a, b]) => fix >= a - 0.6 && fix <= b + 0.6); if (!g) return false;
    if (end) this._put(i, s.run, fix, Math.min(g[1], Math.max(fix + MIN_OPENING, t))); else this._put(i, s.run, Math.max(g[0], Math.min(fix - MIN_OPENING, t)), fix);
    return true;
  }
  /** A typed width: from the middle, pushed away from what is in the way. Refused when the wall is too short. */
  setOpeningWidth(i, w) {
    const runs = wallRuns(this.rooms), s = this.span(i, runs); if (!s || !(w >= MIN_OPENING)) return false;
    const c = (s.a + s.b) / 2, g = this._gaps(s.run, runs, i).find(([a, b]) => c >= a - 0.6 && c <= b + 0.6 && b - a >= w - 0.05); if (!g) return false;
    const t = Math.max(g[0] + w / 2, Math.min(g[1] - w / 2, c)); this._put(i, s.run, t - w / 2, t + w / 2);
    return true;
  }
  /** What the screen says about an opening: its width, the wall left on the two sides (as measured inside the room,
   *  from the face of the wall that makes the corner) and the rooms it joins. */
  openingInfo(i) {
    const s = this.span(i); if (!s) return null;
    const { run, a, b } = s, m = this.half, before = run.corners.filter(t => t <= a + 0.6).pop() ?? run.t0, after = run.corners.find(t => t >= b - 0.6) ?? run.t1;
    const mid = runPoint(run, (a + b) / 2), side = k => this.rooms.find(r => pointInPolygon([mid[0] + run.n[0] * k * 14, mid[1] + run.n[1] * k * 14], r.pts));
    return { run, a, b, width: round(b - a), left: round(Math.max(0, a - before - m)), right: round(Math.max(0, after - b - m)), before, after, rooms: [side(-1), side(1)].filter(Boolean).map(r => r.key) };
  }
  /** Typed distance from the corner on one side (0 or 1), measured inside the room. */
  setOpeningGap(i, side, v) {
    const f = this.openingInfo(i); if (!f || !(v >= 0)) return false;
    const w = f.b - f.a, a = side ? f.after - this.half - v - w : f.before + this.half + v;
    const runs = wallRuns(this.rooms), run = this.span(i, runs).run, g = this._gaps(run, runs, i).find(([p, q]) => a >= p - 0.6 && a + w <= q + 0.6); if (!g) return false;
    this._put(i, run, a, a + w);
    return true;
  }
  /** Changes an option. A window that becomes a door loses what only windows have. */
  setOpening(i, prop, value) {
    const o = this.openings[i]; if (!o) return false;
    if (prop === 'type') {
      if (!OPENING_TYPES.includes(value)) return false;
      const s = this.span(i); o.raw.type = value; if (value !== 'window') for (const f of ONLY_WINDOWS) delete o.raw[f];
      if (s && o.raw.from === undefined) this._put(i, s.run, s.a, s.b);             // the default width is another: this one keeps its own
    } else if (value === undefined || value === null || value === '') delete o.raw[prop]; else o.raw[prop] = value;
    return true;
  }

  // ---- devices: their place on the plan, and what a room hides. A device belongs to a room by its Home Assistant area.
  /** What has a place: { key, list: 'lights' | 'climate', entity, at } or, for an LED strip, { …, from, to }. */
  spots() {
    const out = [];
    for (const r of this.rooms) for (const list of ['lights', 'climate']) for (const x of asList(r.raw[list]))
      if (x && typeof x === 'object') { if (isPt(x.at)) out.push({ key: r.key, list, entity: x.entity, at: x.at }); else if (list === 'lights' && isPt(x.from) && isPt(x.to)) out.push({ key: r.key, list, entity: x.entity, from: x.from, to: x.to }); }
    return out;
  }
  /** The YAML item of an entity in a room's list, when it is one with options; else null. */
  spot(key, list, entity) { const r = this.room(key), x = r && asList(r.raw[list]).find(q => idOf(q) === entity); return x && typeof x === 'object' ? x : null; }
  _setList(r, list, arr) { if (!arr.length) delete r.raw[list]; else r.raw[list] = arr.length === 1 && r.raw[list] && !Array.isArray(r.raw[list]) ? arr[0] : arr; }

  /** Gives a device its place. The first lamp of a room keeps the others of the area glowing (`area` in the list);
   *  the first climate unit keeps the `others` of the room. */
  place(key, list, entity, p, others = []) {
    const r = this.room(key); if (!r) return false;
    const arr = r.raw[list] === undefined ? (list === 'lights' ? [AREA] : others.filter(id => id !== entity)) : [...asList(r.raw[list])], i = arr.findIndex(x => idOf(x) === entity);
    const { at, from, to, ...rest } = i >= 0 && typeof arr[i] === 'object' ? arr[i] : { entity }, item = { ...rest, at: p.map(round) };
    if (i >= 0) arr[i] = item; else arr.push(item);
    this._setList(r, list, arr);
    return true;
  }
  /** Takes the place away: a lamp lights the whole room again, a unit blows from the middle. `area`: the entities of the
   *  room's area; when nothing else is set, the option goes away. */
  unplace(key, list, entity, area = []) {
    const r = this.room(key); if (!r || !this.spot(key, list, entity)) return false;
    let arr = asList(r.raw[list]).flatMap(x => (idOf(x) !== entity ? [x] : list === 'lights' && asList(r.raw.lights).includes(AREA) && area.includes(entity) ? [] : [entity]));
    const plain = arr.every(x => typeof x === 'string');
    if (list === 'lights' && arr.length === 1 && arr[0] === AREA) arr = [];
    if (list === 'climate' && plain) { const all = area.filter(id => id.startsWith('climate.')); if (all.length === arr.length && all.every(id => arr.includes(id))) arr = []; }
    this._setList(r, list, arr);
    return true;
  }
  /** Moves a placed device; `end` ('from' | 'to') moves one end of a strip. */
  moveSpot(key, list, entity, p, end = null) {
    const x = this.spot(key, list, entity); if (!x) return false;
    if (end) { x[end] = p.map(round); return true; }
    if (isPt(x.at)) { x.at = p.map(round); return true; }
    const c = [(x.from[0] + x.to[0]) / 2, (x.from[1] + x.to[1]) / 2], v = [p[0] - c[0], p[1] - c[1]];
    x.from = [round(x.from[0] + v[0]), round(x.from[1] + v[1])]; x.to = [round(x.to[0] + v[0]), round(x.to[1] + v[1])];
    return true;
  }
  setSpot(key, list, entity, prop, value) {
    const x = this.spot(key, list, entity); if (!x) return false;
    if (value === undefined || value === null || value === '') delete x[prop]; else x[prop] = value;
    return true;
  }
  /** A lamp becomes an LED strip (one metre along the nearest wall) or a lamp again. */
  setStrip(key, entity, on) {
    const r = this.room(key), x = this.spot(key, 'lights', entity); if (!x || on === !isPt(x.at)) return false;
    if (on) {
      const p = x.at, e = r.pts.map((_, i) => edge(r.pts, i)).reduce((a, b) => { const f = q => Math.abs((p[0] - q.p[0]) * q.n[0] + (p[1] - q.p[1]) * q.n[1]); return f(b) < f(a) ? b : a; }), d = e.d[0] < -1e-9 || (Math.abs(e.d[0]) < 1e-9 && e.d[1] < 0) ? [-e.d[0], -e.d[1]] : e.d;
      delete x.at; x.from = insideRoom(r.pts, [p[0] - d[0] * 50, p[1] - d[1] * 50], this.half); x.to = insideRoom(r.pts, [p[0] + d[0] * 50, p[1] + d[1] * 50], this.half);
    } else { x.at = [round((x.from[0] + x.to[0]) / 2), round((x.from[1] + x.to[1]) / 2)]; delete x.from; delete x.to; }
    return true;
  }
  /** The other rooms that the air of a unit reaches. */
  setSpread(key, entity, room, on) {
    const x = this.spot(key, 'climate', entity); if (!x || room === key) return false;
    const l = (x.spread || []).map(String).filter(k => k !== room); if (on) l.push(room);
    if (l.length) x.spread = l; else delete x.spread;
    return true;
  }
  isHidden(key, entity) { const w = this.room(key).raw; return Array.isArray(w.entities) ? !w.entities.some(x => idOf(x) === entity) : asList(w.exclude_entities).includes(entity); }
  /** Hides or shows an entity in the room's panel. A room with its own `entities` list loses or gains the item. */
  hide(key, entity, on) {
    const r = this.room(key); if (!r || this.isHidden(key, entity) === on) return false;
    if (Array.isArray(r.raw.entities)) { r.raw.entities = on ? r.raw.entities.filter(x => idOf(x) !== entity) : [...r.raw.entities, entity]; return true; }
    const l = asList(r.raw.exclude_entities).filter(id => id !== entity); if (on) l.push(entity);
    if (l.length) r.raw.exclude_entities = l; else delete r.raw.exclude_entities;
    return true;
  }

  clear() { this.state.rooms = []; this.state.openings = []; }
  /** Drops the openings that are on no wall. */
  dropLoose() { const l = new Set(this.loose()); this.state.openings = this.openings.filter((_, i) => !l.has(i)); return l.size; }

  // ---- checks
  /** Indexes of the openings that the card would refuse (on no room edge). */
  loose() {
    if (!this.openings.length) return [];
    if (!this.rooms.length) return this.openings.map((_, i) => i);
    const cfg = this.toConfig(), bad = [];
    this.openings.forEach((o, i) => {
      const { id, ...raw } = o.raw;
      try { buildPlan(normalizeConfig({ ...cfg, openings: [raw] })); } catch (e) { bad.push(i); }
    });
    return bad;
  }
  /** Pairs of room keys that share floor. */
  overlaps() {
    const out = [], R = this.rooms;
    for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) if (overlap(R[i].pts, R[j].pts)) out.push([R[i].key, R[j].key]);
    return out;
  }
  /** The message of the first problem that would stop the card, or null. */
  problem() {
    if (!this.rooms.length) return 'Draw at least one room';
    try { buildPlan(normalizeConfig(this.toConfig())); return null; } catch (e) { return String(e.message || e).replace(/^floorplan-3d-card: /, ''); }
  }

  // ---- back to the card's configuration
  toConfig() {
    const refs = new Set();                                             // rooms named by others: their id must not change
    for (const r of this.rooms) {
      if (r.raw.part_of != null) refs.add(String(r.raw.part_of));
      for (const c of Array.isArray(r.raw.climate) ? r.raw.climate : [r.raw.climate]) if (c && Array.isArray(c.spread)) c.spread.forEach(id => refs.add(String(id)));
    }
    const used = new Set(this.rooms.filter(r => !r.fresh).map(r => r.key)), renamed = new Map();
    const rooms = this.rooms.map((r, i) => {
      const raw = r.dirty ? this._write(r) : clone(r.raw);
      if (r.fresh) {                                                    // a new room gets a readable id from its name
        const base = slug(raw.name || raw.area || r.key) || r.key; let id = base, k = 2;
        while (used.has(id)) id = `${base}_${k++}`;
        used.add(id); renamed.set(r.key, id);
        const { id: _, ...rest } = raw;
        return { id, ...rest };
      }
      if (String(raw.id ?? raw.area ?? `room_${i + 1}`) !== r.key && refs.has(r.key)) return { id: r.key, ...raw };
      return raw;
    });
    for (const r of rooms) {
      if (renamed.has(r.part_of)) r.part_of = renamed.get(r.part_of);
      for (const c of Array.isArray(r.climate) ? r.climate : [r.climate]) if (c && Array.isArray(c.spread)) c.spread = c.spread.map(id => renamed.get(id) ?? id);
    }
    const out = {};
    for (const k of Object.keys(this.base)) out[k] = k === 'rooms' ? rooms : k === 'openings' ? this.openings.map(o => clone(o.raw)) : clone(this.base[k]);
    if (!('rooms' in out)) out.rooms = rooms;
    if (!('openings' in out) && this.openings.length) out.openings = this.openings.map(o => clone(o.raw));
    return out;
  }
  /** The room with its new outline, in the place of the old one: `rect` stays `rect` while it can. */
  _write(r) {
    const pts = tidy(r.pts, true), rect = asRect(pts), out = {}; let put = false;
    const shape = () => { put = true; if (rect && r.raw.points === undefined) out.rect = rect; else out.points = pts.map(p => [...p]); };
    for (const k of Object.keys(r.raw)) { if (k === 'rect' || k === 'points') { if (!put) shape(); } else out[k] = clone(r.raw[k]); }
    if (!put) shape();
    return out;
  }
}

// ---------------------------------------------------------------- snapping
/** The closest candidate within tol, else the grid; { v, hit } (hit: the candidate, for the guide line). */
export function snapValue(v, candidates, tol, step) {
  let best = null;
  for (const c of candidates) { const d = Math.abs(c - v); if (d <= tol && (best === null || d < Math.abs(best - v))) best = c; }
  if (best !== null) return { v: best, hit: best };
  return { v: step ? Math.round(v / step) * step : round(v), hit: null };
}
/** The x and y of every corner of the other rooms. */
export function snapLines(rooms, exceptKey) {
  const xs = new Set(), ys = new Set();
  for (const r of rooms) if (r.key !== exceptKey) for (const [x, y] of r.pts) { xs.add(x); ys.add(y); }
  return { xs: [...xs], ys: [...ys] };
}
/** Snaps the move (dx, dy) of a room so that one of its walls meets a line of the others. */
export function snapMove(pts, dx, dy, lines, tol, step) {
  const one = (axis, d, cand) => {
    let best = null;
    for (const v of new Set(pts.map(p => p[axis]))) for (const c of cand) {
      const off = c - (v + d); if (Math.abs(off) <= tol && (!best || Math.abs(off) < Math.abs(best.off))) best = { off, hit: c };
    }
    if (best) return { d: round(d + best.off), hit: best.hit };
    const lo = Math.min(...pts.map(p => p[axis]));
    return { d: step ? round(Math.round((lo + d) / step) * step - lo) : round(d), hit: null };
  };
  const x = one(0, dx, lines.xs), y = one(1, dy, lines.ys);
  return { dx: x.d, dy: y.d, gx: x.hit, gy: y.hit };
}
/** v rounded so that a room that starts at `from` has a round measure inside; `walls`: what its two walls take away. */
export function snapSize(v, from, candidates, tol, step, walls) {
  const s = snapValue(v, candidates, tol, 0); if (s.hit !== null || !step) return s;
  const way = v < from ? -1 : 1; return { v: round(from + way * (walls + Math.max(0, Math.round((Math.abs(v - from) - walls) / step)) * step)), hit: null };
}
/** The move, near `by`, that gives a round inside length to the longer of the walls it stretches (`grow`: cm gained per cm). */
function roundStep(by, step, ends) {
  const e = ends.filter(q => Math.abs(q.grow) > 0.99).sort((a, b) => b.L - a.L)[0];
  return e ? round((Math.round((e.L + by * e.grow) / step) * step - e.L) * e.grow) : Math.round(by / step) * step;
}
/** The walls before and after the wall i: how much each grows when it moves 1 cm along its normal. */
function sides(pts, i, L) {
  const n = pts.length, h = (i - 1 + n) % n, j = (i + 1) % n, w = edge(pts, i).n, a = edge(pts, h).d, b = edge(pts, j).d;
  return [{ L: L[h], grow: a[0] * w[0] + a[1] * w[1] }, { L: L[j], grow: -(b[0] * w[0] + b[1] * w[1]) }];
}
/** Snaps a square corner: on the lines of the others, else so that its two walls have a round measure inside. */
export function snapCorner(pts, i, dx, dy, lines, tol, step, L) {
  const n = pts.length, h = (i - 1 + n) % n, a = edge(pts, h).d, b = edge(pts, i).d, c = pts[i];
  const one = (axis, d) => {
    const cand = (axis ? lines.ys : lines.xs).filter(q => Math.abs(q - c[axis]) > ON_LINE), s = snapValue(c[axis] + d, cand, tol, 0); if (s.hit !== null || !step) return s;
    const ends = [{ L: L[h], grow: a[axis] }, { L: L[i], grow: -b[axis] }];
    return ends.some(q => Math.abs(q.grow) > 0.99) ? { v: round(c[axis] + roundStep(d, step, ends)), hit: null } : snapValue(c[axis] + d, cand, tol, step);
  };
  const x = one(0, dx), y = one(1, dy); return { dx: round(x.v - c[0]), dy: round(y.v - c[1]), gx: x.hit, gy: y.hit };
}
/** Snaps the move of a wall (cm along its normal); only upright walls meet the lines of the others. With `L` (the inside length
 *  of each wall) the room gets a round measure inside, without it the wall goes on the grid. */
export function snapWall(pts, i, by, lines, tol, step, L = null) {
  const { p, n } = edge(pts, i), axis = Math.abs(n[0]) > 0.999 ? 0 : Math.abs(n[1]) > 0.999 ? 1 : -1;
  if (axis < 0) return { by: step ? (L ? roundStep(by, step, sides(pts, i, L)) : Math.round(by / step) * step) : round(by), gx: null, gy: null };
  const s = snapValue(p[axis] + by * n[axis], (axis ? lines.ys : lines.xs).filter(c => Math.abs(c - p[axis]) > ON_LINE), tol, L ? 0 : step);
  if (L && step && s.hit === null) return { by: roundStep(by, step, sides(pts, i, L)), gx: null, gy: null };
  return { by: round((s.v - p[axis]) * n[axis]), gx: axis ? null : s.hit, gy: axis ? s.hit : null };
}

export const runT = runAt;
/** Snaps the middle of an opening `w` wide: to the middle of the wall between two corners, else to a round distance from the corner
 *  (measured inside the room, `m` = half of the wall that makes it). */
export function snapOpening(run, t, w, tol, step, m = 6) {
  const lo = run.corners.filter(c => c <= t).pop() ?? run.t0, hi = run.corners.find(c => c > lo + ON_LINE && c >= t) ?? run.t1, mid = (lo + hi) / 2;
  if (Math.abs(mid - t) <= tol) return mid;
  return step ? lo + m + w / 2 + Math.round((t - w / 2 - m - lo) / step) * step : t;
}

// ---------------------------------------------------------------- what is under the pointer
/** The opening at (x, y), and which part of it: { kind: 'opening', o } or, for the selected one, { kind: 'end', o, end }. */
export function hitOpening(model, x, y, selected, rc, rw) {
  const runs = wallRuns(model.rooms); let best = null;
  model.openings.forEach((_, i) => {
    const s = model.span(i, runs); if (!s) return;
    const at = runAt(s.run, [x, y]), third = (s.b - s.a) * 0.3;       // on a narrow door the middle must stay free to drag it
    if (i === selected) for (const [end, t] of [[0, s.a], [1, s.b]]) if (end ? at > s.b - third : at < s.a + third) { const d = dist([x, y], runPoint(s.run, t)); if (d <= rc && (!best || best.kind !== 'end' || d < best.d)) best = { kind: 'end', o: i, end, d }; }
    if (best && best.kind === 'end') return;
    const t = Math.max(s.a, Math.min(s.b, at)), d = dist([x, y], runPoint(s.run, t));
    if (d <= rw && (!best || d < best.d || i === selected)) best = { kind: 'opening', o: i, d };
  });
  return best;
}
/** The placed device at (x, y): { kind: 'dev', key, list, entity, end } (end: 'from' | 'to' of the selected strip). */
export function hitSpot(model, x, y, selected, reach) {
  let best = null; const P = [x, y];
  for (const s of model.spots()) {
    const { key, list, entity } = s, me = selected && selected.key === key && selected.list === list && selected.entity === entity;
    const add = (d, end = null) => { if (d <= reach && (!best || d < best.d || (me && d <= best.d + 1e-6))) best = { kind: 'dev', key, list, entity, end, d }; };
    if (s.at) { add(dist(s.at, P)); continue; }
    const { d, L } = edge([s.from, s.to], 0), t = Math.max(0, Math.min(L, (x - s.from[0]) * d[0] + (y - s.from[1]) * d[1])), third = L * 0.3;
    if (me && t < third) add(dist(s.from, P), 'from'); else if (me && t > L - third) add(dist(s.to, P), 'to'); else add(dist(P, [s.from[0] + d[0] * t, s.from[1] + d[1] * t]));
  }
  return best;
}

/** Between a corner or wall of the selected room and an opening under the same pointer: the corner only when it is really that,
 *  the wall where its handle is drawn (the middle: a wide passage may cover the whole wall). */
export function nearer(hit, opening, reach) {
  if (!opening || !hit) return opening || hit;
  if (hit.kind === 'corner') return hit.d < reach * 0.4 || hit.d < opening.d ? hit : opening;
  return hit.kind === 'wall' && hit.m < reach * 1.5 ? hit : opening;
}

/** What a tap at (x, y) means: a corner or a wall of the selected room first, then the room under it.
 *  `rc` and `rw` are the reach of corners and walls in cm. */
export function hitTest(rooms, x, y, selected, rc, rw) {
  const s = rooms.find(r => r.key === selected), P = [x, y];
  if (s) {
    let best = null;
    s.pts.forEach((p, i) => { const d = dist(p, P); if (d <= rc && (!best || d < best.d)) best = { kind: 'corner', key: s.key, i, d }; });
    if (best) return best;
    s.pts.forEach((p, i) => {
      const { d, L } = edge(s.pts, i), t = Math.max(0, Math.min(L, (x - p[0]) * d[0] + (y - p[1]) * d[1]));
      const off = dist(P, [p[0] + d[0] * t, p[1] + d[1] * t]);
      if (off <= rw && (!best || off < best.d)) best = { kind: 'wall', key: s.key, i, d: off, m: Math.abs(t - L / 2) };
    });
    if (best) return best;
    if (pointInPolygon(P, s.pts)) return { kind: 'room', key: s.key };
  }
  for (let i = rooms.length - 1; i >= 0; i--) if (pointInPolygon(P, rooms[i].pts)) return { kind: 'room', key: rooms[i].key };
  return null;
}
