// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* Floorplan 3D Card — the weather sky behind the plan, and the weather facts on screen.
 *
 * The sky has two levels: a base from the sun (day, golden hour, twilight, night, from sun.sun) and a
 * weather layer on top (the condition of a weather entity). Everything light is CSS (gradients, sun
 * glow, clouds, fog, lightning); only rain, snow and hail use a 2D canvas, at about 24 frames per
 * second and only while they fall. Nothing moves while the card is hidden or `sky: static`, and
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
//   cover: 0..1 how much the sky turns grey; clouds: number and look; sun, stars: shown or not;
//   fall: particles; flash: lightning; fog: mist bands; speed: cloud speed (1 = calm)
export const CONDITIONS = {
  'sunny':           { cover: 0,    clouds: 3,  cloud: 'cirrus', sun: 1,   stars: 1 },
  'clear-night':     { cover: 0,    clouds: 0,  cloud: 'cirrus', sun: 1,   stars: 1 },
  'partlycloudy':    { cover: 0.12, clouds: 6,  cloud: 'soft',   sun: 0.6, stars: 0.6 },
  'cloudy':          { cover: 0.6,  clouds: 10, cloud: 'grey',   sun: 0,   stars: 0 },
  'fog':             { sky: FOGGY,  clouds: 0,  sun: 0.15, stars: 0, fog: 1 },
  'rainy':           { cover: 1,    clouds: 9,  cloud: 'dark',   sun: 0,   stars: 0, fall: 'rain' },
  'lightning-rainy': { cover: 1,    clouds: 11, cloud: 'storm',  sun: 0,   stars: 0, fall: 'pour', flash: 1, dim: 0.18 },
  'snowy':           { sky: SNOWY,  clouds: 7,  cloud: 'grey',   sun: 0,   stars: 0, fall: 'snow' },
  'hail':            { cover: 1,    clouds: 10, cloud: 'storm',  sun: 0,   stars: 0, fall: 'hail', dim: 0.1 },
  'exceptional':     { cover: 0.6,  clouds: 7,  cloud: 'grey',   sun: 0,   stars: 0, tint: 'rgba(180,110,40,.22)' },
};
// the other states of Home Assistant use the nearest scene
const CLEAR = { cover: 0, clouds: 0, cloud: 'cirrus', sun: 1, stars: 1 };
export const ALIASES = { 'windy': 'sunny', 'windy-variant': 'cloudy', 'pouring': 'rainy',
  'lightning': 'lightning-rainy', 'snowy-rainy': 'snowy' };
const CLOUD_LOOK = {   // colour (day) and opacity of a cloud; night uses a darker colour
  cirrus: { day: '255,255,255', night: '150,165,200', op: 0.35, flat: 0.28 },
  soft:   { day: '255,255,255', night: '120,130,160', op: 0.7,  flat: 0.5 },
  grey:   { day: '214,219,226', night: '70,78,96',    op: 0.75, flat: 0.55 },
  dark:   { day: '120,128,142', night: '38,44,56',    op: 0.85, flat: 0.55 },
  storm:  { day: '86,92,106',   night: '26,30,40',    op: 0.9,  flat: 0.6 },
};
// particles: count per 1000 px of width, speed px/s, slant (px of x per px of y)
const FALL = {
  rain:  { n: 70,  v: 750,  slant: 0.12, len: 16, w: 1,   color: 'rgba(225,232,245,.45)' },
  pour:  { n: 170, v: 1150, slant: 0.22, len: 24, w: 1.2, color: 'rgba(225,232,245,.5)' },
  snow:  { n: 55,  v: 45,   slant: 0,    r: [1.2, 3.2],   color: 'rgba(255,255,255,.85)' },
  hail:  { n: 90,  v: 900,  slant: 0.05, r: [1.2, 2.2],   color: 'rgba(240,245,255,.9)' },
};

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
  .sky .cl{position:absolute;left:0;background-repeat:no-repeat;background-size:100% 100%;
    animation:sky-drift linear infinite;will-change:transform}
  @keyframes sky-drift{from{transform:translateX(var(--from))}to{transform:translateX(var(--to))}}
  .sky .fogb{left:-50%;right:-50%;animation:sky-fog ease-in-out infinite alternate}
  @keyframes sky-fog{from{transform:translateX(-8%)}to{transform:translateX(8%)}}
  .sky .flash{background:rgba(235,240,255,.85);opacity:0}
  .sky .flash.on{animation:sky-flash .9s ease-out}
  @keyframes sky-flash{0%{opacity:0}6%{opacity:.75}12%{opacity:.1}20%{opacity:.55}100%{opacity:0}}
  .sky.still *{animation-play-state:paused !important}
  @media (prefers-reduced-motion: reduce){ .sky *{animation-play-state:paused !important} }
`;

const lerp = (a, b, t) => a + (b - a) * t;
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = hex(a), y = hex(b); return 'rgb(' + x.map((v, i) => Math.round(lerp(v, y[i], t))).join(',') + ')'; };

/** A soft cloud: overlapping blurred blobs on a canvas, as an image. */
function cloudImage(look, seed) {
  const W = 420, H = 180, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return '';
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const n = look === 'cirrus' ? 9 : 14;
  for (let i = 0; i < n; i++) {
    const x = W * (0.12 + rnd() * 0.76), y = H * (look === 'cirrus' ? 0.4 + rnd() * 0.2 : 0.35 + rnd() * 0.35);
    const rx = look === 'cirrus' ? 60 + rnd() * 90 : 45 + rnd() * 70, ry = look === 'cirrus' ? 6 + rnd() * 10 : rx * (0.55 + rnd() * 0.3);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    grd.addColorStop(0, 'rgba(255,255,255,.55)'); grd.addColorStop(0.6, 'rgba(255,255,255,.22)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.save(); g.translate(x, y); g.rotate(look === 'cirrus' ? -0.12 + rnd() * 0.1 : 0); g.scale(rx, ry);
    g.fillStyle = grd; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill(); g.restore();
  }
  return c.toDataURL();
}

export class Sky {
  constructor(host) {
    const style = document.createElement('style');
    style.textContent = CSS;
    this.el = document.createElement('div');
    this.el.className = 'sky';
    this.el.innerHTML = `<div class="g g0"></div><div class="g g1" style="opacity:0"></div>
      <div class="starbox"><canvas class="stars a"></canvas><canvas class="stars b"></canvas></div><div class="sun"></div>
      <div class="clouds"></div><div class="fog"></div><div class="tint"></div>
      <canvas class="fall"></canvas><div class="flash"></div>`;
    host.prepend(this.el);
    host.prepend(style);
    this._style = style;
    this.$ = sel => this.el.querySelector(sel);
    this._g = 0;
    this._cloudCache = {};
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
    this.$('.sun').style.background = `radial-gradient(circle at ${x} ${y}, rgba(${warm},.95) 0, rgba(${warm},.55) 4%,`
      + ` rgba(${warm},.18) 14%, rgba(${warm},0) 38%)`;
    this.$('.sun').style.opacity = String(sunOn);
    // stars only at night (a few at twilight)
    const st = phase === 'night' ? C.stars : phase === 'twilight' ? C.stars * 0.3 : 0;
    this.$('.starbox').style.opacity = String(st);   // on the wrapper: the twinkle animates the canvases
    this.$('.starbox').classList.toggle('off', !st);   // by day the twinkle stops (it costs frames for nothing)
    this._stars();
    // clouds, fog, tint, lightning, particles
    this._clouds();
    const fog = this.$('.fog');
    fog.innerHTML = C.fog ? [0, 1, 2].map(i => `<div class="fogb" style="top:${18 + i * 24}%;height:34%;
      background:radial-gradient(ellipse at center, rgba(235,238,242,${0.28 - i * 0.05}) 0, rgba(235,238,242,0) 70%);
      animation-duration:${40 + i * 17}s"></div>`).join('') : '';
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
      const k = c.classList.contains('stars') ? 1 : dpr;     // stars: small dots, no need for the full resolution
      c.width = Math.max(1, r.width * k); c.height = Math.max(1, r.height * k);
    }
    this._dpr = dpr;
    this._starsDone = false;
    if (this.state) { this._stars(); this._fall = this.state.C.fall ? this._makeFall(this.state.C.fall) : null; this._schedule(true); }
  }

  // stars: drawn once on two canvases that twinkle out of step (CSS)
  _stars() {
    if (this._starsDone || !this._w) return;
    this._starsDone = true;
    let s = 7;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (const c of this.el.querySelectorAll('.stars')) {
      const g = c.getContext('2d'), n = Math.round(this._w * this._h / 9000);
      if (!g) return;
      g.clearRect(0, 0, c.width, c.height);
      for (let i = 0; i < n; i++) {
        const x = rnd() * c.width, y = rnd() * c.height * 0.75, r = rnd() * 1.1 + 0.3;
        g.fillStyle = `rgba(255,255,255,${0.35 + rnd() * 0.6})`;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    }
  }

  // clouds: soft images that drift across, slower ones higher up
  _clouds() {
    const { C, phase } = this.state, box = this.$('.clouds');
    box.innerHTML = '';
    const look = CLOUD_LOOK[C.cloud] || CLOUD_LOOK.soft;
    const night = phase === 'night' || phase === 'twilight';
    const rgb = night ? look.night : look.day;
    for (let i = 0; i < C.clouds; i++) {
      const key = C.cloud + i % 5;
      const img = this._cloudCache[key] = this._cloudCache[key] || cloudImage(C.cloud, i % 5 + 1);
      const d = document.createElement('div');
      d.className = 'cl';
      const w = (C.cloud === 'cirrus' ? 55 : 38) + (i * 37 % 30);   // % of the width
      const top = (C.cloud === 'cirrus' ? 4 : -6) + (i * 53 % (C.clouds > 7 ? 42 : 34));
      const dur = (C.cloud === 'cirrus' ? 260 : 170) / (C.speed || 1) * (0.8 + (i * 29 % 40) / 100);
      // the cloud image is a mask over a block of the cloud's colour: one image, any colour
      Object.assign(d.style, { width: w + '%', height: (w * 0.43) + '%', top: top + '%', background: `rgb(${rgb})`,
        opacity: String(look.op * (0.75 + (i * 17 % 25) / 100)),
        animationDuration: dur + 's', animationDelay: (-dur * ((i * 0.37) % 1)) + 's' });
      d.style.webkitMaskImage = d.style.maskImage = `url(${img})`;
      d.style.webkitMaskSize = d.style.maskSize = '100% 100%';
      d.style.setProperty('--from', '-110%');
      d.style.setProperty('--to', (100 / w * 100 + 10) + '%');   // from off the left edge to off the right one
      box.appendChild(d);
    }
  }

  _flashLoop() {
    const wait = 8000 + Math.random() * 12000;
    this._flashT = setTimeout(() => {
      const f = this.$('.flash');
      f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
      this._flashLoop();
    }, wait);
  }

  _makeFall(kind) {
    const parts = [];
    for (const k of [kind]) {
      const F = FALL[k], n = Math.round(F.n * (this._w || 800) / 1000);
      for (let i = 0; i < n; i++) parts.push({ k, F, x: Math.random() * (this._w || 800), y: Math.random() * (this._h || 600),
        r: F.r ? F.r[0] + Math.random() * (F.r[1] - F.r[0]) : 0, ph: Math.random() * 6.28, sp: 0.75 + Math.random() * 0.5 });
    }
    return parts;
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
      g.fillStyle = g.strokeStyle = F.color;
      if (F.len) {
        g.lineWidth = F.w * d; g.beginPath();
        g.moveTo(p.x * d, p.y * d); g.lineTo((p.x - F.len * F.slant) * d, (p.y - F.len) * d); g.stroke();
      } else { g.beginPath(); g.arc(p.x * d, p.y * d, p.r * d, 0, Math.PI * 2); g.fill(); }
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
