// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* Floorplan 3D Card — the weather sky behind the plan, and the weather facts on screen.
 *
 * The sky has two levels: a base from the sun (day, golden hour, twilight, night, from sun.sun) and a
 * weather layer on top (the condition of a weather entity). Clouds and fog are drawn once, from fractal
 * noise lit from above, on a few large canvases that CSS slides across; rain, snow and hail use a 2D
 * canvas, at about 24 frames per second and only while they fall. Nothing moves while the card is hidden or `sky: static`, and
 * prefers-reduced-motion is respected.
 */

// sky gradient of each moment of the day, top → bottom
const PHASES = {
  day:      ['#3f6aa8', '#6489bd', '#8fa9cc'],
  golden:   ['#4a6ea6', '#9aa6bd', '#e8b98f'],
  twilight: ['#2b3a6b', '#6a6794', '#b9868f'],
  night:    ['#05070d', '#0d1428', '#1b2444'],
};
// the same moments under a covered sky (rain, overcast)
const GREY = {
  day:      ['#4b5568', '#566072', '#5d6678'],
  golden:   ['#4d5567', '#6a6a74', '#8a7d7a'],
  twilight: ['#262c40', '#3e3f55', '#5b5463'],
  night:    ['#07090e', '#0e121b', '#171c27'],
};
const FOGGY = {
  day: ['#9aa3ad', '#b6bcc3', '#cfd3d7'], golden: ['#a29e9f', '#bdb3ad', '#d3c2b5'],
  twilight: ['#4b4f63', '#6a6a7c', '#8a8290'], night: ['#151922', '#1f2430', '#2a303c'],
};
const SNOWY = {
  day: ['#7d8ca0', '#9aa7b6', '#b9c3ce'], golden: ['#878ea0', '#a6a8b5', '#c4bcbc'],
  twilight: ['#323a55', '#4f5470', '#6e6c80'], night: ['#0b0f18', '#151b29', '#20283a'],
};

// what each Home Assistant condition does to the sky
//   cover: 0..1 how much the sky turns grey; cloud: the look of the clouds (CLOUDS); sun, stars: shown
//   or not; fall: particles; flash: lightning; speed: cloud speed (1 = calm)
export const CONDITIONS = {
  'sunny':           { cover: 0,    cloud: 'cirrus', sun: 1,   stars: 1 },
  'clear-night':     { cover: 0,    cloud: null,     sun: 1,   stars: 1 },
  'partlycloudy':    { cover: 0.08, cloud: 'soft',   sun: 0.8, stars: 0.7 },
  'cloudy':          { cover: 0.6,  cloud: 'grey',   sun: 0,   stars: 0 },
  'fog':             { sky: FOGGY,  cloud: 'fog',    sun: 0.12, stars: 0 },
  'rainy':           { cover: 1,    cloud: 'dark',   sun: 0,   stars: 0, fall: 'rain' },
  'lightning-rainy': { cover: 1,    cloud: 'storm',  sun: 0,   stars: 0, fall: 'pour', flash: 1, dim: 0.16, speed: 1.6 },
  'snowy':           { sky: SNOWY,  cloud: 'snow',   sun: 0,   stars: 0, fall: 'snow' },
  'hail':            { cover: 1,    cloud: 'storm',  sun: 0,   stars: 0, fall: 'hail', dim: 0.1 },
  'exceptional':     { cover: 0.6,  cloud: 'grey',   sun: 0,   stars: 0, tint: 'rgba(180,110,40,.22)' },
};
// the other states of Home Assistant use the nearest scene
const CLEAR = { cover: 0, cloud: null, sun: 1, stars: 1 };
export const ALIASES = { 'windy': 'sunny', 'windy-variant': 'cloudy', 'pouring': 'rainy',
  'lightning': 'lightning-rainy', 'snowy-rainy': 'snowy' };
// The looks of the clouds. fx, fy: size of the noise (cells per tile: low = big shapes); warp: how much it
// curls; lo, hi: density where a cloud starts and where it is full (lower lo = more sky covered);
// top, bot: where the band fades out (0 = top of the sky, 1 = bottom), fade: how long the top one is; a: opacity; tone: 0 bright … 1 heavy;
// h: height of the layer (of the sky); layers: [scale, opacity, seconds to cross, offset] from far to near
const CLOUDS = {
  cirrus: { fx: 4, fy: 9,  warp: 0.55, lo: 0.47, hi: 0.86, top: 0.02, bot: 0.85, a: 0.62, tone: 0,    h: 0.62, layers: [[1, 1, 420, 0.1]] },
  soft:   { fx: 8, fy: 4,  warp: 0.3,  lo: 0.50, hi: 0.63, top: 0,    bot: 0.92, a: 0.97, tone: 0.05, h: 0.62, layers: [[0.62, 0.6, 520, 0.55], [1, 1, 300, 0.05]] },
  grey:   { fx: 7, fy: 4,  warp: 0.35, lo: 0.33, hi: 0.58, top: -1,   bot: 0.95, a: 0.95, tone: 0.42, h: 0.78, layers: [[0.7, 0.8, 480, 0.4], [1, 0.9, 280, 0]] },
  dark:   { fx: 6, fy: 4,  warp: 0.4,  lo: 0.28, hi: 0.56, top: -1,   bot: 0.95, a: 0.95, tone: 0.72, h: 0.72, layers: [[0.7, 0.85, 380, 0.4], [1, 0.9, 220, 0]] },
  storm:  { fx: 6, fy: 4,  warp: 0.5,  lo: 0.24, hi: 0.54,  top: -1,   bot: 0.97, a: 0.97, tone: 0.95, h: 0.8,  layers: [[0.7, 0.9, 300, 0.4], [1, 0.95, 180, 0]] },
  snow:   { fx: 4, fy: 3,  warp: 0.35, lo: 0.3,  hi: 0.75, top: -1,   bot: 0.95, a: 0.85, tone: 0.3,  h: 0.75, layers: [[1, 0.95, 360, 0.2]] },
  fog:    { fx: 4, fy: 5,  warp: 0.6,  lo: 0.36, hi: 0.72, top: 0, fade: 0.55, bot: 2, a: 0.8, tone: 0.05, h: 1,    layers: [[1.3, 0.75, 300, 0.3], [1, 0.7, 170, 0]] },
};
// light and shadow of a cloud at each moment of the day: bright cloud → heavy cloud (tone 0 → 1)
const CLOUD_LIGHT = {
  day:      { lit: ['#ffffff', '#8d97a6'], shade: ['#a9bbd6', '#39424f'] },
  golden:   { lit: ['#fff0dc', '#a08f86'], shade: ['#b29aa6', '#43404b'] },
  twilight: { lit: ['#c6a3ba', '#57546c'], shade: ['#5a5680', '#23253a'] },
  night:    { lit: ['#48526b', '#2f3646'], shade: ['#151b2d', '#0b0e16'] },
};
// particles: count per 1000 px of width, speed px/s, slant (px of x per px of y); every kind falls in three
// depths, far to near: [share of the count, size, speed, opacity]
const FALL = {
  rain:  { n: 190, v: 900,  slant: 0.12, len: 22, w: 1.1, color: '222,230,245', op: 0.5 },
  pour:  { n: 380, v: 1300, slant: 0.22, len: 32, w: 1.3, color: '222,230,245', op: 0.55 },
  snow:  { n: 150, v: 55,   slant: 0,    r: 2.4, color: '255,255,255', op: 0.95 },
  hail:  { n: 130, v: 950,  slant: 0.05, r: 1.9, color: '240,245,255', op: 0.95 },
};
const DEPTHS = [[0.55, 0.5, 0.62, 0.45], [0.32, 0.8, 0.85, 0.75], [0.13, 1.35, 1.15, 1]];

const CSS = `
  .sky{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:0}
  .sky > *, .sky .stars{position:absolute;inset:0}
  .sky .g{transition:opacity 2.5s ease}
  .sky .sun{transition:opacity 2.5s ease}
  .sky .starbox{transition:opacity 2.5s ease}
  .sky .stars.b{animation:sky-tw 5.5s ease-in-out infinite alternate}
  .sky .stars.a{animation:sky-tw 7s ease-in-out infinite alternate-reverse}
  @keyframes sky-tw{from{opacity:.25}to{opacity:1}}
  .sky .starbox.off .stars{animation:none}
  .sky .cl{position:absolute;left:0;top:0;display:flex;animation:sky-drift linear infinite;will-change:transform}
  .sky .cl > canvas{position:static;inset:auto;flex:none;display:block;height:100%}   /* the card places its own canvas absolutely */
  @keyframes sky-drift{from{transform:translate3d(0,0,0)}to{transform:translate3d(var(--tile),0,0)}}
  .sky .clouds,.sky .bolt{transition:opacity 2.5s ease}
  .sky .grain{opacity:.5}   /* a hint of noise: smooth gradients show bands on most screens */
  .sky .flash,.sky .bolt{opacity:0}
  .sky .flash.on,.sky .bolt.on{animation:sky-flash .9s ease-out}
  @keyframes sky-flash{0%{opacity:0}6%{opacity:1}14%{opacity:.25}22%{opacity:.85}100%{opacity:0}}
  .sky.still *{animation-play-state:paused !important}
  @media (prefers-reduced-motion: reduce){ .sky *{animation-play-state:paused !important} }
`;

const lerp = (a, b, t) => a + (b - a) * t;
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = hex(a), y = hex(b); return 'rgb(' + x.map((v, i) => Math.round(lerp(v, y[i], t))).join(',') + ')'; };

// ---- noise ----
const SEED = seed => { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 >>> 0) / 4294967296); };

/** Fractal value noise W×H, 0..1, that repeats seamlessly along x (the clouds slide in a loop). */
export function noise(W, H, fx, fy, octaves, seed) {
  const out = new Float32Array(W * H), row = [];
  let amp = 1, sum = 0;
  for (let o = 0; o < octaves; o++, amp *= 0.52) {
    const nx = fx << o, ny = Math.max(1, fy << o), rnd = SEED(seed * 131 + o * 17 + 3);
    if (nx > W / 2) break;
    const L = new Float32Array(nx * (ny + 2)); for (let i = 0; i < L.length; i++) L[i] = rnd();
    const ix = new Uint16Array(W), jx = new Uint16Array(W), tx = new Float32Array(W);
    for (let x = 0; x < W; x++) { const f = x / W * nx, i = f | 0, t = f - i; ix[x] = i; jx[x] = (i + 1) % nx; tx[x] = t * t * (3 - 2 * t); }
    for (let y = 0; y < H; y++) {
      const f = y / H * ny, j = f | 0, t = f - j, ty = t * t * (3 - 2 * t), a = j * nx, b = (j + 1) * nx;
      for (let i = 0; i < nx; i++) row[i] = L[a + i] + (L[b + i] - L[a + i]) * ty;
      // each octave leans its own way, or the grid of the noise shows as upright edges (still seamless along x)
      let q = (((y * [0.35, -0.5, 0.8, -0.3, 0.6, -0.9, 0.2][o % 7]) | 0) % W + W) % W;
      for (let x = 0, k = y * W; x < W; x++, k++) {
        const v = row[ix[q]]; out[k] += (v + (row[jx[q]] - v) * tx[q]) * amp;
        if (++q === W) q = 0;
      }
    }
    sum += amp;
  }
  for (let k = 0; k < out.length; k++) out[k] /= sum;
  return out;
}

const smooth = (a, b, v) => { const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a); return t * t * (3 - 2 * t); };

/** A strip of sky W×H that repeats along x: clouds of one look, lit from above. A canvas, or null. */
function cloudStrip(look, phase, W, H, sunRight) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d'), img = g && g.createImageData && g.createImageData(W, H);
  if (!img || !img.data) return null;
  const cache = cloudStrip.cache, id = look + W;
  if (!cache[id]) for (const k of Object.keys(cache).slice(0, -1)) delete cache[k];     // two looks at most: 2.6 MB each
  const K = CLOUDS[look], D = cache[id] ||= (() => {
    const base = noise(W, H, K.fx, K.fy, 7, 5 + look.length), w1 = noise(W, H, K.fx, K.fy, 3, 91), d = new Float32Array(W * H);
    const wx = K.warp * W / K.fx * 0.5, wy = K.warp * H / K.fy * 0.5;
    for (let y = 0, k = 0; y < H; y++) {
      const v = y / H, band = K.top < 0 ? 1 : smooth(K.top - 0.02, K.top + (K.fade || 0.22), v);
      const m = band * (K.bot > 1 ? 1 : 1 - smooth(K.bot - 0.5, K.bot, v));
      for (let x = 0; x < W; x++, k++) {
        const n = w1[k] - 0.5;                                   // domain warping: wisps instead of blobs
        const sx = ((x + n * 2 * wx) % W + W) % W | 0, yy = Math.abs(y + n * 2 * wy) | 0, sy = yy < H ? yy : 2 * H - 1 - yy;   // mirrored at the edges: no smears
        // the band lowers the noise instead of cutting it: clouds thin out, no straight edge
        // kept as a thickness, not clipped at 1: the light needs the relief inside the thick parts too
        d[k] = Math.max(0, (base[sy * W + sx] - (1 - m) * 0.55 - K.lo) / (K.hi - K.lo));
      }
    }
    return d;
  })();
  const pal = CLOUD_LIGHT[phase], lit = rgbOf(pal.lit, K.tone), sh = rgbOf(pal.shade, K.tone);
  const s = H / 300, dx = Math.round((sunRight ? 5 : -5) * s), px = img.data;
  const up1 = Math.round(5 * s), up2 = Math.round(16 * s);
  for (let y = 0, k = 0; y < H; y++) {
    const y1 = Math.max(0, y - up1) * W, y2 = Math.max(0, y - up2) * W;
    for (let x = 0; x < W; x++, k++) {
      const t = D[k];
      if (t <= 0.004) continue;
      const d = t >= 1 ? 1 : t * t * (3 - 2 * t);
      // the light comes from above, on the side of the sun: what is under a thick part is in shadow
      const a = D[y1 + ((x + dx + W) % W)], b = D[y2 + ((x + dx * 3 + W * 2) % W)];
      let l = 0.66 + (t - a) * 0.85 + (t - b) * 0.5 - Math.min(t, 2.2) * 0.13;
      l = l < 0 ? 0 : l > 1 ? 1 : l;
      const i = k * 4;
      px[i] = sh[0] + (lit[0] - sh[0]) * l; px[i + 1] = sh[1] + (lit[1] - sh[1]) * l; px[i + 2] = sh[2] + (lit[2] - sh[2]) * l;
      px[i + 3] = 255 * d * K.a;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
cloudStrip.cache = {};       // densities by look: a change of light only recolours
const rgbOf = ([a, b], t) => { const x = hex(a), y = hex(b); return x.map((v, i) => lerp(v, y[i], t)); };

export class Sky {
  constructor(host) {
    const style = document.createElement('style');
    style.textContent = CSS;
    this.el = document.createElement('div');
    this.el.className = 'sky';
    this.el.innerHTML = `<div class="g g0"></div><div class="g g1" style="opacity:0"></div>
      <div class="starbox"><canvas class="stars a"></canvas><canvas class="stars b"></canvas></div><div class="sun"></div>
      <div class="clouds"></div><div class="tint"></div><div class="flash"></div><canvas class="bolt"></canvas>
      <canvas class="fall"></canvas><div class="grain"></div>`;
    host.prepend(this.el);
    host.prepend(style);
    this._style = style;
    this.$ = sel => this.el.querySelector(sel);
    this._g = 0;
    this._active = true;
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this.el);
  }

  /** Stops (false) or restarts (true) everything that moves: the card calls it when hidden or detached. */
  setActive(on) {
    this._active = !!on;
    if (!this.state) return;
    this.el.classList.toggle('still', !(this._active && this.state.animated));
    clearTimeout(this._flashT);
    if (on && this.state.C.flash && this.state.animated) this._flashLoop();
    this._schedule();
  }

  dispose() {
    this._active = false;
    clearTimeout(this._loopT); clearTimeout(this._flashT);
    if (this._ro) this._ro.disconnect();
    this.el.remove(); if (this._style) this._style.remove();
  }

  /** phase: day | golden | twilight | night · side: morning | afternoon · condition: HA weather state */
  set({ phase = 'day', side = 'afternoon', condition = null, animated = true } = {}) {
    // reduced motion (system setting): the right sky, nothing moving — CSS, rain or lightning
    if (animated && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) animated = false;
    const key = `${phase}|${side}|${condition}|${animated}`;
    if (key === this._key) return;          // called on every hass update: only real changes repaint
    this._key = key;
    // no weather (or unavailable): the sky of the sun alone, with no clouds
    const C = CONDITIONS[condition] || CONDITIONS[ALIASES[condition]] || CLEAR;
    this.state = { phase, side, condition, animated, C };
    this.el.classList.toggle('still', !(animated && this._active));
    // gradient: cross-fade between two layers (CSS cannot animate gradients)
    const base = (C.sky || PHASES)[phase], grey = GREY[phase];
    const cols = base.map((c, i) => C.cover ? mix(c, grey[i], C.cover) : c);
    const grad = `linear-gradient(180deg, ${cols[0]} 0%, ${cols[1]} 55%, ${cols[2]} 100%)`;
    const next = this.$('.g' + (1 - this._g)), cur = this.$('.g' + this._g);
    next.style.background = grad;
    next.style.opacity = '1'; cur.style.opacity = '0';
    this._g = 1 - this._g;
    // sun glow, in the upper corner of the side the sun is on
    const sunOn = (phase === 'day' || phase === 'golden') ? C.sun : 0;
    const x = side === 'morning' ? '12%' : '88%', y = phase === 'golden' ? '62%' : '10%';
    const warm = phase === 'golden' ? '255,214,170' : '255,255,248';
    const at = `circle at ${x} ${y}`;
    // the disc, its glow, a wide halo; then two faint lens reflections towards the middle
    const flare = (fx, fy, px, a) => `radial-gradient(circle at ${fx} ${fy}, rgba(${warm},${a}) 0, rgba(${warm},${a * 0.7}) ${px * 0.8}px, rgba(${warm},0) ${px}px)`;
    const right = side !== 'morning';
    this.$('.sun').style.background = [
      flare(right ? '71%' : '29%', phase === 'golden' ? '54%' : '31%', 13, 0.13),
      flare(right ? '60%' : '40%', phase === 'golden' ? '50%' : '45%', 26, 0.07),
      `radial-gradient(${at}, rgb(${warm}) 0, rgb(${warm}) 13px, rgba(${warm},.72) 16px, rgba(${warm},.42) 34px, rgba(${warm},.2) 80px, rgba(${warm},0) 190px)`,
      `radial-gradient(${at}, rgba(${warm},.42) 0, rgba(${warm},.2) 14%, rgba(${warm},.07) 30%, rgba(${warm},0) 55%)`,
    ].join(',');
    this.$('.sun').style.opacity = String(sunOn);
    // stars only at night (a few at twilight)
    const st = phase === 'night' ? C.stars : phase === 'twilight' ? C.stars * 0.3 : 0;
    this.$('.starbox').style.opacity = String(st);   // on the wrapper: the twinkle animates the canvases
    this.$('.starbox').classList.toggle('off', !st);   // by day the twinkle stops (it costs frames for nothing)
    this._stars();
    // clouds and fog, tint, lightning, particles
    this._clouds();
    this.$('.tint').style.background = C.tint ? `linear-gradient(180deg, ${C.tint}, rgba(0,0,0,0))`
      : C.dim ? `rgba(0,0,0,${C.dim})` : 'none';
    clearTimeout(this._flashT);
    if (C.flash && animated && this._active) this._flashLoop();
    this._fall = C.fall ? this._makeFall(C.fall) : null;
    this._schedule(true);
  }

  _resize() {
    const r = this.el.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    this._w = r.width; this._h = r.height;
    for (const c of this.el.querySelectorAll('canvas')) {
      const k = dpr;
      if (c.parentNode.classList.contains('cl')) continue;    // the clouds have their own size
      c.width = Math.max(1, r.width * k); c.height = Math.max(1, r.height * k);
    }
    this._dpr = dpr;
    this._starsDone = false;
    this._grain();
    if (this.state) { this._stars(); this._clouds(); this._fall = this.state.C.fall ? this._makeFall(this.state.C.fall) : null; this._schedule(true); }
  }

  // stars: drawn once on two canvases that twinkle out of step (CSS)
  _stars() {
    if (this._starsDone || !this._w) return;
    this._starsDone = true;
    let s = 7;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (const c of this.el.querySelectorAll('.stars')) {
      const g = c.getContext('2d'), n = Math.round(this._w * this._h / 4200), d = this._dpr || 1;
      if (!g) return;
      g.clearRect(0, 0, c.width, c.height);
      for (let i = 0; i < n; i++) {
        const x = rnd() * c.width, y = Math.pow(rnd(), 1.25) * c.height * 0.85, m = Math.pow(rnd(), 5);   // many faint, few bright
        const t = rnd(), rgb = t < 0.2 ? '255,226,196' : t < 0.5 ? '205,220,255' : '255,255,255';
        const r = (0.45 + m * 1.1) * d, a = 0.28 + m * 0.72;
        if (m > 0.55) {
          const gl = g.createRadialGradient(x, y, 0, x, y, r * 5);
          gl.addColorStop(0, `rgba(${rgb},.35)`); gl.addColorStop(1, `rgba(${rgb},0)`);
          g.fillStyle = gl; g.beginPath(); g.arc(x, y, r * 5, 0, Math.PI * 2); g.fill();
        }
        g.fillStyle = `rgba(${rgb},${a})`;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    }
  }

  // clouds: one or two layers, each a strip twice as long as its loop, sliding forever; the far one is
  // smaller and slower. Drawn when the look, the light or the size changes, never while they move.
  _clouds() {
    const { C, phase, side } = this.state, box = this.$('.clouds'), K = CLOUDS[C.cloud];
    if (!this._w || !this._h) return;
    const key = `${C.cloud}|${phase}|${side}|${Math.round(this._w / 80)}|${Math.round(this._h / 60)}`;
    if (key === this._cloudKey) return;
    this._cloudKey = key;
    box.innerHTML = '';
    if (!K) return;
    const W = this._w * (this._dpr || 1) > 900 ? 1280 : 768, H = W * 0.4 | 0, strip = cloudStrip(C.cloud, phase, W, H, side !== 'morning');
    if (!strip) return;
    for (const [scale, op, secs, off] of K.layers) {
      const h = this._h * K.h * scale, tile = Math.max(this._w, h * 2.5);
      const d = document.createElement('div');
      d.className = 'cl';
      for (let i = 0; i < 2; i++) {
        const c = document.createElement('canvas');
        c.width = W; c.height = H; c.style.width = tile + 'px';
        const g = c.getContext('2d');
        if (scale < 1) { g.translate(W, 0); g.scale(-1, 1); }      // the far layer is mirrored: not the same clouds twice
        g.drawImage(strip, 0, 0);
        d.appendChild(c);
      }
      const dur = secs / (C.speed || 1);
      Object.assign(d.style, { height: h + 'px', left: -tile + 'px', opacity: String(op),
        animationDuration: dur + 's', animationDelay: (-dur * (off + 0.31)) + 's' });
      d.style.setProperty('--tile', tile + 'px');
      box.appendChild(d);
    }
  }

  // a small tile of noise over everything, made once
  _grain() {
    const el = this.$('.grain');
    if (el._done) return;
    el._done = true;
    const n = 128, c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d'), img = g && g.createImageData && g.createImageData(n, n);
    if (!img || !img.data) return;
    const rnd = SEED(77);
    for (let i = 0; i < img.data.length; i += 4) { img.data[i] = img.data[i + 1] = img.data[i + 2] = rnd() < 0.5 ? 0 : 255; img.data[i + 3] = rnd() * 9; }
    g.putImageData(img, 0, 0);
    el.style.backgroundImage = `url(${c.toDataURL()})`;
  }

  _flashLoop() {
    const wait = 8000 + Math.random() * 12000;
    this._flashT = setTimeout(() => {
      const f = this.$('.flash'), b = this.$('.bolt'), x = 12 + Math.random() * 76;
      // the light comes from inside the clouds, around the bolt: not the whole sky turning white
      f.style.background = `radial-gradient(ellipse 60% 75% at ${x}% 12%, rgba(226,233,255,.85) 0, rgba(200,212,255,.35) 40%, rgba(190,205,255,.1) 100%)`;
      this._bolt(x / 100);
      for (const e of [f, b]) { e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }
      this._flashLoop();
    }, wait);
  }

  _bolt(at) {
    const c = this.$('.bolt'), g = c.getContext('2d');
    if (!g || !this._w) return;
    const d = this._dpr || 1, W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const branch = (x, y, len, w, depth) => {
      const pts = [[x, y]];
      let a = Math.PI / 2 + (Math.random() - 0.5) * (depth ? 1.5 : 0.3);
      for (let l = 0; l < len;) {
        const s = (9 + Math.random() * 20) * d;
        a += (Math.random() - 0.5) * 1.3; a += (Math.PI / 2 - a) * 0.35;      // it wanders, but it goes down
        x += Math.cos(a) * s; y += Math.sin(a) * s; l += s; pts.push([x, y]);
        if (depth < 2 && Math.random() < 0.13) branch(x, y, len * (0.2 + Math.random() * 0.25), w * 0.5, depth + 1);
      }
      for (const [lw, col] of [[w * 7, 'rgba(150,175,255,.13)'], [w * 3, 'rgba(190,208,255,.35)'], [w, 'rgba(255,255,255,.95)']]) {
        g.lineWidth = lw * d; g.strokeStyle = col; g.beginPath();
        pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke();
      }
    };
    branch(at * W, H * 0.1, H * (0.4 + Math.random() * 0.2), 1.5, 0);
  }

  _makeFall(kind) {
    const parts = [], F = FALL[kind], W = this._w || 800, H = this._h || 600;
    DEPTHS.forEach(([share, size, speed, op], z) => {
      for (let i = Math.round(F.n * share * W / 1000); i > 0; i--)
        parts.push({ k: kind, F, z, size: size * (0.8 + Math.random() * 0.4), op, x: Math.random() * W, y: Math.random() * H,
          ph: Math.random() * 6.28, sp: speed * (0.85 + Math.random() * 0.3) });
    });
    return parts;                                              // far to near: the near ones are drawn on top
  }

  _schedule(force) {
    clearTimeout(this._loopT);
    const run = !!(this._fall && this.state.animated && this._active && !document.hidden);
    if (!this._fall) { const c = this.$('.fall'), g = c.getContext('2d'); if (g) g.clearRect(0, 0, c.width, c.height); return; }
    if (!run) { if (force) this._draw(0); return; }       // still: one frame with the particles in place
    this._last = performance.now();
    const tick = () => {
      const now = performance.now(), dt = Math.min(0.1, (now - this._last) / 1000);
      this._last = now;
      this._draw(dt);
      this._loopT = setTimeout(tick, 1000 / 24);
    };
    tick();
  }

  _draw(dt) {
    const c = this.$('.fall'), g = c.getContext('2d');
    if (!g) return;
    const d = this._dpr || 1, W = this._w, H = this._h;
    g.clearRect(0, 0, c.width, c.height);
    for (const p of this._fall) {
      const F = p.F;
      p.y += F.v * p.sp * dt;
      p.x += F.v * p.sp * F.slant * dt + (p.k === 'snow' ? Math.sin((p.ph += dt * 1.4)) * 18 * dt : 0);
      if (p.y > H + 30) { p.y = -30; p.x = Math.random() * (W + 100) - 50; }
      if (p.x > W + 50) p.x -= W + 100;
      const s = p.size * d;
      if (F.len) {                                             // a drop: a streak that fades towards its tail
        const x = p.x * d, y = p.y * d, l = F.len * s, gr = g.createLinearGradient(x, y, x - l * F.slant, y - l);
        gr.addColorStop(0, `rgba(${F.color},${F.op * p.op})`); gr.addColorStop(1, `rgba(${F.color},0)`);
        g.strokeStyle = gr; g.lineWidth = F.w * s; g.beginPath();
        g.moveTo(x, y); g.lineTo(x - l * F.slant, y - l); g.stroke();
      } else {                                                 // a flake, or a stone of hail: soft when near, as out of focus
        const x = p.x * d, y = p.y * d, r = F.r * s, soft = p.k === 'snow' && p.z === 2 ? 0.15 : 0.6;
        const gr = g.createRadialGradient(x, y, r * soft, x, y, r);
        gr.addColorStop(0, `rgba(${F.color},${F.op * p.op * (p.z === 2 && p.k === 'snow' ? 0.8 : 1)})`); gr.addColorStop(1, `rgba(${F.color},0)`);
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    }
  }
}

// ------------------------------------------------------------ from Home Assistant to the sky

/** Moment of the day from sun.sun: elevation above 10° day, 0–10° golden hour, 0 to −6° twilight,
 *  below night; side: morning while the sun is rising. Without sun.sun, from the clock. */
export function skyPhase(sun, now = new Date()) {
  const a = sun && sun.attributes, el = a && Number(a.elevation);
  if (a && Number.isFinite(el)) {
    const phase = el > 10 ? 'day' : el > 0 ? 'golden' : el > -6 ? 'twilight' : 'night';
    return { phase, side: a.rising ? 'morning' : 'afternoon' };
  }
  const h = now.getHours() + now.getMinutes() / 60;
  const phase = h >= 8 && h < 17 ? 'day' : (h >= 7 && h < 8) || (h >= 17 && h < 18) ? 'golden'
    : (h >= 6 && h < 7) || (h >= 18 && h < 19) ? 'twilight' : 'night';
  return { phase, side: h < 13 ? 'morning' : 'afternoon' };
}

/** Is it night at time t? From sun.sun's next rising and setting (good for the next 24 hours). */
export function isNightAt(sun, t) {
  const a = sun && sun.attributes;
  const r = a && Date.parse(a.next_rising), s = a && Date.parse(a.next_setting);
  if (!Number.isFinite(r) || !Number.isFinite(s)) { const h = new Date(t).getHours(); return h < 7 || h >= 19; }
  return r < s ? (t < r || t >= s) : (t >= s && t < r);
}

const WX_ICONS = { 'clear-night': 'mdi:weather-night', 'cloudy': 'mdi:weather-cloudy', 'fog': 'mdi:weather-fog',
  'hail': 'mdi:weather-hail', 'lightning': 'mdi:weather-lightning', 'lightning-rainy': 'mdi:weather-lightning-rainy',
  'partlycloudy': 'mdi:weather-partly-cloudy', 'pouring': 'mdi:weather-pouring', 'rainy': 'mdi:weather-rainy',
  'snowy': 'mdi:weather-snowy', 'snowy-rainy': 'mdi:weather-snowy-rainy', 'sunny': 'mdi:weather-sunny',
  'windy': 'mdi:weather-windy', 'windy-variant': 'mdi:weather-windy-variant', 'exceptional': 'mdi:alert-circle-outline' };
/** The Material Design icon Home Assistant uses for a weather condition (night variants for clear skies). */
export function weatherIcon(cond, night) {
  if (night && cond === 'sunny') return WX_ICONS['clear-night'];
  if (night && cond === 'partlycloudy') return 'mdi:weather-night-partly-cloudy';
  return WX_ICONS[cond] || 'mdi:weather-cloudy';
}

export const WEATHER_CSS = `
  #wrap.has-sky{background:transparent}
  #wrap.has-sky canvas#c{z-index:1}
  #wx{position:absolute;top:14px;left:18px;z-index:2;pointer-events:none;color:#fff;
    text-shadow:0 1px 3px rgba(0,0,0,.3),0 0 14px rgba(0,0,0,.15);transition:opacity .4s}
  #wx:empty,#wrap.room #wx{opacity:0}
  #wrap.room #wx .hrs{pointer-events:none}
  #wx .t{font-size:44px;font-weight:200;line-height:1;letter-spacing:-.02em}
  #wx .sub{font-size:12px;font-weight:500;margin-top:6px;display:flex;align-items:center;gap:10px}
  #wx .sub > span{opacity:.88}
  #wx .in{display:inline-flex;align-items:center;gap:5px}
  #wx .home{display:inline-grid;place-items:center;width:18px;height:18px;border-radius:50%;
    background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.2);
    backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
  #wx .home svg{width:11px;height:11px;fill:rgba(255,255,255,.7)}
  #wx .hrs{--w:38px;display:flex;margin-top:10px;font-size:11px;text-align:center;width:calc(var(--w) * 5);
    overflow-x:auto;scrollbar-width:none;pointer-events:auto;touch-action:pan-x;overscroll-behavior:contain;
    -webkit-mask-image:linear-gradient(90deg,#000 calc(100% - var(--w)),rgba(0,0,0,.15));
    mask-image:linear-gradient(90deg,#000 calc(100% - var(--w)),rgba(0,0,0,.15))}
  #wx .hrs::-webkit-scrollbar{display:none}
  #wx .hrs > div{flex:0 0 var(--w);opacity:.9;white-space:nowrap}
  #wx .hrs ha-icon{display:block;--mdc-icon-size:16px;margin:3px auto;width:16px;height:16px;
    filter:drop-shadow(0 1px 2px rgba(0,0,0,.3))}
`;
// mdi:home-outline, drawn inline: the small glass house before the indoor values
export const HOME_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5.69L17 10.19V18H15V12H9V18H7V10.19L12 5.69M12 3L2 12H5V20H11V14H13V20H19V12H22L12 3Z"/></svg>';
