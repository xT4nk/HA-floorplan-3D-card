// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* Floorplan 3D Card — a Lovelace card that draws your home in 3D from a few
 * lines of YAML and shows it live: lights glow in their room, roller shutters
 * follow the covers, open windows turn amber, each room shows its temperature.
 * Tap a room to zoom in and get its Home Assistant area entities.
 *
 * Files (all in dist/, loaded as ES modules, no build step):
 *   floorplan-3d-card.js   this file: the card, Home Assistant glue, panel
 *   floorplan-geometry.js  config validation, walls derived from rooms (pure)
 *   floorplan-scene.js     Three.js scene, camera, picking, overlays
 *   floorplan-devices.js   device tiles and popups (DeviceTiles mixin, usable by other cards)
 *   floorplan-sky.js       the weather sky behind the plan and the weather facts on screen
 *   floorplan-demo.js      the demo apartment used by the card picker
 *   three.module.js        Three.js r128 (MIT)
 *
 * Extending: subclass Floorplan3DCard and override the hooks marked HOOK
 * (see docs/EXTENDING.md).
 *
 * Releasing: the internal imports carry ?v=<VERSION> so browsers fetch the new
 * modules after an update (HACS versions only this file's URL). Bump VERSION
 * and every ?v= together; tests/release.test.mjs checks it.
 */
import { normalizeConfig, buildPlan } from './floorplan-geometry.js?v=0.5.3';
import { FloorplanScene, THREE } from './floorplan-scene.js?v=0.5.3';
import { DEMO_PLAN } from './floorplan-demo.js?v=0.5.3';
import { DeviceTiles, DEVICE_CSS, DEVICE_TEXT } from './floorplan-devices.js?v=0.5.3';
import { Sky, skyPhase, isNightAt, weatherIcon, WEATHER_CSS, HOME_SVG } from './floorplan-sky.js?v=0.5.3';

export { THREE, FloorplanScene, normalizeConfig, buildPlan, DeviceTiles, DEVICE_CSS, DEVICE_TEXT };
export const VERSION = '0.5.3';

/** Area of a registry entry: its own, else its device's (most entities inherit it from the device). */
const entityArea = (ent, devices) =>
  (ent && (ent.area_id || (ent.device_id && devices[ent.device_id] ? devices[ent.device_id].area_id : null))) || null;

const DOMAIN_ORDER = ['light', 'climate', 'cover', 'fan', 'media_player', 'switch', 'vacuum', 'lock',
  'humidifier', 'water_heater', 'sensor', 'binary_sensor', 'camera', 'scene', 'script', 'button'];
const PANEL_SKIP = new Set(['automation', 'update', 'device_tracker', 'person', 'zone', 'event', 'tts', 'stt',
  'conversation', 'wake_word', 'assist_satellite', 'image', 'todo', 'calendar', 'notify', 'text', 'select', 'number']);
const WARM = [255, 179, 92];
// default room panel: environment sensors as chips, the rest as tiles grouped in sections
const DEFAULT_SECTIONS = [
  { name: 'Lights', domains: ['light'] },
  { name: 'Covers', domains: ['cover'] },
  { name: 'Climate', domains: ['climate', 'fan', 'humidifier', 'water_heater'] },
  { name: 'Media', domains: ['media_player'] },
  { name: 'Vacuum', domains: ['vacuum'] },
  { name: 'Other', domains: ['switch', 'lock', 'camera', 'scene', 'script', 'button'] },
  { name: 'Sensors', domains: ['sensor', 'binary_sensor'] },
];
const CHIP_CLASSES = { sensor: ['temperature', 'humidity', 'illuminance'],
  binary_sensor: ['motion', 'occupancy', 'door', 'window', 'moisture'] };
const TILE_FEATURES = {
  light: [{ type: 'light-brightness' }],
  cover: [{ type: 'cover-open-close' }],
  climate: [{ type: 'target-temperature' }],
  vacuum: [{ type: 'vacuum-commands', commands: ['start_pause', 'return_home'] }],
  fan: [{ type: 'fan-speed' }],
};
const TEXT = {
  no_entities: 'No entities in this area.',
  no_area: 'Set "area" (or "entities") for this room to list its devices.',
  all_lights: 'All lights of the room',
  now: 'Now',
};
const FORECAST_HOURS = 24;
const WX_RETRY = 60e3;   // ms before subscribing to the forecast again after a refusal
const WIDE_DOMAINS = new Set(['cover', 'climate', 'vacuum']);
const ON_STATES = new Set(['on', 'open', 'opening', 'playing', 'cleaning', 'returning',
  'heat', 'cool', 'heat_cool', 'auto', 'fan_only', 'dry', 'unlocked']);
const FREE_MS = 30000;          // a detached card frees its WebGL context after this
const MOBILE_W = 640;

const CSS = `
  :host{display:block}
  ha-card{overflow:hidden;height:100%}
  #wrap{position:relative;width:100%;height:var(--fp-height,480px);min-height:320px;overflow:hidden;
    background:#0c1016;border-radius:var(--ha-card-border-radius,12px);color:#e8e4dc;
    font-family:var(--ha-font-family-body,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif);
    --fp-line:rgba(255,255,255,.08);--fp-dim:#9aa3ad;--fp-txt:#e8e4dc;--fp-accent:var(--primary-color,#ffb35c)}
  canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none}
  #overlay{position:absolute;inset:0;pointer-events:none;z-index:3}
  #overlay > *{pointer-events:auto}
  #fp-ovcol{position:absolute;top:14px;right:14px;z-index:4;display:flex;flex-direction:column;gap:10px;
    width:292px;max-width:46%;align-items:stretch;pointer-events:none;transition:transform .25s ease}
  #fp-ovcol > *{pointer-events:auto}
  #fp-ovcol, #fp-ovcol *{box-sizing:border-box}
  #fp-ovcol{max-height:calc(100% - 28px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none}
  #fp-ovcol::-webkit-scrollbar{display:none}
  #fp-ovcol.hidden{transform:translateX(calc(100% + 30px))}
  #wrap.room #fp-ovcol{opacity:0;pointer-events:none}
  #fp-pwr:empty,#fp-todo:empty,#fp-active:empty{display:none}
  .fpo-ovtog{width:30px;height:30px;flex:none;border-radius:50%;border:1px solid var(--fp-line);
    background:rgba(18,22,28,.72);color:var(--fp-dim);cursor:pointer;display:flex;align-items:center;
    justify-content:center;backdrop-filter:blur(10px);padding:0}
  .fpo-ovtog ha-icon{--mdc-icon-size:18px}
  .fpo-ovtog:hover{color:var(--fp-txt)}
  #fp-ovhide{align-self:flex-end;position:sticky;top:0;z-index:1}
  #fp-ovshow{position:absolute;top:14px;right:14px;z-index:4;display:none}
  #fp-ovshow.on{display:flex}
  #wrap.room #fp-ovshow{display:none}
  /* ---- power widget (same look as the house version) ---- */
  .fpo-pwr{width:100%;border-radius:18px;padding:12px 14px 11px;color:#fff;position:relative;overflow:hidden;
    background:linear-gradient(180deg,rgba(40,46,56,.66),rgba(26,31,39,.72));
    backdrop-filter:blur(16px) saturate(120%);box-shadow:0 14px 34px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.12)}
  .fpo-pwrtop{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600;letter-spacing:.02em;opacity:.95;cursor:pointer}
  .fpo-pwrtop ha-icon.fpo-flash,.fpo-pwrtop ha-icon:not(.fpo-pwrchev){--mdc-icon-size:15px;color:var(--fp-accent)}
  .fpo-pwrtl{flex:1}
  .fpo-pwrchev{--mdc-icon-size:17px;opacity:.7;transition:transform .25s;flex:none;color:var(--fp-dim)}
  .fpo-pwr.expanded .fpo-pwrchev{transform:rotate(180deg)}
  .fpo-pwrtag{font-size:9px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.1);color:var(--fp-dim)}
  .fpo-pwrtag.na{background:rgba(255,179,92,.22);color:#ffd9a8}
  .fpo-pwrtag.warn{background:rgba(255,179,92,.22);color:#ffd9a8;display:inline-flex;align-items:center;gap:3px}
  .fpo-pwrtag.warn ha-icon{--mdc-icon-size:12px;width:12px;height:12px}
  .fpo-pwrnum{display:flex;align-items:baseline;gap:7px;margin-top:6px}
  .fpo-pwrkw{font-size:30px;font-weight:740;letter-spacing:-.01em;line-height:1;font-variant-numeric:tabular-nums}
  .fpo-pwru{font-size:12px;opacity:.7}
  .fpo-pwrbar{height:7px;border-radius:5px;background:rgba(255,255,255,.13);margin:9px 0 7px;overflow:hidden}
  .fpo-pwrbar i{display:block;height:100%;border-radius:5px;transition:width .5s,background .4s;background:#7ad19a}
  .fpo-pwr:not(.expanded) .fpo-pwrmid{display:none}
  .fpo-pwrmid{margin-top:11px;padding-top:11px;border-top:1px solid rgba(255,255,255,.12);display:flex;flex-direction:column;gap:11px}
  .fpo-pwrtabs{display:flex;gap:5px;background:rgba(255,255,255,.06);border-radius:10px;padding:3px}
  .fpo-pwrtabs button{flex:1;border:0;background:transparent;color:var(--fp-dim);font-size:11.5px;font-weight:650;padding:6px 0;border-radius:8px;cursor:pointer;font-family:inherit}
  .fpo-pwrtabs button.on{background:rgba(255,255,255,.14);color:#fff}
  .fpo-pwrgraph{position:relative;height:104px}
  .fpo-pwrgraph svg{width:100%;height:100%;display:block}
  .fpo-pwrglab{position:absolute;right:2px;top:2px;font-size:9px;font-weight:700;color:#ff9d9d;letter-spacing:.03em}
  .fpo-pwrgstats{display:flex;justify-content:space-between;font-size:10.5px;color:var(--fp-dim)}
  .fpo-pwrgstats b{color:var(--fp-txt)}
  .fpo-pwrlab{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--fp-dim)}
  .fpo-pwrstack{display:flex;height:18px;border-radius:7px;overflow:hidden;background:rgba(255,255,255,.06)}
  .fpo-pwrstack span{height:100%}
  .fpo-pwrlegend{display:flex;flex-direction:column;gap:6px}
  .fpo-pwrlg{display:flex;align-items:center;gap:8px;font-size:12px}
  .fpo-pwrlg .fpo-sw{width:10px;height:10px;border-radius:3px;flex:none}
  .fpo-pwrlg .fpo-nm{flex:1}
  .fpo-pwrlg .fpo-w{color:var(--fp-dim);font-weight:600;font-variant-numeric:tabular-nums}
  .fpo-pwrtoggle{display:flex;align-items:center;justify-content:space-between;gap:10px;background:rgba(255,255,255,.06);border-radius:11px;padding:10px 12px;font-size:12.5px;font-weight:600}
  .fpo-pwrsw{width:42px;height:24px;border-radius:999px;background:#3a4350;position:relative;flex:none;cursor:pointer;transition:background .2s}
  .fpo-pwrsw.on{background:var(--fp-accent)}
  .fpo-pwrsw::after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .2s}
  .fpo-pwrsw.on::after{transform:translateX(18px)}
  .fpo-pwrsw.dis{opacity:.4;cursor:not-allowed}
  /* ---- active chips (jchip) ---- */
  #fp-active{display:flex;flex-direction:column;gap:6px;align-items:stretch}
  .fpo-jchip{display:flex;align-items:center;gap:10px;background:rgba(16,20,26,.5);border:1px solid var(--fp-line);
    border-radius:15px;padding:9px 13px;cursor:pointer;backdrop-filter:blur(12px)}
  .fpo-jchip:hover{background:rgba(28,34,42,.6)}
  .fpo-jdot{width:11px;height:11px;border-radius:50%;flex:none;background:#7fb8e8;animation:fpo-pulse 2.2s infinite}
  .fpo-jdot.warn{background:#ffce5a}
  .fpo-jdot.alert{background:#ff6b6b}
  @keyframes fpo-pulse{0%{box-shadow:0 0 0 0 rgba(127,184,232,.55)}70%{box-shadow:0 0 0 7px rgba(127,184,232,0)}100%{box-shadow:0 0 0 0 rgba(127,184,232,0)}}
  .fpo-jmeta{min-width:0;flex:1}
  .fpo-jnm{font-size:13.5px;font-weight:600;color:var(--fp-txt);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .fpo-jst{font-size:11.5px;color:var(--fp-dim);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  @media (prefers-reduced-motion: reduce){ .fpo-jdot{animation:none} }
  /* ---- shopping (shop) ---- */
  .fpo-shop{width:100%;border-radius:18px;padding:12px 14px 11px;color:#fff;position:relative;overflow:hidden;
    background:linear-gradient(180deg,rgba(40,46,56,.66),rgba(26,31,39,.72));
    backdrop-filter:blur(16px) saturate(120%);box-shadow:0 14px 34px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.12)}
  .fpo-shtop{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;opacity:.95;cursor:pointer}
  .fpo-shtop ha-icon.fpo-cart{--mdc-icon-size:16px;color:var(--fp-accent)}
  .fpo-shtl{flex:1;min-width:0}
  .fpo-shtag{font-size:9px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:2px 8px;border-radius:999px;background:rgba(255,179,92,.16);color:var(--fp-accent);white-space:nowrap}
  .fpo-shchev{--mdc-icon-size:17px;opacity:.7;transition:transform .25s;flex:none;color:var(--fp-dim)}
  .fpo-shop.expanded .fpo-shchev{transform:rotate(180deg)}
  .fpo-shprev{font-size:12px;color:var(--fp-dim);margin-top:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .fpo-shop.expanded .fpo-shprev{display:none}
  .fpo-shop:not(.expanded) .fpo-shbody{display:none}
  .fpo-shbody{margin-top:11px;padding-top:11px;border-top:1px solid rgba(255,255,255,.12)}
  .fpo-shadd{display:flex;gap:6px;margin-bottom:4px}
  .fpo-shadd input{flex:1;min-width:0;font:inherit;font-size:12.5px;font-weight:500;color:var(--fp-txt);background:rgba(255,255,255,.06);border:1px solid var(--fp-line);border-radius:8px;padding:6px 10px;outline:none}
  .fpo-shadd input:focus{border-color:rgba(255,179,92,.5)}
  .fpo-shadd input::placeholder{color:var(--fp-dim)}
  .fpo-shadd button{border:0;background:var(--fp-accent);color:#1b1f27;font-weight:700;font-size:15px;line-height:1;width:30px;border-radius:8px;cursor:pointer;flex:none;font-family:inherit}
  .fpo-shitem{display:flex;align-items:center;gap:8px;padding:5px 1px;font-size:12px;font-weight:500;color:var(--fp-txt);opacity:.92}
  .fpo-shitem .fpo-shnm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .fpo-shitem .fpo-shdel{--mdc-icon-size:14px;color:var(--fp-dim);opacity:.55;cursor:pointer;flex:none}
  .fpo-shitem .fpo-shdel:hover{opacity:1;color:#ff8d8d}
  .fpo-shempty{font-size:11.5px;color:var(--fp-dim);padding:4px 1px}
  #tools{position:absolute;top:12px;right:12px;z-index:5;display:flex;gap:8px}
  #wrap:not(.room) #tools{display:none}
  .btn{background:rgba(22,27,34,.72);border:1px solid var(--fp-line);color:#e8e4dc;height:36px;min-width:36px;
    padding:0 12px;border-radius:18px;font:inherit;font-size:13px;cursor:pointer;backdrop-filter:blur(10px);
    -webkit-backdrop-filter:blur(10px);display:inline-flex;align-items:center;gap:6px}
  .btn:hover{border-color:rgba(255,255,255,.2)}
  .btn ha-icon{--mdc-icon-size:18px}
  #panel{display:none;flex-direction:column;position:absolute;z-index:6;top:0;bottom:0;left:0;width:min(460px,48%);
    background:linear-gradient(to right,rgba(10,14,19,.84) calc(100% - 64px),rgba(10,14,19,0));
    --ha-card-background:rgba(255,255,255,.05);--card-background-color:rgba(255,255,255,.05);
    --ha-card-border-color:var(--fp-line);--ha-card-border-radius:14px;
    --primary-text-color:#e8e4dc;--secondary-text-color:var(--fp-dim)}
  #wrap.room #panel{display:flex}
  #wrap.mobile #panel{top:auto;right:0;width:auto;max-height:52%;padding-top:6px;
    background:linear-gradient(to top,rgba(10,14,19,.9) calc(100% - 48px),rgba(10,14,19,0))}
  #pHead{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:20px 28px 8px 22px}
  #pName{font-size:24px;font-weight:650;letter-spacing:.01em}
  #pMeta{font-size:11px;color:var(--fp-dim);letter-spacing:.14em;text-transform:uppercase;margin-top:4px}
  #pMeta:empty{display:none}
  #pClose{flex:none;width:34px;height:34px;padding:0;justify-content:center;border-radius:50%;
    background:rgba(255,255,255,.04);color:var(--fp-dim);font-size:15px}
  #pChips{display:flex;flex-wrap:wrap;gap:8px;padding:8px 28px 2px 22px}
  #pChips:empty{display:none}
  #pList{flex:1;overflow-y:auto;padding:6px 28px 16px 22px;overscroll-behavior:contain;scrollbar-width:none}
  #pList::-webkit-scrollbar{display:none}
  .chip{display:flex;align-items:center;gap:7px;font-size:13.5px;font-weight:600;color:#e8e4dc;
    background:rgba(255,255,255,.07);border:1px solid var(--fp-line);border-radius:999px;
    padding:8px 13px;cursor:pointer;white-space:nowrap}
  .chip ha-state-icon{--mdc-icon-size:18px;color:var(--fp-dim)}
  .chip.on ha-state-icon{color:var(--fp-accent)}
  .sec{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:11.5px;font-weight:600;
    letter-spacing:.08em;text-transform:uppercase;color:var(--fp-dim);padding:14px 6px 8px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .grid > *{min-width:0}
  .grid .wide,.grid .row{grid-column:1 / -1}
  #wrap.mobile .grid{grid-template-columns:1fr}
  .gtog{position:relative;width:40px;height:22px;flex:none;cursor:pointer;display:inline-block}
  .gtog input{opacity:0;width:0;height:0;position:absolute}
  .gtog .kn{position:absolute;inset:0;background:#3a4350;border-radius:999px;transition:background .2s}
  .gtog .kn::after{content:'';position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;
    background:#cfd6de;transition:transform .2s}
  .gtog input:checked + .kn{background:var(--fp-accent)}
  .gtog input:checked + .kn::after{transform:translateX(18px)}
  .gtog input:focus-visible + .kn{outline:2px solid var(--fp-accent);outline-offset:2px}
  .fp-in{opacity:0;transform:translateY(14px);animation:fp-in .42s cubic-bezier(.22,.9,.32,1) forwards}
  @keyframes fp-in{to{opacity:1;transform:none}}
  @media (prefers-reduced-motion: reduce){ .fp-in{animation:none;opacity:1;transform:none} }
  .empty{color:var(--fp-dim);font-size:12px;line-height:1.5;padding:14px 16px}
  .row{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.05);
    border:1px solid var(--fp-line);font-size:13px;cursor:pointer;min-width:0}
  .row .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .row .s{color:var(--fp-dim);white-space:nowrap}
  .row.on .s{color:var(--fp-accent)}
  #err{position:absolute;inset:auto 12px 12px 12px;z-index:7;color:#ffb4a8;font-size:12px;display:none}
`;

const HTML = `
  <ha-card>
    <div id="wrap">
      <canvas id="c" tabindex="0" aria-label="3D floor plan"></canvas>
      <div id="wx"></div>
      <div id="fp-ovcol"><button class="fpo-ovtog" id="fp-ovhide" aria-label="Hide panel"><ha-icon icon="mdi:chevron-double-right"></ha-icon></button><div id="fp-pwr"></div><div id="fp-todo"></div><div id="fp-active"></div></div>
      <button class="fpo-ovtog" id="fp-ovshow" aria-label="Show panel"><ha-icon icon="mdi:chevron-double-left"></ha-icon></button>
      <div id="overlay"></div>
      <div id="tools"><button class="btn" id="bHome" title="Overview" aria-label="Overview">⌂</button></div>
      <div id="panel" role="dialog" aria-labelledby="pName">
        <div id="pHead"><div><div id="pName"></div><div id="pMeta"></div></div>
          <button class="btn" id="pClose" aria-label="Close">✕</button></div>
        <div id="pChips"></div>
        <div id="pList"></div>
      </div>
      <div id="fpPop" class="cpop"></div>
      <div id="err"></div>
    </div>
  </ha-card>`;

/** A temperature a room can have (-30…60 °C, -22…140 °F): not an oven's or a boiler's. */
function roomLike(st) {
  const v = parseFloat(st && st.state);
  if (!Number.isFinite(v)) return true;                  // unavailable: still the room's sensor
  const f = /F/.test((st.attributes && st.attributes.unit_of_measurement) || '');
  return f ? v >= -22 && v <= 140 : v >= -30 && v <= 60;
}

export class Floorplan3DCard extends DeviceTiles(HTMLElement) {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._hass = null;
    this._room = null;
    this._panelLive = [];         // elements of the open panel that get every hass update
    this._panelSeq = 0;           // bumped on every panel change (async renders check it)
    this._enterN = 0;             // entry-animation counter of the open panel
    this._dtConsumed = new Set(); // lights already shown by a light group in the open panel
    this._applied = {};           // last values pushed to the scene (avoid redundant work)
  }

  // ------------------------------------------------------------ Lovelace API
  static getStubConfig() {
    return { type: 'custom:floorplan-3d-card', height: '520px', ...JSON.parse(JSON.stringify(DEMO_PLAN)) };
  }

  setConfig(config) {
    const model = normalizeConfig(config);     // throws → Lovelace shows the error card
    const plan = buildPlan(model);
    if (config.theme && !['auto', 'sun', 'dark', 'light'].includes(config.theme))
      throw new Error('floorplan-3d-card: "theme" must be auto, sun, dark or light');
    if (config.sections !== undefined && (!Array.isArray(config.sections) || config.sections.some(sec =>
      !sec || typeof sec.name !== 'string' || !Array.isArray(sec.domains) || !sec.domains.length)))
      throw new Error('floorplan-3d-card: "sections" must be a list of { name, domains: [domain, …] }');
    if (config.tiles !== undefined && !['custom', 'native'].includes(config.tiles))
      throw new Error('floorplan-3d-card: "tiles" must be custom or native');
    if (config.light_groups !== undefined && (!Array.isArray(config.light_groups) || config.light_groups.some(g =>
      !g || typeof g.name !== 'string' || !Array.isArray(g.entities) || !g.entities.length)))
      throw new Error('floorplan-3d-card: "light_groups" must be a list of { name, icon, entities: [light.…, …] }');
    if (config.media_remotes !== undefined && (!Array.isArray(config.media_remotes) || config.media_remotes.some(r =>
      !r || typeof r !== 'object' || typeof r.media_player !== 'string' || !r.media_player.startsWith('media_player.'))))
      throw new Error('floorplan-3d-card: "media_remotes" must be a list of { media_player, remote, …TV Remote Card options }');
    if (config.vacuum_cards !== undefined && (!Array.isArray(config.vacuum_cards) || config.vacuum_cards.some(r =>
      !r || typeof r !== 'object' || typeof r.vacuum !== 'string' || !r.vacuum.startsWith('vacuum.'))))
      throw new Error('floorplan-3d-card: "vacuum_cards" must be a list of { vacuum, …X20+ Vacuum Card options }');
    if (config.weather !== undefined && !(typeof config.weather === 'string' && config.weather.startsWith('weather.')))
      throw new Error('floorplan-3d-card: "weather" must be a weather entity (weather.…)');
    if (config.sky !== undefined && !['animated', 'static', 'off'].includes(config.sky))
      throw new Error('floorplan-3d-card: "sky" must be animated, static or off');
    if (config.indoor !== undefined && (!config.indoor || typeof config.indoor !== 'object'
      || Object.entries(config.indoor).some(([k, v]) => !['temperature', 'humidity'].includes(k) || typeof v !== 'string')))
      throw new Error('floorplan-3d-card: "indoor" must be { temperature: sensor.…, humidity: sensor.… }');
    if (config.power !== undefined && (!config.power || typeof config.power !== 'object' || typeof config.power.entity !== 'string'
      || (config.power.max !== undefined && !(typeof config.power.max === 'number' && config.power.max > 0))
      || (config.power.warn !== undefined && !(typeof config.power.warn === 'number' && config.power.warn > 0 && config.power.warn < 1))
      || (config.power.devices !== undefined && (!Array.isArray(config.power.devices) || config.power.devices.some(e => typeof e !== 'string')))
      || (config.power.switch !== undefined && typeof config.power.switch !== 'string')))
      throw new Error('floorplan-3d-card: "power" must be { entity: sensor.…, max?, warn?, devices?: [sensor.…], switch? }');
    if (config.todo !== undefined && (!config.todo || typeof config.todo !== 'object'
      || typeof config.todo.entity !== 'string' || !config.todo.entity.startsWith('todo.')))
      throw new Error('floorplan-3d-card: "todo" must be { entity: todo.… }');
    if (config.active !== undefined && config.active !== false
      && (!Array.isArray(config.active) || config.active.some(e => typeof e !== 'string')))
      throw new Error('floorplan-3d-card: "active" must be false or a list of entity ids');
    this._config = config;
    this._climDesc = null; this._climPlaced = null;
    this._model = model;
    this._plan = plan;
    this._teardownScene();
    if (this.isConnected) this._mount();
  }

  set hass(hass) {
    this._hass = hass;
    this._dtHass();
    if (this._scene) this._sync();
    this.refreshPanel();
    this._dtUpdatePopup();
  }
  get hass() { return this._hass; }

  getCardSize() { return 8; }
  getGridOptions() { return { columns: 'full', rows: 8, min_rows: 5 }; }

  connectedCallback() {
    clearTimeout(this._freeT);
    if (this._config && !this._scene) this._mount();
    else if (this._scene) {
      this._scene.setActive(!document.hidden);
      if (this._sky) this._sky.setActive(!document.hidden);
      this._observe();
      if (this._hass) this._sync();          // subscribes to the forecast again
    }
  }

  disconnectedCallback() {
    // keep the scene for a while (Lovelace often detaches and re-attaches cards), stop drawing;
    // then give the WebGL context back: browsers keep about 16 and drop the oldest one
    clearTimeout(this._freeT);
    this._freeT = setTimeout(() => { if (!this.isConnected && this._scene) this._teardownScene(); }, FREE_MS);
    if (this._scene) this._scene.setActive(false);
    if (this._sky) this._sky.setActive(false);
    this._wxUnsubscribe();
    this._unobserve();
    this.closeDevicePopup();
  }

  // ------------------------------------------------------------ mount
  _mount() {
    const root = this.shadowRoot;
    if (!root.getElementById('wrap')) {
      const style = document.createElement('style');
      style.textContent = CSS + WEATHER_CSS + DEVICE_CSS + (this.extraStyles() || '');
      root.appendChild(style);
      const tpl = document.createElement('template');
      tpl.innerHTML = HTML;
      root.appendChild(tpl.content.cloneNode(true));
      root.getElementById('pClose').onclick = () => this.selectRoom(null);
      root.getElementById('bHome').onclick = () => { this.selectRoom(null); this._scene && this._scene.resetView(); };
      const ovh = root.getElementById('fp-ovhide'); if (ovh) ovh.onclick = () => this._ovToggle(true);
      const ovs = root.getElementById('fp-ovshow'); if (ovs) ovs.onclick = () => this._ovToggle(false);
      try { this._ovHidden = localStorage.getItem('fp3d:ov-hidden') === '1'; } catch (e) { this._ovHidden = false; }
      if (this._ovHidden) { const c = root.getElementById('fp-ovcol'); if (c) c.classList.add('hidden'); }
    }
    this.$wrap = root.getElementById('wrap');
    this.$panel = root.getElementById('panel');
    this.overlay = root.getElementById('overlay');
    this.$wrap.style.setProperty('--fp-height', this._config.height || '480px');
    const canvas = root.getElementById('c');
    try {
      this._scene = this._createScene(canvas, {
        theme: this.getTheme(),
        autoRotate: !!this._config.auto_rotate,
        labels: this._config.labels !== false,
        transparent: this._skyOn,
        onPick: hit => this._onPick(hit),
      });
    } catch (e) {
      this._showError(`3D view not available: ${e.message}`);
      return;
    }
    this.$wrap.classList.toggle('has-sky', this._skyOn);   // not 'sky': that is the sky element's own class
    if (this._skyOn && !this._sky) this._sky = new Sky(this.$wrap);
    this._observe();
    if (this._hass) this._sync();
    this.onSceneReady(this._scene);
  }

  /** Builds the 3D scene (tests replace it with a stand-in: there is no WebGL in Node). */
  _createScene(canvas, opts) { return new FloorplanScene(canvas, this._model, this._plan, opts); }

  _teardownScene() {
    this._unobserve();
    this._wxUnsubscribe();
    if (this._sky) { this._sky.dispose(); this._sky = null; }
    this._wxSig = null; this._wxIn = null;
    const wx = this.shadowRoot.getElementById('wx');
    if (wx) wx.innerHTML = '';
    if (this._scene) { this._scene.dispose(); this._scene = null; }
    this._applied = {};
    this._closePanel();
    this.closeDevicePopup();                         // its entity may not be in the new config
    const old = this.shadowRoot.getElementById('c');
    if (old) old.replaceWith(old.cloneNode(false));  // a fresh canvas = a fresh WebGL context
  }

  _observe() {
    if (this._ro || !this.$wrap) return;
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this.$wrap);
    this._onVis = () => {
      const on = !document.hidden && this.isConnected;
      if (this._scene) this._scene.setActive(on);
      if (this._sky) this._sky.setActive(on && this._inView !== false);   // the sky also stops off screen
    };
    document.addEventListener('visibilitychange', this._onVis);
    if (this._sky && typeof IntersectionObserver === 'function') {
      this._io = new IntersectionObserver(es => { this._inView = es[es.length - 1].isIntersecting; this._onVis(); });
      this._io.observe(this.$wrap);
    }
    this._resize();
  }

  _unobserve() {
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
    if (this._onVis) { document.removeEventListener('visibilitychange', this._onVis); this._onVis = null; }
    if (this._io) { this._io.disconnect(); this._io = null; this._inView = undefined; }
  }

  _resize() {
    const w = this.$wrap.clientWidth, h = this.$wrap.clientHeight;
    this.$wrap.classList.toggle('mobile', w < MOBILE_W);
    this._scene.setSize(w, h);
    this.refreshInset();
  }

  /** Re-reads getViewInset() and re-frames the plan: call it when your own overlays change size. */
  refreshInset() {
    if (this._scene) this._scene.setInset(this.getViewInset(this._room) || null);
  }

  /** True when the card is narrow and the panel is a bottom drawer. */
  get isMobile() { return !!this.$wrap && this.$wrap.classList.contains('mobile'); }

  _showError(msg) {
    const e = this.shadowRoot.getElementById('err');
    if (e) { e.textContent = msg; e.style.display = 'block'; }
    console.warn('floorplan-3d-card:', msg);
  }


  // ------------------------------------------------------------ live state
  _sync() {
    const hass = this._hass, S = this._scene;
    const theme = this.getTheme();
    if (this._applied.theme !== theme) { this._applied.theme = theme; S.setTheme(theme); }
    for (const room of this._model.rooms) {
      const name = this.roomName(room);
      if (this._applied['n:' + room.id] !== name) { this._applied['n:' + room.id] = name; S.setRoomName(room.id, name); }
      const st = this.getRoomState(room) || {};
      const glowKey = st.glow ? `${st.glow.intensity.toFixed(2)}|${st.glow.color}` : '';
      if (this._applied['g:' + room.id] !== glowKey) {
        this._applied['g:' + room.id] = glowKey;
        S.setRoomGlow(room.id, st.glow ? st.glow.intensity : 0, st.glow && st.glow.color);
      }
      if (this._applied['s:' + room.id] !== (st.sub || null)) {
        this._applied['s:' + room.id] = st.sub || null;
        S.setRoomSubLabel(room.id, st.sub || null);
      }
    }
    this._syncSpots();
    for (const op of this._plan.openings) {
      if (op.cover) {
        const k = coverClosed(hass.states[op.cover]);
        if (k !== null && this._applied['c:' + op.id] !== k) { this._applied['c:' + op.id] = k; S.setShutter(op.id, k); }
      }
      if (op.contact) {
        const s = hass.states[op.contact];
        const open = !!s && s.state === 'on';
        if (this._applied['o:' + op.id] !== open) { this._applied['o:' + op.id] = open; S.setOpenAlert(op.id, open); }
      }
    }
    if (this._room) this._refreshPanelMeta();
    this._updateWeather();
    this._ovRender();
    this.onHassUpdate(hass);
  }

  /** Light spots and climate air of every room. */
  _syncSpots() {
    const S = this._scene;
    for (const room of this._model.rooms) {
      for (const sp of room.spots) {
        const v = this.getLightSpotState(sp.entity) || { intensity: 0, color: null };
        const key = `l:${room.id}:${sp.entity}`, sig = `${v.intensity.toFixed(2)}|${v.color}`;
        if (this._applied[key] !== sig) { this._applied[key] = sig; S.setLightSpot(key, sp, v.intensity, v.color); }
      }
      for (const c of this._climateOf(room)) {
        const v = this.getClimateState(c.entity);
        const key = `a:${room.id}:${c.entity}`, sig = v ? `${v.mode}|${v.active}|${v.label}` : '';
        if (this._applied[key] !== sig) { this._applied[key] = sig; S.setClimate(key, c, v); }
      }
    }
  }

  /** Climate units of a room, as the scene wants them: { entity, rooms, a, radius, height }.
   *  `climate` not set: the climate entities of the area (not placed in another room), air from the middle. */
  _climateOf(room) {
    let list = room.climate;
    if (list === 'auto') {
      if (!this._climPlaced) this._climPlaced = new Set(this._model.rooms.flatMap(r => (Array.isArray(r.climate) ? r.climate : []).map(c => c.entity)));
      list = this.areaEntities(room).filter(id => id.startsWith('climate.') && !this._climPlaced.has(id)).map(entity => ({ entity }));
    }
    if (!list.length) return list;
    this._climDesc = this._climDesc || new Map();
    return list.map(c => {
      const key = room.id + '|' + c.entity;
      let d = this._climDesc.get(key);
      if (!d) {
        const rooms = [room.id, ...(c.spread || [])], a = c.at || room.labelAt;
        // reach: most of the way to the farthest corner of the rooms it blows into
        const far = Math.max(...this._model.rooms.filter(r => rooms.includes(r.id))
          .flatMap(r => r.poly.map(([x, y]) => Math.hypot(x - a[0], y - a[1]))));
        d = { entity: c.entity, rooms, a, radius: c.reach || Math.max(120, far * 0.85), height: c.height ?? null };
        this._climDesc.set(key, d);
      }
      return d;
    });
  }

  // ------------------------------------------------------------ weather
  /** The sky is on when a weather entity is set and `sky` is not off. */
  get _skyOn() { return !!(this._config && this._config.weather && this._config.sky !== 'off'); }

  _updateWeather() {
    const cfg = this._config, hass = this._hass;
    if (!cfg.weather || !hass) return;
    const st = hass.states[cfg.weather];
    const ok = !!st && !['unavailable', 'unknown'].includes(st.state);
    const sun = hass.states['sun.sun'];
    if (this._sky) this._sky.set({ ...skyPhase(sun), condition: ok ? st.state : null, animated: cfg.sky !== 'static' });
    if (cfg.weather_info === false) return;
    this._wxSubscribe();
    this._renderWeather(ok ? st : null, sun);
  }

  /** Hourly and daily forecasts, pushed by Home Assistant (weather/subscribe_forecast). */
  _wxSubscribe() {
    const conn = this._hass && this._hass.connection, id = this._config.weather;
    if (!conn || typeof conn.subscribeMessage !== 'function' || !this.isConnected) return;
    const old = this._wxSubs;
    if (old && old.id === id && !(old.retryAt && Date.now() >= old.retryAt)) return;
    this._wxUnsubscribe();
    const subs = this._wxSubs = { id, list: [] };
    let fails = 0;
    this._fc = {};
    for (const type of ['hourly', 'daily']) {
      const p = conn.subscribeMessage(msg => {
        if (this._wxSubs !== subs) return;
        this._fc[type] = (msg && msg.forecast) || [];
        this._fcVer = (this._fcVer || 0) + 1;
        this._wxSig = null;
        this._updateWeather();
      }, { type: 'weather/subscribe_forecast', entity_id: id, forecast_type: type });
      // a weather entity without this type of forecast refuses the subscription: no problem. Both refused
      // (the entity is not loaded yet, its service is down): try again in a minute, on the next hass update
      subs.list.push(Promise.resolve(p).catch(() => {
        if (++fails === 2 && this._wxSubs === subs) subs.retryAt = Date.now() + WX_RETRY;
        return null;
      }));
    }
  }

  _wxUnsubscribe() {
    const subs = this._wxSubs;
    this._wxSubs = null;
    if (subs) for (const p of subs.list) p.then(un => { if (typeof un === 'function') Promise.resolve(un()).catch(() => {}); });
  }

  _renderWeather(st, sun) {
    const box = this.shadowRoot.getElementById('wx');
    if (!box) return;
    // called on every hass update: nothing to do while the states it reads are the same objects
    const hass = this._hass, ind = this._config.indoor || {};
    const inputs = [st, sun, ind.temperature && hass.states[ind.temperature], ind.humidity && hass.states[ind.humidity],
      this._fcVer, hass.locale, hass.language, Math.floor(Date.now() / 60e3)];
    if (this._wxIn && inputs.every((v, i) => v === this._wxIn[i])) return;
    this._wxIn = inputs;
    const a = st && st.attributes, temp = a && Number(a.temperature);
    if (!st || a.temperature === undefined || a.temperature === null || !Number.isFinite(temp)) {
      if (this._wxSig !== 'off') { this._wxSig = 'off'; box.innerHTML = ''; }
      return;
    }
    const lang = (hass.locale && hass.locale.language) || hass.language || 'en';
    // the 12/24 h choice of the user's profile wins over the habit of the language
    const tf = hass.locale && hass.locale.time_format, cycle = tf === '24' ? 'h23' : tf === '12' ? 'h12' : undefined;
    if (!this._wxFmt || this._wxFmt.lang !== lang || this._wxFmt.cycle !== cycle) this._wxFmt = { lang, cycle,
      n0: new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }), n1: new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }),
      hour: new Intl.DateTimeFormat(lang, { hour: 'numeric', ...(cycle && { hourCycle: cycle }) }) };
    const F = this._wxFmt, num = (v, d = 0) => (d ? F.n1 : F.n0).format(v);
    const deg = v => `${num(Math.round(v))}°`;
    const now = Date.now(), fc = this._fc || {};
    const hourly = (fc.hourly || []).filter(f => Date.parse(f.datetime) > now - 3600e3 && Number.isFinite(f.temperature))
      .slice(0, FORECAST_HOURS + 1);
    // high and low: today's daily forecast, or else the next 24 hours
    let hi = null, lo = null;
    const d0 = (fc.daily || [])[0];
    if (d0 && Number.isFinite(d0.temperature)) { hi = d0.temperature; lo = Number.isFinite(d0.templow) ? d0.templow : null; }
    else if (hourly.length) { const ts = hourly.slice(0, FORECAST_HOURS).map(f => f.temperature); hi = Math.max(...ts); lo = Math.min(...ts); }
    // inside: the sensors of the `indoor` option
    const ins = [];
    const tIn = ind.temperature && hass.states[ind.temperature], hIn = ind.humidity && hass.states[ind.humidity];
    if (tIn && Number.isFinite(Number(tIn.state)) && tIn.state !== '') ins.push(`${num(Number(tIn.state), 1)}°`);
    if (hIn && Number.isFinite(Number(hIn.state)) && hIn.state !== '') ins.push(`${num(Number(hIn.state))}%`);
    const hourFmt = F.hour;
    const hours = [{ top: this.getText('now'), icon: weatherIcon(st.state, isNightAt(sun, now)), t: temp }];
    for (const f of hourly) {
      const t = Date.parse(f.datetime);
      if (t <= now) continue;
      if (hours.length > FORECAST_HOURS) break;
      hours.push({ top: hourFmt.format(new Date(t)), icon: weatherIcon(f.condition, isNightAt(sun, t)), t: f.temperature });
    }
    const sig = JSON.stringify([temp, st.state, hi, lo, ins, hours]);
    if (sig === this._wxSig) return;
    this._wxSig = sig;
    const old = box.querySelector('.hrs'), scroll = old ? old.scrollLeft : 0;
    const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const sub = [];
    if (hi !== null) sub.push(`<span>↑${deg(hi)}${lo !== null ? ` ↓${deg(lo)}` : ''}</span>`);
    if (ins.length) sub.push(`<span class="in"><span class="home">${HOME_SVG}</span>${ins.join(' · ')}</span>`);
    box.innerHTML = `<div class="t">${deg(temp)}</div>`
      + (sub.length ? `<div class="sub">${sub.join('')}</div>` : '')
      + (hours.length > 1 ? `<div class="hrs">${hours.map(h =>
        `<div>${esc(h.top)}<ha-icon icon="${h.icon}"></ha-icon>${deg(h.t)}</div>`).join('')}</div>` : '');
    const row = box.querySelector('.hrs');
    if (row && scroll) row.scrollLeft = scroll;      // a new forecast does not jump back to the start
  }

  /** Entities of the room's HA area (or its explicit `entities:` list), panel order.
   *  Public helper for subclasses; cached until the registries change. */
  areaEntities(room) {
    const hass = this._hass;
    if (!hass) return [];
    const ex = new Set(room.exclude);
    if (room.entities) return room.entities.map(e => (typeof e === 'string' ? e : e && e.entity)).filter(id => id && !ex.has(id));
    if (!room.area || !hass.entities) return [];
    // the registries change rarely: cache the lists until hass.entities/devices are replaced
    if (this._areaCacheKey !== hass.entities || this._areaCacheDev !== hass.devices) {
      this._areaCache = new Map(); this._areaCacheKey = hass.entities; this._areaCacheDev = hass.devices;
    }
    // the cache keeps every entity of the area, with or without a state: after a restart of Home Assistant
    // the states of slow integrations arrive later, and they must still show up
    const key = room.area + '|' + room.exclude.join();
    let c = this._areaCache.get(key);
    if (!c) {
      const devices = hass.devices || {}, ids = [];
      for (const [id, ent] of Object.entries(hass.entities)) {
        if (ex.has(id) || ent.hidden || ent.entity_category) continue;
        if (entityArea(ent, devices) === room.area) ids.push(id);
      }
      c = { ids, out: [], set: new Set() };
      this._areaCache.set(key, c);
    }
    const have = c.ids.filter(id => hass.states[id]);
    if (have.length !== c.out.length || have.some(id => !c.set.has(id))) {   // sorted again only when the set changes
      const rank = id => { const i = DOMAIN_ORDER.indexOf(id.split('.')[0]); return i < 0 ? 99 : i; };
      have.sort((a, b) => rank(a) - rank(b) || friendly(hass, a).localeCompare(friendly(hass, b)));
      c.out = have; c.set = new Set(have);
    }
    return c.out.slice();
  }

  /** Sensor of a room for a device class: `temperature:`/`humidity:` of the room (false = none), then the one
   *  chosen for the area in Home Assistant (Settings → Areas), then the area's first one with a room's value. */
  _roomSensor(room, dc, area) {
    const hass = this._hass;
    const own = room[dc];
    if (own === false) return null;          // `temperature: false`: this room shows none
    if (own) return own;
    const a = room.area && hass.areas && hass.areas[room.area];
    const chosen = a && a[`${dc}_entity_id`];
    if (chosen && hass.states[chosen]) return chosen;
    // the area's first one, leaving out temperatures no room has (an oven's probe, a boiler): -30…60 °C
    return area.find(id => id.startsWith('sensor.') && deviceClass(hass, id) === dc && (dc !== 'temperature' || roomLike(hass.states[id])));
  }

  /** The room a tap on `id` should open: its part_of parent; null if disabled. */
  _targetRoom(id) {
    let room = this._model.rooms.find(r => r.id === id);
    if (room && room.part_of) room = this._model.rooms.find(r => r.id === room.part_of);
    return room && !room.disabled ? room : null;
  }

  // ------------------------------------------------------------ HOOKS (override in subclasses)
  /** HOOK: display name of a room. */
  roomName(room) {
    if (room.name) return room.name;
    const a = room.area && this._hass && this._hass.areas && this._hass.areas[room.area];
    return a ? a.name : room.id;
  }

  /** HOOK: entity ids listed in the room panel. */
  getRoomEntities(room) {
    return this.areaEntities(room).filter(id => !PANEL_SKIP.has(id.split('.')[0]));
  }

  /** HOOK: overlay values for a room: { glow: {intensity 0..1, color [r,g,b]} | null, sub: string | null }. */
  getRoomState(room) {
    const hass = this._hass;
    const area = this.areaEntities(room);
    const placed = new Set(room.spots.map(sp => sp.entity));   // lights with a place make their own halo
    const lights = (room.lights || area.filter(id => id.startsWith('light.'))).filter(id => !placed.has(id));
    let n = 0, sum = 0, color = null;
    for (const id of lights) {
      const s = hass.states[id];
      if (!s || s.state !== 'on') continue;
      n++;
      sum += s.attributes.brightness != null ? s.attributes.brightness / 255 : 1;
      if (!color && Array.isArray(s.attributes.rgb_color)) color = s.attributes.rgb_color;
    }
    const glow = n ? { intensity: Math.max(0.25, sum / n), color: color || WARM } : null;
    const temp = this._roomSensor(room, 'temperature', area);
    const hum = this._roomSensor(room, 'humidity', area);
    const parts = [];
    const t = num(hass.states[temp]);
    if (t !== null) parts.push(`${t.toFixed(1)}°`);
    const h = num(hass.states[hum]);
    if (h !== null) parts.push(`${Math.round(h)}%`);
    return { glow, sub: parts.length ? parts.join(' · ') : null };
  }

  /** HOOK: fill the room panel. Default: environment sensors as chips, then renderPanelTop(), then the
   *  entities in sections (the `sections` option), each one from createPanelTile() or a native tile card. */
  async renderRoomPanel(room, list) {
    const seq = this._panelSeq;
    this._dtConsumed = new Set();
    const ids = this.getRoomEntities(room);
    const chipIds = ids.filter(id => this.isPanelChip(id));
    const chips = this.shadowRoot.getElementById('pChips');
    for (const id of chipIds) chips.appendChild(this._panelAdd(this._chip(id)));
    for (const el of this.renderPanelTop(room) || []) if (el) list.appendChild(this._panelAdd(el));
    if (!ids.length) {
      const p = document.createElement('div');
      p.className = 'empty';
      p.textContent = this.getText(room.area || room.entities ? 'no_entities' : 'no_area');
      list.appendChild(p);
      return;
    }
    const helpers = await this._cardHelpers();
    if (seq !== this._panelSeq) return;       // the panel changed while loading
    const rest = ids.filter(id => !chipIds.includes(id));
    for (const sec of this._config.sections || DEFAULT_SECTIONS) {
      const secIds = rest.filter(id => sec.domains.includes(id.split('.')[0]));
      const head = secIds.length && this._sectionHead(sec, secIds);
      const tiles = [];
      for (const id of secIds) {
        const t = this.createPanelTile(id, room);
        if (t === false) continue;
        tiles.push(t || this._nativeTile(id, helpers));
      }
      if (!tiles.length) continue;
      const grid = document.createElement('div');
      grid.className = 'grid';
      list.appendChild(this._panelAdd(head));
      for (const t of tiles) grid.appendChild(this._panelAdd(t));
      list.appendChild(grid);
    }
  }

  /** HOOK: true when an entity goes in the chips row at the top of the panel instead of a section.
   *  Default: temperature, humidity and illuminance sensors; motion, occupancy, door, window, moisture. */
  /** HOOK: a light with a place in the room: { intensity 0..1 (0 = off), color [r, g, b] }. */
  getLightSpotState(id) {
    const s = this._hass.states[id];
    if (!s || s.state !== 'on') return { intensity: 0, color: null };
    const b = s.attributes.brightness;
    return { intensity: b != null ? Math.max(0.15, b / 255) : 1,
      color: Array.isArray(s.attributes.rgb_color) ? s.attributes.rgb_color : WARM };
  }

  /** HOOK: the air of a climate unit: null (off) or { mode: cool|heat|dry|fan, active, label }.
   *  `active` = it is working now (waves move); otherwise a faint tint of its mode. */
  getClimateState(id) {
    const s = this._hass.states[id];
    if (!s || ['off', 'unavailable', 'unknown'].includes(s.state)) return null;
    const a = s.attributes, act = a.hvac_action;
    if (act === 'off') return null;
    const byMode = { cool: 'cool', heat: 'heat', dry: 'dry', fan_only: 'fan' }[s.state] || 'fan';
    const byAct = { cooling: 'cool', heating: 'heat', preheating: 'heat', defrosting: 'heat', drying: 'dry', fan: 'fan' }[act];
    const deg = v => `${Number(v) % 1 ? Number(v).toFixed(1) : Number(v)}°`;
    const label = a.temperature != null ? deg(a.temperature)
      : a.target_temp_low != null && a.target_temp_high != null ? `${deg(a.target_temp_low)}–${deg(a.target_temp_high)}` : '';
    // no hvac_action from the integration: its mode says what it is doing
    return { mode: byAct || byMode, active: act == null ? s.state !== 'heat_cool' && s.state !== 'auto' : !!byAct, label };
  }

  isPanelChip(id) {
    const cls = CHIP_CLASSES[id.split('.')[0]];
    return !!cls && cls.includes(deviceClass(this._hass, id));
  }

  /** HOOK: texts of the card, by key: no_entities, no_area, all_lights, and the device words in DEVICE_TEXT
   *  (null there = the state as Home Assistant shows it). Section names: the `sections` option. */
  getText(key) { return key in TEXT ? TEXT[key] : super.getText(key); }

  /** HOOK: elements placed above the sections (called first on every render). Default: none. */
  renderPanelTop(room) { return []; }   // eslint-disable-line no-unused-vars

  /** HOOK: the element for one entity of the panel: an element, null for the default tile card,
   *  false to leave the entity out. An element with a `hass` setter gets every hass update. */
  createPanelTile(id, room) {   // eslint-disable-line no-unused-vars
    if (this._config.tiles === 'native') return null;
    if (id.startsWith('light.')) {
      if (this._dtConsumed.has(id)) return false;            // already in a light group's tile
      const g = this.deviceGroup(id);
      if (g) g.entities.forEach(e => this._dtConsumed.add(e));
    }
    return this.createDeviceTile(id);                       // null: the native tile card
  }

  /** HOOK: tap on a window or door. Default: the popup of its cover, else more-info of its contact sensor. */
  /** HOOK: tap on a device drawn in the plan (a lamp, the badge of a climate unit). Default: its popup
   *  (more-info with `tiles: native`). */
  onDeviceTap(id) {
    if (this._config.tiles !== 'native') this.openDevicePopup(id);
    else this.openMoreInfo(id);
  }

  onOpeningTap(opening) {
    if (opening.cover && this._config.tiles !== 'native') this.openDevicePopup(opening.cover);
    else if (opening.cover || opening.contact) this.openMoreInfo(opening.cover || opening.contact);
  }

  /** HOOK (DeviceTiles): the light group of an entity, from the `light_groups` option. */
  deviceGroup(id) {
    return (this._config.light_groups || []).find(g => g.entities.includes(id)) || null;
  }

  /** HOOK (DeviceTiles): the TV Remote Card config of a media player, from the `media_remotes` option. */
  mediaRemote(id) {
    return (this._config.media_remotes || []).find(r => r.media_player === id) || null;
  }

  /** HOOK (DeviceTiles): the X20+ Vacuum Card config of a vacuum, from the `vacuum_cards` option. */
  vacuumCard(id) {
    return (this._config.vacuum_cards || []).find(r => r.vacuum === id) || null;
  }

  /** The home's devices doing something now (for the overview chips): a climate that is on, a vacuum that is
   *  cleaning or returning, a media player that is playing, a cover that is moving — plus any entity listed in
   *  the `active` option that is on. Scoped to the entities in the plan's areas. `active: false` → none. */
  _activeDevices() {
    const hass = this._hass;
    if (!hass || this._config.active === false) return [];
    const areas = new Set((this._model.rooms || []).map(r => r.area).filter(Boolean));
    const extra = Array.isArray(this._config.active) ? this._config.active : [];
    const seen = new Set(), out = [];
    const add = (id, generic) => {
      if (seen.has(id)) return;
      const st = hass.states[id];
      if (!st) return;
      const act = this.getActiveInfo(id, st, generic);
      if (act) { seen.add(id); out.push({ id, ...act }); }
    };
    const devices = hass.devices || {};
    for (const id in (hass.entities || {})) {
      const area = entityArea(hass.entities[id], devices);   // the entity's own area, else its device's
      if (area && areas.has(area)) add(id, false);              // auto: only climate/vacuum/media/cover
    }
    for (const id of extra) add(id, true);                          // listed in `active`: any "on"/"running" device
    return out;
  }

  /** Whether an entity counts as active, and the chip's icon and label; null when it is not. */
  _activeOf(id, st) {
    const dom = id.split('.')[0], a = st.attributes, s = st.state, name = a.friendly_name || id;
    if (dom === 'climate') {
      if (['off', 'unavailable', 'unknown'].includes(s)) return null;
      const t = typeof a.temperature === 'number' ? ` · ${a.temperature}°` : '';
      return { name, sub: s.replace(/_/g, ' ') + t, sev: null, label: name + t };
    }
    if (dom === 'vacuum') return ['cleaning', 'returning'].includes(s) ? { name, sub: s, sev: null, label: name } : null;
    if (dom === 'media_player') return s === 'playing' ? { name, sub: a.media_title || '', sev: null, label: a.media_title || name } : null;
    if (dom === 'cover') return ['opening', 'closing'].includes(s) ? { name, sub: s, sev: null, label: name } : null;
    return null;
  }

  /** HOOK: whether an entity is at work, for the overview chips: `{ name, sub, sev }` (sev: null, 'warn' or
   *  'alert' colours the dot) or null. `listed` = the entity is in the `active` option. Default: a climate that
   *  is on, a vacuum cleaning or returning, a media player playing, a cover moving; a listed entity also when it
   *  is on / running (`on`, `run`, `running`, …). */
  getActiveInfo(id, state, listed) {
    return this._activeOf(id, state) || (listed ? this._activeGeneric(id, state) : null);
  }

  /** For an entity listed in `active`: active when on / running; its icon and name. */
  _activeGeneric(id, st) {
    const a = st.attributes;
    return ['on', 'run', 'running', 'cleaning', 'active', 'home', 'playing', 'open'].includes(st.state)
      ? { name: a.friendly_name || id, sub: '', sev: null, label: a.friendly_name || id } : null;
  }

  /** HOOK: second line of the panel header. Default: "16.6 m² · 21.4° · 48%". Return '' to hide it. */
  getRoomMeta(room, state) {
    const m2 = Math.abs(polyArea(room.poly)) / 10000;
    return [`${m2.toFixed(1)} m²`, state && state.sub].filter(Boolean).join(' · ');
  }

  // ------------------------------------------------------------ overview (power / shopping / active) — 0.5.0
  _ovEsc(v) { return String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  _ovRender() {
    const hass = this._hass;
    if (!hass) return;
    this._ovRenderPower(this._config.power, hass);
    this._ovRenderTodo(this._config.todo, hass);
    const active = this._activeDevices();
    this._ovRenderActive(active);
    const col = this.shadowRoot.getElementById('fp-ovcol'), show = this.shadowRoot.getElementById('fp-ovshow');
    const has = !!this._config.power || !!this._config.todo || active.length > 0;
    if (col) col.style.display = has ? '' : 'none';
    if (show) show.classList.toggle('on', has && !!this._ovHidden);
    let w = 0; try { w = (has && col) ? Math.round(col.getBoundingClientRect().width) : 0; } catch (e) { w = 0; }
    if (w !== this._ovW) { this._ovW = w; if (!this._room) this.refreshInset(); }
  }

  /** Collapse or reveal the right column; the plan re-frames to use the freed space. */
  _ovToggle(hidden) {
    this._ovHidden = hidden;
    const col = this.shadowRoot.getElementById('fp-ovcol'), show = this.shadowRoot.getElementById('fp-ovshow');
    if (col) col.classList.toggle('hidden', hidden);
    if (show) show.classList.toggle('on', hidden);
    try { localStorage.setItem('fp3d:ov-hidden', hidden ? '1' : '0'); } catch (e) { /* private mode */ }
    if (!this._room) this.refreshInset();
  }

  _ovRenderPower(cfg, hass) {
    const el = this.shadowRoot.getElementById('fp-pwr');
    if (!el) return;
    if (!cfg) { if (el.innerHTML) { el.innerHTML = ''; el._pSig = null; } return; }
    const h = hass, T = k => this.getText(k);
    const max = cfg.max || 3000, warn = typeof cfg.warn === 'number' ? cfg.warn : 0.8, crit = 0.9;
    const info = this._ovPowerInfo();
    const kw = x => (x / 1000).toFixed(2);
    const expanded = !!this._ovPwrOpen, tab = this._ovTab || (this._ovTab = '1h');
    const hist = this._ovHist && this._ovHist[tab];
    const fsEnt = cfg.switch && h.states[cfg.switch], fsOn = !!fsEnt && fsEnt.state === 'on';
    const pname = (h.states[cfg.entity] && h.states[cfg.entity].attributes.friendly_name) || T('power');
    const sig = (info ? `${Math.round(info.w)}|${info.partial}|${info.offline ? 1 : 0}` : 'na')
      + `|${expanded ? 1 : 0}|${tab}|${fsOn ? 1 : 0}|${hist ? hist.t : 0}|${cfg.switch ? 1 : 0}`;
    if (sig === el._pSig) return;
    el._pSig = sig;
    if (!info) {
      el.innerHTML = `<div class="fpo-pwr"><div class="fpo-pwrtop"><ha-icon class="fpo-flash" icon="mdi:flash"></ha-icon>`
        + `<span class="fpo-pwrtl">${this._ovEsc(pname)}</span><span class="fpo-pwrtag na">${this._ovEsc(T('power_na'))}</span></div>`
        + `<div class="fpo-pwrnum"><span class="fpo-pwrkw" style="color:#aeb6c0">—</span><span class="fpo-pwru">kW / ${kw(max)} kW</span></div>`
        + `<div class="fpo-pwrbar"><i style="width:0"></i></div></div>`;
      return;
    }
    const w = info.w, f = w / max, fc = Math.min(f, 1);
    const col = f > crit ? '#ff6b6b' : f > warn ? '#ffb35c' : '#7ad19a';
    const series = hist ? hist.series.slice() : null;
    if (series && series.length) series[series.length - 1] = w / 1000;
    const peak = series ? Math.max(...series) : null, avg = series ? series.reduce((a, b) => a + b, 0) / series.length : null;
    const PAL = ['#7fb8e8', '#ff8a6b', '#7fd29a', '#c49bff', '#ffce5a', '#ef9bd0'];
    const loads = (cfg.devices || []).filter(id => h.states[id]).map((id, i) => ({
      n: h.states[id].attributes.friendly_name || id, w: Math.max(0, this._ovToW(h.states[id]) || 0), c: PAL[i % PAL.length] }));
    if (!info.partial) { const rest = w - loads.reduce((a, l) => a + l.w, 0); if (rest > 20) loads.push({ n: T('other_power'), w: rest, c: '#9aa3ad' }); }
    const labTab = { '1h': T('last_hour'), '12h': T('last_12h'), '24h': T('last_24h') }[tab];
    const lim = (max / 1000) % 1 ? (max / 1000).toFixed(1) : String(max / 1000);
    el.innerHTML = `<div class="fpo-pwr${expanded ? ' expanded' : ''}">
      <div class="fpo-pwrtop"><ha-icon class="fpo-flash" icon="mdi:flash"></ha-icon><span class="fpo-pwrtl">${this._ovEsc(pname)}</span>`
      + `${info.offline ? `<span class="fpo-pwrtag warn"><ha-icon icon="mdi:flash-alert"></ha-icon>${this._ovEsc(T('meter_offline'))}</span>` : info.partial ? `<span class="fpo-pwrtag">${this._ovEsc(T('partial'))}</span>` : ''}`
      + `<ha-icon class="fpo-pwrchev" icon="mdi:chevron-down"></ha-icon></div>
      <div class="fpo-pwrnum"><span class="fpo-pwrkw" style="color:${info.offline ? '#aeb6c0' : f > warn ? col : '#fff'}">${kw(w)}</span><span class="fpo-pwru">kW / ${kw(max)} kW</span></div>
      <div class="fpo-pwrbar"><i style="width:${(fc * 100).toFixed(1)}%;background:${col}"></i></div>
      <div class="fpo-pwrmid">
        <div class="fpo-pwrtabs">${['1h', '12h', '24h'].map(t => `<button data-t="${t}" class="${tab === t ? 'on' : ''}">${t.replace('h', ' h')}</button>`).join('')}</div>
        <div class="fpo-pwrgraph">${series ? this._ovGraph(series, max) : `<div class="fpo-pwrgstats" style="height:104px;align-items:center;justify-content:center">${this._ovEsc(T('loading_history'))}</div>`}<span class="fpo-pwrglab">${this._ovEsc(T('threshold').replace('{v}', lim))}</span></div>
        <div class="fpo-pwrgstats"><span>${this._ovEsc(labTab)}</span>${peak != null ? `<span>${this._ovEsc(T('peak'))} <b>${kw(peak * 1000)}</b></span><span>${this._ovEsc(T('average'))} <b>${kw(avg * 1000)}</b></span>` : ''}</div>
        ${loads.length ? `<div class="fpo-pwrlab">${this._ovEsc(T('breakdown'))}</div>
        <div class="fpo-pwrstack">${loads.map(l => `<span style="background:${l.c};width:${(l.w / max * 100).toFixed(1)}%"></span>`).join('')}</div>
        <div class="fpo-pwrlegend">${loads.map(l => `<div class="fpo-pwrlg"><span class="fpo-sw" style="background:${l.c}"></span><span class="fpo-nm">${this._ovEsc(l.n)}</span><span class="fpo-w">${Math.round(l.w)} W</span></div>`).join('')}</div>` : ''}
        ${cfg.switch ? `<div class="fpo-pwrtoggle"><div>${this._ovEsc(T('fail_safe'))}</div><div class="fpo-pwrsw ${fsOn ? 'on' : ''}${fsEnt ? '' : ' dis'}" data-auto></div></div>` : ''}
      </div></div>`;
    el.querySelector('.fpo-pwrtop').onclick = () => {
      this._ovPwrOpen = !this._ovPwrOpen;
      if (this._ovPwrOpen) this._ovFetchHist(this._ovTab || '1h');
      el._pSig = null; this._ovRenderPower(cfg, this._hass);
    };
    el.querySelectorAll('.fpo-pwrtabs button').forEach(b => b.onclick = e => {
      e.stopPropagation(); this._ovTab = b.dataset.t; this._ovFetchHist(this._ovTab);
      el._pSig = null; this._ovRenderPower(cfg, this._hass);
    });
    const tg = el.querySelector('[data-auto]');
    if (tg) tg.onclick = e => {
      e.stopPropagation();
      if (!cfg.switch || !h.states[cfg.switch]) return;
      this._dtSvc(cfg.switch.split('.')[0], 'toggle', { entity_id: cfg.switch });
      el._pSig = null; this._ovRenderPower(cfg, this._hass);
    };
  }

  _ovRenderTodo(cfg, hass) {
    const el = this.shadowRoot.getElementById('fp-todo');
    if (!el) return;
    if (!cfg) { if (el.innerHTML) { el.innerHTML = ''; el._tSig = null; } return; }
    const h = hass, T = k => this.getText(k);
    if (this._ovTodoItems === undefined && !this._ovTodoBusy) this._ovFetchTodo();   // one list fetch so the preview has items
    const st = h.states[cfg.entity], n = st ? Number(st.state) : NaN;
    const expanded = !!this._ovTodoOpen, items = this._ovTodoItems || null;
    const count = Number.isFinite(n) ? n : (items ? items.length : 0);
    // the entity's state is the number of open items: when it changes (edited elsewhere) fetch the list again
    if (Number.isFinite(n) && this._ovTodoCount !== undefined && n !== this._ovTodoCount) this._ovFetchTodo();
    this._ovTodoCount = Number.isFinite(n) ? n : this._ovTodoCount;
    const sig = `${count}|${expanded ? 1 : 0}|${items ? items.map(i => i.summary).join('§') : '-'}`;
    if (sig === el._tSig) return;
    el._tSig = sig;
    const name = (st && st.attributes.friendly_name) || T('shopping');
    const prev = items && items.length ? items.map(i => i.summary).join(', ') : T('nothing_to_buy');
    const tag = count > 0 ? `<span class="fpo-shtag">${count}</span>` : '';
    const rows = items ? (items.length ? items.map(i => `<div class="fpo-shitem"><span class="fpo-shnm">${this._ovEsc(i.summary)}</span><ha-icon class="fpo-shdel" icon="mdi:close" data-sum="${this._ovEsc(i.uid || i.summary)}"></ha-icon></div>`).join('') : `<div class="fpo-shempty">${this._ovEsc(T('empty_list'))}</div>`) : `<div class="fpo-shempty">…</div>`;
    const bindRows = () => el.querySelectorAll('.fpo-shdel').forEach(d => d.onclick = e => {
      e.stopPropagation();
      this._dtSvc('todo', 'remove_item', { entity_id: cfg.entity, item: d.dataset.sum });
      setTimeout(() => this._ovFetchTodo(), 400);
    });
    // open and still open: keep the field (what is being typed, the focus, the phone's keyboard), renew the rest
    const box = expanded && el.querySelector('.fpo-shop.expanded .fpo-shrows');
    if (box) {
      const old = el.querySelector('.fpo-shtag'), chev = el.querySelector('.fpo-shchev');
      if (old) old.remove();
      if (tag) chev.insertAdjacentHTML('beforebegin', tag);
      el.querySelector('.fpo-shprev').textContent = prev;
      box.innerHTML = rows;
      bindRows();
      return;
    }
    el.innerHTML = `<div class="fpo-shop${expanded ? ' expanded' : ''}">
      <div class="fpo-shtop"><ha-icon class="fpo-cart" icon="mdi:cart"></ha-icon><span class="fpo-shtl">${this._ovEsc(name)}</span>`
      + `${tag}<ha-icon class="fpo-shchev" icon="mdi:chevron-down"></ha-icon></div>
      <div class="fpo-shprev">${this._ovEsc(prev)}</div>
      <div class="fpo-shbody">
        <div class="fpo-shadd"><input type="text" placeholder="${this._ovEsc(T('add_item'))}"><button>+</button></div>`
      + `<div class="fpo-shrows">${rows}</div>
      </div></div>`;
    el.querySelector('.fpo-shtop').onclick = () => {
      this._ovTodoOpen = !this._ovTodoOpen;
      if (this._ovTodoOpen) this._ovFetchTodo();
      el._tSig = null; this._ovRenderTodo(cfg, this._hass);
    };
    const inp = el.querySelector('.fpo-shadd input'), btn = el.querySelector('.fpo-shadd button');
    if (inp) {
      const add = () => { const v = inp.value.trim(); if (!v) return; this._dtSvc('todo', 'add_item', { entity_id: cfg.entity, item: v }); inp.value = ''; setTimeout(() => this._ovFetchTodo(), 400); };
      btn.onclick = e => { e.stopPropagation(); add(); };
      inp.onkeydown = e => { if (e.key === 'Enter') { e.stopPropagation(); add(); } };
      inp.onclick = e => e.stopPropagation();
    }
    bindRows();
  }

  _ovRenderActive(list = this._activeDevices()) {
    const box = this.shadowRoot.getElementById('fp-active');
    if (!box) return;
    const sig = JSON.stringify(list.map(d => [d.id, d.name, d.sub, d.sev]));
    if (box._sig === sig) return;
    box._sig = sig;
    box.innerHTML = '';
    for (const d of list) {
      const b = document.createElement('div');
      b.className = 'fpo-jchip';
      b.innerHTML = `<span class="fpo-jdot${d.sev ? ' ' + d.sev : ''}"></span><div class="fpo-jmeta">`
        + `<div class="fpo-jnm">${this._ovEsc(d.name)}</div>${d.sub ? `<div class="fpo-jst">${this._ovEsc(d.sub)}</div>` : ''}</div>`;
      b.onclick = () => this.openDevicePopup(d.id);
      box.appendChild(b);
    }
  }

  _ovToW(st) { const v = parseFloat(st.state); if (isNaN(v)) return NaN; return /kw/i.test(st.attributes.unit_of_measurement || 'W') ? v * 1000 : v; }
  _ovPowerInfo() {
    const h = this._hass, cfg = this._config.power; if (!h || !cfg) return null;
    const tot = h.states[cfg.entity];
    if (tot) { const w = this._ovToW(tot); if (!isNaN(w)) return { w, partial: false }; }
    const offline = !!tot;
    let sum = 0, any = false;
    for (const id of (cfg.devices || [])) { const d = h.states[id]; if (d) { const v = this._ovToW(d); if (!isNaN(v)) { sum += v; any = true; } } }
    if (any) return { w: sum, partial: true, offline };
    return offline ? { w: 0, partial: true, offline: true } : null;
  }
  _ovGraph(s, max) {
    const W = 272, H = 104, CHMAX = (max / 1000) * 1.1, n = s.length;
    const x = i => i / (n - 1) * W, y = v => H - (v / CHMAX) * (H - 8) - 4, cur = s[n - 1];
    const col = cur > max / 1000 * 0.9 ? '#ff6b6b' : cur > max / 1000 * 0.8 ? '#ffb35c' : '#7ad19a';
    let area = `M0 ${H} L0 ${y(s[0]).toFixed(1)}`, line = `M0 ${y(s[0]).toFixed(1)}`;
    s.forEach((p, i) => { const X = x(i).toFixed(1), Y = y(p).toFixed(1); area += ` L${X} ${Y}`; line += ` L${X} ${Y}`; });
    area += ` L${W} ${H} Z`;
    const yLim = y(max / 1000).toFixed(1);
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`
      + `<defs><linearGradient id="fp-pgrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".34"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>`
      + `<path d="${area}" fill="url(#fp-pgrad)"/><path d="${line}" fill="none" stroke="${col}" stroke-width="2"/>`
      + `<circle cx="${W}" cy="${y(cur).toFixed(1)}" r="3.4" fill="${col}"/>`
      + `<line x1="0" y1="${yLim}" x2="${W}" y2="${yLim}" stroke="#ff6b6b" stroke-width="1.4" stroke-dasharray="5 4" opacity=".85"/></svg>`;
  }
  async _ovFetchHist(tab) {
    const h = this._hass, cfg = this._config.power; if (!h || !cfg || !h.connection) return;
    this._ovHist = this._ovHist || {};
    if (this._ovHist[tab] && Date.now() - this._ovHist[tab].t < 60000) return;
    if (this._ovHistBusy === tab) return;
    this._ovHistBusy = tab;
    const hours = tab === '1h' ? 1 : tab === '12h' ? 12 : 24;
    const end = new Date(), start = new Date(end.getTime() - hours * 3600 * 1000);
    const ents = h.states[cfg.entity] ? [cfg.entity] : (cfg.devices || []).filter(id => h.states[id]);
    try {
      const res = await h.connection.sendMessagePromise({ type: 'history/history_during_period',
        start_time: start.toISOString(), end_time: end.toISOString(), entity_ids: ents,
        include_start_time_state: true, minimal_response: true, no_attributes: true });
      const byEnt = {};
      for (const e of ents) {
        const arr = (res && res[e]) || [];
        const kwUnit = h.states[e] && /kw/i.test(h.states[e].attributes.unit_of_measurement || 'W');
        byEnt[e] = arr.map(pt => ({ t: pt.lu != null ? pt.lu * 1000 : Date.parse(pt.last_changed || pt.lc || 0),
          v: parseFloat(pt.s != null ? pt.s : pt.state) * (kwUnit ? 1000 : 1) })).filter(pt => !isNaN(pt.v) && !isNaN(pt.t));
      }
      const n = hours === 1 ? 30 : hours === 12 ? 48 : 60;
      this._ovHist[tab] = { t: Date.now(), series: this._ovSampleSum(byEnt, start.getTime(), end.getTime(), n) };
      if (this._config.power) { const el = this.shadowRoot.getElementById('fp-pwr'); if (el) el._pSig = null; this._ovRenderPower(this._config.power, h); }
    } catch (e) { /* no history: the widget just shows no graph */ }
    this._ovHistBusy = null;
  }
  _ovSampleSum(byEnt, start, end, n) {
    const ents = Object.keys(byEnt), idx = {}, cur = {};
    ents.forEach(e => { idx[e] = 0; cur[e] = 0; });
    const out = [];
    for (let i = 0; i < n; i++) {
      const ts = start + (end - start) * i / (n - 1);
      for (const e of ents) { const a = byEnt[e]; while (idx[e] < a.length && a[idx[e]].t <= ts) { cur[e] = a[idx[e]].v; idx[e]++; } }
      let sum = 0; for (const e of ents) sum += cur[e];
      out.push(sum / 1000);
    }
    return out;
  }
  _ovFetchTodo() {
    const h = this._hass, cfg = this._config.todo; if (!h || !cfg || !h.connection) return;
    if (this._ovTodoBusy) { this._ovTodoAgain = true; return; }
    this._ovTodoBusy = true; this._ovTodoAgain = false;
    const done = () => { this._ovTodoBusy = false; if (this._ovTodoAgain) this._ovFetchTodo(); };
    h.connection.sendMessagePromise({ type: 'todo/item/list', entity_id: cfg.entity }).then(res => {
      this._ovTodoItems = ((res && res.items) || []).filter(i => i.status !== 'completed');
      const el = this.shadowRoot.getElementById('fp-todo'); if (el) el._tSig = null;
      this._ovRenderTodo(cfg, this._hass || h);
      done();
    }).catch(done);
  }

  /** HOOK: space covered over the 3D view, {left, right, top, bottom} in px, so the plan is
   *  framed in the free area. Default: the room panel (left, or bottom on narrow cards). */
  getViewInset(roomId) {
    if (roomId) return this.$panel ? (this.isMobile ? { bottom: this.$panel.offsetHeight } : { left: this.$panel.offsetWidth }) : null;
    if (this.isMobile || this._ovHidden) return null;   // overview: inset for the right column
    const col = this.shadowRoot && this.shadowRoot.getElementById('fp-ovcol');
    if (!col || col.style.display === 'none') return null;
    let w = 0; try { w = Math.round(col.getBoundingClientRect().width); } catch (e) { w = 0; }
    return w > 0 ? { right: w + 24 } : null;
  }

  /** HOOK: 'dark' or 'light'. Default from the `theme` option: auto = Home Assistant's dark mode,
   *  sun = dark after sunset (sun.sun), or a fixed dark / light. Called on every hass update. */
  getTheme() {
    const t = (this._config && this._config.theme) || 'auto';
    if (t === 'dark' || t === 'light') return t;
    const hass = this._hass;
    if (t === 'sun') {
      const s = hass && hass.states['sun.sun'];
      if (s && (s.state === 'below_horizon' || s.state === 'above_horizon')) return s.state === 'below_horizon' ? 'dark' : 'light';
    }
    const dark = hass && hass.themes ? hass.themes.darkMode : true;
    return dark === false ? 'light' : 'dark';
  }

  /** HOOK: called once the 3D scene exists (add objects with scene.addToRoom). */
  onSceneReady(scene) {}  // eslint-disable-line no-unused-vars

  /** HOOK: called after every hass update has been applied to the scene. */
  onHassUpdate(hass) {}   // eslint-disable-line no-unused-vars

  /** HOOK: extra CSS for the shadow root. */
  extraStyles() { return ''; }

  // ------------------------------------------------------------ actions
  /** Opens a room (zoom + panel) or goes back to the overview with null. */
  selectRoom(id) {
    const room = id ? this._targetRoom(id) : null;
    if (!this._scene || (id && !room)) return;
    if (!room) {
      const was = this._room;
      this._closePanel();
      this.closeDevicePopup();
      this.refreshInset();
      if (was) this._scene.focusRoom(null);
    } else if (this._room !== room.id) {
      this._openPanel(room);
      this.refreshInset();
      this._scene.focusRoom(room.id);
    }
    this.dispatchEvent(new CustomEvent('floorplan-room-changed', { detail: { room: this._room }, bubbles: true, composed: true }));
  }

  /** Pushes the current hass to every live element of the open panel again (after a local change). */
  refreshPanel() {
    for (const el of this._panelLive) {
      try { el.hass = this._hass; } catch (e) { console.error('floorplan-3d-card: panel update', e); }
    }
  }

  openMoreInfo(entityId) {
    this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
  }

  _onPick(hit) {
    if (!hit) { if (this._room) this.selectRoom(null); return; }
    if (hit.kind === 'device') { this.onDeviceTap(hit.id); return; }
    if (hit.kind === 'room') {
      const room = this._targetRoom(hit.id);
      if (room) this.selectRoom(room.id);
      return;
    }
    const op = hit.opening;
    // a ghosted window belongs to another room: go there first (a room with something to show)
    const rooms = [...new Set(op.rooms.map(id => this._targetRoom(id)).filter(Boolean))];
    if (this._room && rooms.length && !rooms.some(r => r.id === this._room)) {
      const go = rooms.find(r => r.area || r.entities) || rooms[0];
      this.selectRoom(go.id);
      return;
    }
    this.onOpeningTap(op);
  }

  _openPanel(room) {
    this._closePanel();
    this.closeDevicePopup();
    this._room = room.id;
    this.$wrap.classList.add('room');
    const root = this.shadowRoot;
    root.getElementById('pName').textContent = this.roomName(room);
    this._refreshPanelMeta();
    this._enterN = 0;
    const head = root.getElementById('pHead');
    head.classList.remove('fp-in');
    void head.offsetWidth;                    // restart the entry animation on every room change
    this._enter(head);
    const list = root.getElementById('pList');
    const seq = this._panelSeq;
    Promise.resolve(this.renderRoomPanel(room, list))
      .then(() => { if (seq === this._panelSeq) this.refreshInset(); })   // a bottom drawer sizes to its content
      .catch(e => this._showError(e.message));
  }

  /** Registers a panel element: entry animation (a .grid tile by tile) and, with a `hass` setter, live updates. */
  _panelAdd(el) {
    if (el.classList && el.classList.contains('grid')) for (const c of el.children) this._enter(c);
    else this._enter(el);
    if ('hass' in el) {
      this._panelLive.push(el);
      if (this._hass) el.hass = this._hass;
    }
    return el;
  }

  _enter(el) {
    if (!el.classList) return;
    el.classList.add('fp-in');
    el.style.animationDelay = (0.02 + Math.min(this._enterN++, 18) * 0.04).toFixed(2) + 's';
  }

  _cardHelpers() {
    if (!this._helpers) this._helpers = window.loadCardHelpers ? window.loadCardHelpers().catch(() => null) : Promise.resolve(null);
    return this._helpers;
  }

  _sectionHead(sec, ids) {
    const head = document.createElement('div');
    head.className = 'sec';
    const t = document.createElement('span');
    t.textContent = sec.name;
    head.appendChild(t);
    const lights = ids.filter(id => id.startsWith('light.'));
    if (lights.length && lights.length === ids.length) {
      // one switch for every light of the room
      const lab = document.createElement('label');
      lab.className = 'gtog';
      lab.setAttribute('aria-label', this.getText('all_lights'));
      const input = document.createElement('input');
      input.type = 'checkbox';
      const kn = document.createElement('span');
      kn.className = 'kn';
      lab.append(input, kn);
      input.onchange = () => this._hass && this._hass.callService('light', input.checked ? 'turn_on' : 'turn_off', { entity_id: lights });
      head.appendChild(lab);
      Object.defineProperty(head, 'hass', { configurable: true, set: hass => {
        input.checked = !!hass && lights.some(id => hass.states[id] && hass.states[id].state === 'on');
      } });
    }
    return head;
  }

  _chip(id) {
    const chip = document.createElement('div');
    chip.className = 'chip';
    const icon = document.createElement('ha-state-icon');
    const val = document.createElement('span');
    chip.append(icon, val);
    chip.onclick = () => this.openMoreInfo(id);
    Object.defineProperty(chip, 'hass', { configurable: true, set: hass => {
      const s = hass && hass.states[id];
      if (!s) return;
      icon.hass = hass;
      icon.stateObj = s;
      val.textContent = formatState(hass, s);
      chip.classList.toggle('on', ON_STATES.has(s.state));
    } });
    return chip;
  }

  _nativeTile(id, helpers) {
    const dom = id.split('.')[0];
    if (helpers) {
      try {
        const cfg = { type: 'tile', entity: id };
        if (TILE_FEATURES[dom]) cfg.features = TILE_FEATURES[dom];
        const card = helpers.createCardElement(cfg);
        const cell = document.createElement('div');
        if (WIDE_DOMAINS.has(dom)) cell.className = 'wide';
        cell.appendChild(card);
        Object.defineProperty(cell, 'hass', { configurable: true, set: hass => { card.hass = hass; } });
        return cell;
      } catch (e) { /* plain row below */ }
    }
    return this._plainRow(id);
  }

  _refreshPanelMeta() {
    const room = this._model.rooms.find(r => r.id === this._room);
    if (!room) return;
    const st = this._hass ? this.getRoomState(room) : null;
    this.shadowRoot.getElementById('pMeta').textContent = this.getRoomMeta(room, st) || '';
  }

  _closePanel() {
    this._room = null;
    this._panelSeq++;
    this._panelLive = [];
    if (this.$wrap) this.$wrap.classList.remove('room');
    for (const id of ['pList', 'pChips']) {
      const el = this.shadowRoot.getElementById(id);
      if (el) el.innerHTML = '';
    }
  }

  _plainRow(id) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<span class="n"></span><span class="s"></span>';
    const draw = hass => {
      const s = hass.states[id];
      row.querySelector('.n').textContent = friendly(hass, id);
      row.querySelector('.s').textContent = s ? formatState(hass, s) : 'missing';
      row.classList.toggle('on', !!s && ON_STATES.has(s.state));
    };
    Object.defineProperty(row, 'hass', { configurable: true, set: draw });
    row.onclick = () => this.openMoreInfo(id);
    return row;
  }
}

// extensions can reach everything from the element class, without importing by path:
//   await customElements.whenDefined('floorplan-3d-card'); const Base = customElements.get('floorplan-3d-card');
Object.assign(Floorplan3DCard, { THREE, FloorplanScene, normalizeConfig, buildPlan, VERSION, DeviceTiles, DEVICE_CSS, DEVICE_TEXT });

// ------------------------------------------------------------ small helpers
function friendly(hass, id) {
  const s = hass.states[id];
  return (s && s.attributes.friendly_name) || id;
}
/** State as Home Assistant shows it (translated, with unit); raw state + unit outside HA. */
function formatState(hass, s) {
  try { if (hass.formatEntityState) return hass.formatEntityState(s); } catch (e) { /* raw below */ }
  const u = s.attributes.unit_of_measurement;
  return s.state + (u ? ' ' + u : '');
}
function deviceClass(hass, id) {
  const s = hass.states[id];
  return s ? s.attributes.device_class : undefined;
}
function num(s) {
  if (!s) return null;
  const v = parseFloat(s.state);
  return Number.isFinite(v) ? v : null;
}
function polyArea(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
/** 0 = open … 1 = closed, from a cover state; null when unknown. */
export function coverClosed(s) {
  if (!s || s.state === 'unavailable' || s.state === 'unknown') return null;
  const pos = s.attributes.current_position;
  if (typeof pos === 'number') return 1 - pos / 100;
  if (s.state === 'closed') return 1;
  if (s.state === 'open' || s.state === 'opening' || s.state === 'closing') return 0;
  return null;
}

if (!customElements.get('floorplan-3d-card')) {
  customElements.define('floorplan-3d-card', Floorplan3DCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'floorplan-3d-card',
    name: 'Floorplan 3D Card',
    description: 'Your home in 3D from a few lines of YAML: rooms, live lights, shutters and temperatures.',
    preview: false,
    documentationURL: 'https://github.com/xT4nk/HA-floorplan-3D-card',
  });
  console.info(`%c FLOORPLAN-3D-CARD %c ${VERSION} `, 'background:#ffb35c;color:#2a1606;font-weight:700', 'background:#222;color:#fff');
}
