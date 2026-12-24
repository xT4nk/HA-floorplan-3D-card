// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* Floorplan 3D Card — device tiles and popups: lights, covers (0.4.0), climate, switches (0.4.1),
 * media players (0.4.2), vacuums (0.4.3).
 *
 * A mixin, so any card can have them: `class MyCard extends DeviceTiles(HTMLElement)`. The host gives
 * `this._hass`, a shadow root with an element `#fpPop` for the popups, and calls `_dtHass()` from its
 * `set hass` (see floorplan-3d-card.js). Everything is in English; states come from Home Assistant
 * (`hass.formatEntityState`, translated) and the card's own words from getText(key) (override it to
 * translate them).
 *
 * Optimistic state: many devices (cloud shutters, IR climate) report back late, so a tap applies a patch
 * on top of the real state right away; the patch goes when the real state catches up, or after a timeout.
 */

export const DEVICE_TEXT = {
  // null = the state as Home Assistant shows it (translated); override with your own words
  light_on: null, light_off: null, cover_open: null, cover_closed: null, cover_opening: null, cover_closing: null,
  light_on_pct: '{state} · {pct}%',
  cover_open_pct: '{state} · {pct}%',
  open: 'Open', close: 'Close',
  more_info: 'Settings', close_popup: 'Close', toggle: 'Turn on or off',
  unavailable: 'Unavailable', battery_low: 'Battery low', battery_low_pct: 'Battery low ({pct}%)', problem: 'Problem',
  // climate: hvac_<mode> = the mode's name (null = Home Assistant's)
  hvac_off: null, hvac_auto: null, hvac_cool: null, hvac_heat: null, hvac_heat_cool: null, hvac_dry: null, hvac_fan_only: null,
  target_tile: 'target:', target: 'TARGET', target_temp: 'Target temperature', now_temp: 'now {t}°',
  fan: 'Fan', swing: 'Swing', filter: 'Filter', tilt: 'Tilt', heat_to: 'Heat to', cool_to: 'Cool to',
  // light popup
  brightness: 'Brightness', color_temp: 'Colour temperature', color: 'Colour', effects: 'Effects', effect_none: 'No effect',
  // switch
  switch_on: null, switch_off: null, tap_to_turn_off: 'Tap to turn off', tap_to_turn_on: 'Tap to turn on',
  // media players: media_<state> = the state's name (null = Home Assistant's)
  media_on: null, media_off: null, media_idle: null, media_playing: null, media_paused: null, media_standby: null,
  media_buffering: null, media_unavailable: null,
  tab_remote: 'Remote', tab_media: 'Media', muted: 'Muted',
  play_pause: 'Play or pause', previous: 'Previous', next: 'Next', stop: 'Stop',
  mute: 'Mute', volume: 'Volume', volume_up: 'Volume up', volume_down: 'Volume down',
  // vacuums: vacuum_<state> = the state's name (null = Home Assistant's)
  vacuum_docked: null, vacuum_cleaning: null, vacuum_returning: null, vacuum_paused: null, vacuum_idle: null,
  vacuum_error: null, vacuum_unavailable: null,
  vacuum_battery: '{state} · {pct}%', start: 'Start', pause: 'Pause', return_home: 'Base', locate: 'Locate',
  suction: 'Suction',
  // overview (0.5.0)
  power: 'Power', power_na: 'n/a', meter_offline: 'meter offline', partial: 'partial', other_power: 'Rest',
  peak: 'peak', average: 'average', threshold: 'limit {v} kW', breakdown: 'Breakdown', fail_safe: 'Auto fail-safe',
  last_hour: 'last hour', last_12h: 'last 12 hours', last_24h: 'last 24 hours', loading_history: 'loading history…',
  shopping: 'Shopping list', nothing_to_buy: 'nothing to buy', add_item: 'Add an item…', empty_list: 'the list is empty',
};

export const DEVICE_CSS = `
  [hidden]{display:none !important}
  .ct{background:linear-gradient(155deg,rgba(255,255,255,.085),rgba(255,255,255,.03));
    border:1px solid var(--fp-line);border-radius:16px;padding:12px 13px;position:relative;
    overflow:hidden;cursor:pointer;backdrop-filter:blur(10px)}
  .ct::before{content:'';position:absolute;top:0;left:0;right:45%;height:46%;
    background:linear-gradient(180deg,rgba(255,255,255,.08),transparent);pointer-events:none}
  .ct .ctr{display:flex;align-items:center;gap:11px;position:relative}
  .ct .cic{width:40px;height:40px;border-radius:50%;flex:none;display:flex;align-items:center;
    justify-content:center;background:rgba(255,255,255,.07);transition:.2s;cursor:pointer}
  .ct .cic:hover{background:rgba(255,255,255,.13)}
  .ct .cic:active{transform:scale(.92)}
  .ct .cic ha-icon{--mdc-icon-size:21px;color:var(--fp-dim)}
  .ct.on .cic{background:radial-gradient(circle at 36% 30%,rgba(255,205,145,.5),rgba(255,179,92,.2));
    box-shadow:0 0 14px rgba(255,179,92,.35)}
  .ct.on .cic ha-icon{color:var(--fp-accent)}
  .ct .cmeta{min-width:0;flex:1}
  .ct .cnm{font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ct .cstt{font-size:11.5px;color:var(--fp-dim);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ct.on .cstt{color:var(--fp-accent)}
  .ct .cbar{height:28px;border-radius:10px;background:rgba(255,255,255,.08);margin-top:11px;
    position:relative;overflow:hidden;touch-action:pan-y;cursor:ew-resize}
  .ct .cbar i{position:absolute;inset:0;width:0;background:linear-gradient(90deg,rgba(255,205,145,.6),rgba(255,179,92,.36))}
  .ct .cbar span{position:absolute;right:10px;top:50%;transform:translateY(-50%);font-size:11px;color:#fff;font-weight:700}
  .ct .cb{display:flex;gap:6px;margin-top:11px}
  .ct .cb button{flex:1;height:32px;border:1px solid rgba(255,255,255,.1);border-radius:9px;
    background:rgba(255,255,255,.06);color:var(--fp-txt);font-size:13px;font-weight:600;cursor:pointer;
    display:flex;align-items:center;justify-content:center}
  .ct .cb button:hover{background:rgba(255,255,255,.12)}
  .ct .cb button ha-icon{--mdc-icon-size:19px}
  .cpop{position:absolute;inset:0;z-index:20;display:none;align-items:center;justify-content:center;
    padding:20px;background:rgba(6,9,13,.55);backdrop-filter:blur(3px)}
  .cpop.show{display:flex}
  .cpc{width:330px;max-width:100%;max-height:100%;overflow-y:auto;scrollbar-width:none;
    border-radius:26px;border:1px solid rgba(255,255,255,.2);
    background:linear-gradient(170deg,rgba(34,40,49,.94),rgba(20,25,32,.96));
    backdrop-filter:blur(30px) saturate(150%);box-shadow:0 36px 80px rgba(0,0,0,.55);
    position:relative;animation:cpop-in .26s cubic-bezier(.22,.9,.32,1)}
  .cpc::-webkit-scrollbar{display:none}
  @keyframes cpop-in{from{opacity:0;transform:translateY(16px) scale(.98)}to{opacity:1;transform:none}}
  .cph{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 6px}
  .cph .cn{font-size:17px;font-weight:650;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .cph .ca{display:flex;gap:8px}
  .cph .ca button{width:33px;height:33px;border-radius:50%;background:rgba(255,255,255,.07);
    border:1px solid rgba(255,255,255,.08);color:var(--fp-dim);cursor:pointer;
    display:flex;align-items:center;justify-content:center}
  .cph .ca button:hover{color:var(--fp-txt)}
  .cph .ca button.act{color:var(--fp-accent);background:rgba(255,179,92,.18);border-color:rgba(255,179,92,.3)}
  .cph .ca button ha-icon{--mdc-icon-size:17px}
  .lctl{min-height:256px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;width:100%}
  .cvs.kelv{background:linear-gradient(0deg,#ff9d3c,#fff1dd 50%,#bcd8ff)}
  .lc-color{display:flex;flex-direction:column;align-items:center;gap:16px}
  .cpb{padding:14px 18px 22px;display:flex;flex-direction:column;align-items:center;gap:16px}
  .cbig{font-size:40px;font-weight:710;letter-spacing:-.02em;text-align:center;line-height:1}
  .cbig small{display:block;font-size:11px;color:var(--fp-dim);font-weight:500;letter-spacing:.06em;margin-top:6px}
  .cvs{width:96px;height:250px;border-radius:26px;position:relative;overflow:hidden;cursor:ns-resize;
    background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);touch-action:none}
  .cvs .fill{position:absolute;left:0;right:0;bottom:0;height:0;background:linear-gradient(180deg,#ffdcab,#ffb35c)}
  .cvs .hd{position:absolute;left:50%;transform:translate(-50%,50%);width:36px;height:4px;border-radius:9px;
    background:rgba(255,255,255,.9);bottom:0}
  .ckel{width:100%;height:26px;border-radius:13px;position:relative;cursor:ew-resize;touch-action:pan-y;
    background:linear-gradient(90deg,#ffb15a,#fff1dd,#cfe3ff)}
  .ckel i{position:absolute;inset:0;width:0}
  .ckel .hd{position:absolute;top:50%;left:0;transform:translate(-50%,-50%);width:6px;height:30px;
    border-radius:6px;background:#fff;box-shadow:0 0 6px rgba(0,0,0,.4)}
  .cseg{display:flex;gap:6px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);
    border-radius:14px;padding:5px;width:100%}
  .cseg button{flex:1;height:40px;border:none;border-radius:10px;background:transparent;color:var(--fp-dim);
    font-size:14px;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center}
  .cseg button ha-icon{--mdc-icon-size:20px}
  .cseg button.act{background:rgba(255,255,255,.12);color:#fff}
  .cseg button:disabled{opacity:.4;cursor:default}
  .cseg.amber button.act{background:linear-gradient(180deg,rgba(255,205,145,.36),rgba(255,179,92,.24))}
  .lc-fx{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;align-content:center;width:100%;max-height:256px;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y}
  .lc-fx.many{align-content:flex-start}
  .lc-fx button{height:38px;max-width:100%;padding:0 15px;border-radius:999px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.06);
    color:var(--fp-txt);font:inherit;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .lc-fx button.act{background:linear-gradient(180deg,rgba(255,205,145,.36),rgba(255,179,92,.24));color:#fff}
  .cdots{display:flex;gap:11px;justify-content:center;flex-wrap:wrap;width:100%}
  .cdot{width:34px;height:34px;border-radius:50%;border:2px solid rgba(255,255,255,.16);cursor:pointer}
  .cwheel{width:190px;height:190px;border-radius:50%;position:relative;cursor:pointer;touch-action:none;
    background:conic-gradient(from 90deg,red,#ff0,#0f0,#0ff,#00f,#f0f,red)}
  .cwheel::before{content:'';position:absolute;inset:32%;border-radius:50%;background:rgba(20,25,32,.92)}
  .cwheel .kn{position:absolute;width:18px;height:18px;border-radius:50%;border:3px solid #fff;
    box-shadow:0 0 6px rgba(0,0,0,.5);transform:translate(-50%,-50%);left:87%;top:50%}
  .cshut{width:118px;height:250px;border-radius:18px;position:relative;overflow:hidden;cursor:ns-resize;
    background:#0c1014;border:1px solid rgba(255,255,255,.12);touch-action:none}
  .cshut .slats{position:absolute;left:0;right:0;top:0;height:0;
    background:repeating-linear-gradient(180deg,#94815f 0 7px,#806f54 7px 9px);box-shadow:0 5px 12px rgba(0,0,0,.45)}
  .cshut .cass{position:absolute;left:0;right:0;top:0;height:10px;background:#4a4136;z-index:1}
  .cshut .sky{position:absolute;inset:0;background:linear-gradient(180deg,#1d2c3d,#2e4a62)}
  .cbtns{display:flex;gap:8px;width:100%}
  .cbtns button{flex:1;min-height:46px;padding:8px 6px;border:1px solid rgba(255,255,255,.1);border-radius:12px;
    background:rgba(255,255,255,.06);color:var(--fp-txt);cursor:pointer;display:flex;flex-direction:column;
    align-items:center;justify-content:center;gap:3px}
  .cbtns button:hover{background:rgba(255,255,255,.12)}
  .cbtns button ha-icon{--mdc-icon-size:24px}
  .cbtns button b{font-size:11.5px;font-weight:600;letter-spacing:.01em}
  @keyframes btnSent{0%{box-shadow:0 0 0 0 rgba(255,179,92,.55)}70%{box-shadow:0 0 0 9px rgba(255,179,92,0)}
    100%{box-shadow:0 0 0 9px rgba(255,179,92,0)}}
  button.sent{animation:btnSent .55s ease-out}
  .cbtns button:active,.cseg.amber button:active{transform:scale(.96)}
  .ct .cb button:active{transform:scale(.94);background:rgba(255,255,255,.16)}
  .ct .alert{--mdc-icon-size:20px;color:#ff6b6b;flex:none}
  .vwarn{width:100%;display:flex;flex-direction:column;gap:6px}
  .vwarn div{background:rgba(255,107,107,.14);border:1px solid rgba(255,107,107,.3);color:#ffb4b4;
    border-radius:10px;padding:8px 12px;font-size:12.5px}
  @media (max-width:640px){ .cpc{width:330px} .cvs,.cshut{height:220px} }
  .ctilt b{color:var(--fp-txt);font-weight:650}
  .ctiltb{width:100%}
  .cpwarn{margin:10px 18px 0;width:auto}
  .cbig small{text-transform:uppercase}

  .ct.cool.on .cic{background:radial-gradient(circle at 36% 30%,rgba(170,215,255,.5),rgba(127,184,232,.2));
    box-shadow:0 0 14px rgba(127,184,232,.35)}
  .ct.cool.on .cic ha-icon{color:#8cc4f0}
  .ct.heat.on .cic{background:radial-gradient(circle at 36% 30%,rgba(255,170,140,.5),rgba(255,120,90,.2));
    box-shadow:0 0 14px rgba(255,130,100,.4)}
  .ct.heat.on .cic ha-icon{color:#ff9374}
  .ct.cool.on .cstt{color:#8cc4f0}
  .ct.heat.on .cstt{color:#ff9374}
  .ct .cb3{flex:none}
  .ct .cb3 button{flex:none;width:46px}
  .ct .pill{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--fp-txt);
    background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.08);border-radius:999px;padding:3px 9px;flex:none}
  .ct .pill ha-icon{--mdc-icon-size:13px;color:var(--fp-dim)}
  .ct .cclim{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px}
  .ct .ctgt{font-size:12px;color:var(--fp-dim);display:flex;align-items:baseline;gap:5px}
  .ct .ctgt b{font-size:22px;font-weight:680;color:var(--fp-txt);letter-spacing:-.01em}
  .ct .ctog{position:relative;width:40px;height:22px;flex:none;cursor:pointer}
  .ct .ctog .kn{position:absolute;inset:0;background:#3a4350;border-radius:999px;transition:background .2s}
  .ct .ctog .kn::after{content:'';position:absolute;top:3px;left:3px;width:16px;height:16px;
    border-radius:50%;background:#cfd6de;transition:transform .2s}
  .ct.on .ctog .kn{background:var(--fp-accent)}
  .ct.on .ctog .kn::after{transform:translateX(18px)}
  .cseg.azure button.act{background:linear-gradient(180deg,rgba(170,215,255,.36),rgba(127,184,232,.24));color:#eaf6ff}
  .cdial{width:222px;height:222px;border-radius:50%;position:relative;display:flex;align-items:center;
    justify-content:center}
  .cdial::before{content:'';position:absolute;inset:14px;border-radius:50%;
    background:linear-gradient(165deg,rgba(34,44,56,.95),rgba(16,22,30,.97))}
  .cdial .kw{position:absolute;inset:0}
  .cdial .kw .kn{position:absolute;top:6px;left:50%;transform:translateX(-50%);width:12px;height:12px;
    border-radius:50%;background:#fff;box-shadow:0 0 8px rgba(255,255,255,.6)}
  .cdial .c{position:relative;text-align:center}
  .cdial .c b{font-size:44px;font-weight:710;letter-spacing:-.02em}
  .cdial .c .lab{font-size:12px;letter-spacing:.08em;text-transform:uppercase;margin-top:2px}
  .cdial .c .now{font-size:11.5px;color:var(--fp-dim);margin-top:8px}
  .cstep{display:flex;align-items:center;gap:14px}
  .cstep button{width:48px;height:48px;border-radius:50%;border:1px solid rgba(255,255,255,.1);
    background:rgba(255,255,255,.08);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center}
  .cstep button ha-icon{--mdc-icon-size:22px}
  .cstep span{color:var(--fp-dim);font-size:12px;letter-spacing:.06em}
  .crange{display:flex;flex-direction:column;gap:10px;width:100%}
  .rgrow{display:flex;align-items:center;gap:14px;justify-content:space-between}
  .rgrow button{width:48px;height:48px;border-radius:50%;border:1px solid rgba(255,255,255,.1);
    background:rgba(255,255,255,.06);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;flex:none}
  .rgrow button ha-icon{--mdc-icon-size:22px}
  .rgrow .rgv{flex:1;text-align:center}
  .rgrow .rgv .rl{display:block;font-size:11px;color:var(--fp-dim);letter-spacing:.06em;text-transform:uppercase}
  .rgrow .rgv b{font-size:30px;font-weight:700;letter-spacing:-.02em}
  .cnow2,.cro .now{font-size:11.5px;color:var(--fp-dim);text-align:center;margin-top:4px}
  .cro{text-align:center;padding:16px 0}
  .cro b{font-size:22px;font-weight:650;display:block}
  .cdial.tk{background:none}
  .cdial.tk::before{inset:26px}
  .cdial.tk{touch-action:none;cursor:grab}
  .cdial.tk:active{cursor:grabbing}
  .cdial.tk:focus-visible{outline:2px solid var(--fp-accent);outline-offset:4px}
  .cdial .tks{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .cdial.tk .kw{transition:transform .12s ease-out}
  .cdial.tk .kw .kn{width:14px;height:14px}
  .crow{display:flex;gap:10px;width:100%}
  .fanctl{flex:1;display:flex;align-items:center;gap:4px;background:rgba(255,255,255,.06);
    border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:5px}
  .fanctl button{width:38px;height:38px;border:none;border-radius:10px;background:transparent;
    color:var(--fp-txt);cursor:pointer;display:flex;align-items:center;justify-content:center}
  .fanctl button ha-icon{--mdc-icon-size:18px}
  .fanctl button:disabled{color:#5a6470;cursor:default}
  .fanctl .fv{flex:1;text-align:center}
  .fanctl .fv b{font-size:15px;font-weight:650;display:block;line-height:1.1;text-transform:capitalize}
  .fanctl .fv span{font-size:9.5px;color:var(--fp-dim);letter-spacing:.05em;text-transform:uppercase;display:block;margin-top:2px}
  .swingb{flex:0 0 96px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);
    border-radius:14px;color:var(--fp-txt);font-size:14px;font-weight:650;cursor:pointer}
  .swingb.act{background:rgba(127,184,232,.18);border-color:rgba(127,184,232,.3)}
  .cfil{width:100%;display:flex;flex-direction:column;gap:7px;padding-top:2px}
  .cfil .r{display:flex;align-items:center;gap:9px}
  .cfil .r ha-icon{--mdc-icon-size:18px;flex:none}
  .cfil .r span{font-size:13px;color:var(--fp-dim);flex:1;text-align:left}
  .cfil .r b{font-size:14px;font-weight:650}
  .cfil .ln{height:4px;border-radius:3px;background:rgba(255,255,255,.09);overflow:hidden}
  .cfil .ln i{display:block;height:100%;border-radius:3px;transition:width .2s,background .2s}
  .bigtog{width:84px;height:84px;border-radius:50%;border:1px solid rgba(255,255,255,.12);
    background:rgba(255,255,255,.06);color:var(--fp-dim);cursor:pointer;display:flex;align-items:center;justify-content:center}
  .bigtog ha-icon{--mdc-icon-size:38px}
  .ct.media .cb button.act{color:var(--fp-accent);background:rgba(255,179,92,.16);border-color:rgba(255,179,92,.3)}
  .mtabs{margin-bottom:2px}
  .mview{width:100%;display:flex;flex-direction:column;align-items:center;gap:16px}
  .mart{width:176px;height:176px;border-radius:22px;overflow:hidden;flex:none;display:flex;align-items:center;
    justify-content:center;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);
    box-shadow:0 14px 34px rgba(0,0,0,.4)}
  .mart img{width:100%;height:100%;object-fit:cover;display:block}
  .mart ha-icon{--mdc-icon-size:70px;color:var(--fp-dim)}
  .mart.on ha-icon{color:var(--fp-accent)}
  .mnow{width:100%;min-width:0;text-align:center}
  .mnow .mt{font-size:18px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mnow .ms{font-size:12.5px;color:var(--fp-dim);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .mnow .ms:empty{display:none}
  .mvol{display:flex;align-items:center;gap:8px;width:100%}
  .mvol button{width:40px;height:40px;flex:none;border-radius:12px;border:1px solid rgba(255,255,255,.1);
    background:rgba(255,255,255,.06);color:var(--fp-txt);cursor:pointer;display:flex;align-items:center;justify-content:center}
  .mvol button ha-icon{--mdc-icon-size:20px}
  .mvol button.act{color:var(--fp-accent);background:rgba(255,179,92,.16);border-color:rgba(255,179,92,.3)}
  .vbar{flex:1;height:34px;border-radius:11px;background:rgba(255,255,255,.08);position:relative;overflow:hidden;
    touch-action:none;cursor:ew-resize}
  .vbar i{position:absolute;inset:0;width:0;background:linear-gradient(90deg,rgba(255,205,145,.6),rgba(255,179,92,.36))}
  .vbar span{position:absolute;right:10px;top:50%;transform:translateY(-50%);font-size:11px;color:#fff;font-weight:700}
  .vbar.muted i{opacity:.35}
  .msrc{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;width:100%}
  .msrc button{height:32px;max-width:100%;padding:0 12px;border-radius:999px;border:1px solid rgba(255,255,255,.1);
    background:rgba(255,255,255,.06);color:var(--fp-dim);font-size:12.5px;font-weight:600;cursor:pointer;
    white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .msrc button.act{background:linear-gradient(180deg,rgba(255,205,145,.36),rgba(255,179,92,.24));color:#fff;
    border-color:rgba(255,179,92,.3)}
  /* TV Remote Card inside the popup: no full-screen height (its min-height is 100vh - --header-height) */
  /* TV Remote Card inside the popup: embedded mode makes it flat and full width */
  .mremote glass-tv-remote-card{display:block;width:100%}
  .cpc.wide{width:400px}
  .vcard{width:100%}
  .vcard x20-vacuum-card{display:block;width:100%}
  .vbat{display:flex;align-items:center;gap:6px;color:var(--fp-dim);font-size:13px}
  .vbat ha-icon{--mdc-icon-size:18px}
  .bigtog.act{background:linear-gradient(180deg,rgba(255,205,145,.4),rgba(255,179,92,.26));color:#fff;
    box-shadow:0 0 22px rgba(255,179,92,.4)}
`;

const COLOR_MODES = ['hs', 'rgb', 'rgbw', 'rgbww', 'xy'];
const LIGHT_EFFECT = 4;                      // LightEntityFeature.EFFECT
// climate: colours and icons of the modes, and their order in the popup
const HVAC = {
  cool: { col: ['#7fb8e8', '#aed6f5'], icon: 'mdi:snowflake' }, heat: { col: ['#ff8a6b', '#ffb59d'], icon: 'mdi:fire' },
  heat_cool: { col: ['#ff8a6b', '#ffb59d'], icon: 'mdi:sun-snowflake' }, auto: { col: ['#7fb8e8', '#aed6f5'], icon: 'mdi:thermostat-auto' },
  dry: { col: ['#7fd29a', '#aee7c2'], icon: 'mdi:water-percent' }, fan_only: { col: ['#7fd29a', '#aee7c2'], icon: 'mdi:fan' },
  off: { col: ['#5a6470', '#79828d'], icon: 'mdi:power' },
};
const HVAC_ORDER = ['off', 'auto', 'cool', 'dry', 'fan_only', 'heat_cool', 'heat'];
const LAST_MODE = 'floorplan-3d-card:climate:';   // localStorage: the mode to turn a climate back on in
// filter hours (a sensor of the same device with "filter" in its id and unit h): bar scale and thresholds
const FILTER = { max: 500, warn: 150, crit: 50 };
const DIAL_MS = 600;   // climate dial: at most one set_temperature this often while dragging
// media players: the bits of supported_features the card uses (MediaPlayerEntityFeature)
const MP = { PAUSE: 1, VOLUME_SET: 4, VOLUME_MUTE: 8, PREVIOUS: 16, NEXT: 32, TURN_ON: 128, TURN_OFF: 256,
  VOLUME_STEP: 1024, SELECT_SOURCE: 2048, STOP: 4096, PLAY: 16384 };
const MEDIA_OFF = new Set(['off', 'standby', 'unavailable', 'unknown']);
const MEDIA_ICON = { tv: 'mdi:television', speaker: 'mdi:speaker', receiver: 'mdi:audio-video' };
const WAKE_MS = 12000;                        // a TV woken with its remote takes a while: a second tap meanwhile would switch it off again
const REMOTE_CARD = 'glass-tv-remote-card';   // TV Remote Card (xT4nk/HA-TV-Remote-Card), when installed
// vacuums: the bits of supported_features the card uses (VacuumEntityFeature)
const VF = { PAUSE: 4, STOP: 8, RETURN_HOME: 16, FAN_SPEED: 32, LOCATE: 512, START: 8192 };
const VACUUM_CARD = 'x20-vacuum-card';        // X20+ Vacuum Card, when installed
// covers: the bits of supported_features the card uses (CoverEntityFeature)
const CF = { OPEN: 1, CLOSE: 2, SET_POSITION: 4, STOP: 8, OPEN_TILT: 16, CLOSE_TILT: 32, STOP_TILT: 64, SET_TILT: 128 };
// cover icons by device_class: [closed, open]
const COVER_ICON = { garage: ['mdi:garage', 'mdi:garage-open'], gate: ['mdi:gate', 'mdi:gate-open'],
  door: ['mdi:door-closed', 'mdi:door-open'], window: ['mdi:window-closed-variant', 'mdi:window-open-variant'],
  blind: ['mdi:blinds-horizontal-closed', 'mdi:blinds-horizontal'], shade: ['mdi:roller-shade-closed', 'mdi:roller-shade'],
  curtain: ['mdi:curtains-closed', 'mdi:curtains'], shutter: ['mdi:window-shutter', 'mdi:window-shutter-open'],
  awning: ['mdi:awning-outline', 'mdi:awning-outline'], damper: ['mdi:valve-closed', 'mdi:valve-open'] };
// climate: the bits of supported_features the card uses (ClimateEntityFeature)
const CLF = { TARGET_TEMP: 1, TARGET_RANGE: 2, TARGET_HUM: 4, FAN: 8, PRESET: 16, SWING: 32, AUX: 64, TURN_OFF: 128, TURN_ON: 256 };

export const DeviceTiles = Base => class extends Base {
  // ------------------------------------------------------------ HOOKS
  /** HOOK: card words by key (DEVICE_TEXT); null = the state as Home Assistant shows it. */
  getText(key) {
    if (key in DEVICE_TEXT) return DEVICE_TEXT[key];
    return super.getText ? super.getText(key) : key;
  }

  /** HOOK: lights shown and driven as one: { name, icon, entities: [...] } or null. */
  deviceGroup(id) { return null; }   // eslint-disable-line no-unused-vars

  /** HOOK: the TV Remote Card config for a media player ({ remote, …its options }) or null. With a config and
   *  the card installed, the media popup gets a Remote tab with that card in it. */
  mediaRemote(id) { return null; }   // eslint-disable-line no-unused-vars

  /** HOOK: the X20+ Vacuum Card config for a vacuum ({ …its options }) or null. With a config and the card
   *  installed, the vacuum's popup shows that card instead of the generic controls. */
  vacuumCard(id) { return null; }   // eslint-disable-line no-unused-vars

  // ------------------------------------------------------------ public
  /** A tile for an entity (light, cover, climate, switch, media player, vacuum), or null when the domain has none. Returns an element with
   *  a `hass` setter; the host pushes every hass update to it. */
  createDeviceTile(id) {
    const dom = id.split('.')[0];
    let t = null;
    if (dom === 'light') {
      const g = this.deviceGroup(id);
      const ids = g ? g.entities.filter(e => this._hass && this._hass.states[e]) : [id];
      if (!ids.length) return null;
      t = this._dtLightTile({ ids, rep: ids[0], name: g && g.name, icon: g && g.icon });
    } else if (dom === 'cover') t = this._dtCoverTile(id);
    else if (dom === 'climate') t = this._dtClimateTile(id);
    else if (dom === 'switch') t = this._dtSwitchTile(id);
    else if (dom === 'media_player') t = this._dtMediaTile(id);
    else if (dom === 'vacuum') t = this._dtVacuumTile(id);
    if (!t) return null;
    Object.defineProperty(t.cell, 'hass', { configurable: true, set: () => t.update() });
    return t.cell;
  }

  /** Opens the popup of an entity (light, cover, climate, switch, media player, vacuum); other domains, and plain on/off lights, get more-info. */
  openDevicePopup(id) {
    const h = this._hass, dom = id.split('.')[0];
    if (!h || !h.states[id]) { this._dtMoreInfo(id); return; }
    if (dom === 'light') {
      const g = this.deviceGroup(id);
      const ids = g ? g.entities.filter(e => h.states[e]) : [id];
      const target = { ids, rep: ids[0] || id, name: g && g.name, icon: g && g.icon };
      const a = h.states[target.rep].attributes, modes = a.supported_color_modes || [];
      if (!this._dtDimmable(h.states[target.rep]) && !modes.includes('color_temp') && !modes.some(m => COLOR_MODES.includes(m)) && !this._dtEffects(target.ids).length) {
        this._dtMoreInfo(target.rep);             // on/off only: the native dialog has the toggle
        return;
      }
      this._dtShowPopup(target.rep, card => this._dtLightPopup(target, card), () => this._dtWarnFor(target.ids));
    } else if (['cover', 'climate', 'switch', 'media_player', 'vacuum'].includes(dom)) {
      const build = { cover: this._dtCoverPopup, climate: this._dtClimatePopup, switch: this._dtSwitchPopup,
        media_player: this._dtMediaPopup, vacuum: this._dtVacuumPopup }[dom];
      this._dtShowPopup(id, card => build.call(this, id, card), () => this._dtWarnFor([id]));
    } else this._dtMoreInfo(id);
  }

  closeDevicePopup() {
    const pop = this._dtPopEl();
    if (pop) { pop.classList.remove('show'); pop.innerHTML = ''; pop.onclick = null; }
    this._dtPopup = null;
  }

  /** Redraws the tiles and the open popup from the current (real + optimistic) state. */
  refreshDevices() {
    if (this.refreshPanel) this.refreshPanel();
    this._dtUpdatePopup();
  }

  // ------------------------------------------------------------ host glue
  /** Call from `set hass`, before pushing hass to the tiles: drops optimistic patches the real state reached. */
  _dtHass() { this._dtPrune(); }
  _dtUpdatePopup() {
    const p = this._dtPopup;
    if (!p) return;
    try { p.update(); this._dtRenderWarn(); } catch (e) { console.error('floorplan-3d-card: popup update', e); }
  }
  _dtPopEl() { return this.shadowRoot && this.shadowRoot.getElementById('fpPop'); }
  _dtMoreInfo(id) {
    if (this.openMoreInfo) this.openMoreInfo(id);
    else this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: id }, bubbles: true, composed: true }));
  }
  _dtT(key, vars) {
    let t = this.getText(key);
    if (t == null) return null;
    for (const k in vars || {}) t = t.split('{' + k + '}').join(vars[k]);
    return t;
  }
  /** For an unavailable/unknown entity, Home Assistant's own word (so a tile never reads "Off" or
   *  "hvac_unavailable" for an offline device); null for any real state, so the caller keeps its label. */
  _dtOffline(st) {
    if (!st || (st.state !== 'unavailable' && st.state !== 'unknown')) return null;
    try { return this._hass.formatEntityState(st); } catch (e) { return this._dtT('unavailable'); }
  }
  /** Label of a state: the card's own word when set (getText), else Home Assistant's. */
  _dtLabel(key, st) {
    const own = this._dtT(key);
    if (own != null) return own;
    try { if (this._hass.formatEntityState) return this._hass.formatEntityState(st); } catch (e) { /* raw below */ }
    return st.state;
  }

  // ------------------------------------------------------------ services and optimistic state
  _dtSvc(domain, service, data, id = data && data.entity_id) {     // id: the entity on screen, when the command goes to another one
    if (!this._hass) return;
    // On a rejected call (entity offline, service refused) drop the optimistic patch, so the tile
    // does not stay stuck for the whole TTL on a state the command never reached.
    Promise.resolve(this._hass.callService(domain, service, data)).catch(() => {
      if (typeof id !== 'string') return;
      if (this._dtWoken) delete this._dtWoken[id];
      this._dtOptClear(id);
    });
  }
  _dtSt(id) {
    const real = this._hass && this._hass.states[id];
    const o = real && this._dtOpt && this._dtOpt[id];
    if (!o) return real;
    return { ...real, state: o.state != null ? o.state : real.state, attributes: { ...real.attributes, ...o.attributes } };
  }
  _dtOptSet(id, patch, ttl) {
    if (!this._hass || !this._hass.states[id]) return;
    if (this._hass.states[id].state === 'unavailable') return;   // a command cannot land on an offline entity
    this._dtOpt = this._dtOpt || {};
    const cur = this._dtOpt[id];
    this._dtOpt[id] = { state: patch.state !== undefined ? patch.state : (cur ? cur.state : undefined),
      attributes: Object.assign({}, cur && cur.attributes, patch.attributes), t: Date.now(), ttl: ttl || 15000 };
    this.refreshDevices();
  }
  _dtOptClear(id) {
    if (this._dtOpt) delete this._dtOpt[id];
    this.refreshDevices();
  }
  _dtPrune() {
    const o = this._dtOpt;
    if (!o) return;
    const now = Date.now(), h = this._hass;
    for (const id in o) {
      const e = o[id], real = h && h.states[id];
      let done = !real;
      if (real) {
        const ak = Object.keys(e.attributes);
        if (ak.length) done = ak.every(k => real.attributes[k] === e.attributes[k]);
        else done = e.state === undefined || real.state === e.state;
      }
      if (done || now - e.t > e.ttl) delete o[id];
    }
  }
  /** Calls the service and applies the optimistic patch right away. */
  _dtCmd(domain, service, data, opt, ttl) {
    this._dtSvc(domain, service, data);
    if (opt && data && typeof data.entity_id === 'string') this._dtOptSet(data.entity_id, opt, ttl);
  }

  // ------------------------------------------------------------ small helpers
  /** The first light of a group that is on (null: all off). */
  _dtLit(ids) {
    for (const i of ids) { const s = this._hass.states[i]; if (s && s.state === 'on') return s; }
    return null;
  }
  _dtDimmable(st) {
    const m = (st && st.attributes.supported_color_modes) || [];
    return m.some(x => x !== 'onoff');
  }
  /** Icon and halo in the light's real colour; rgb null = back to the CSS accent. */
  _dtTint(cic, ic, rgb) {
    if (Array.isArray(rgb) && rgb.length === 3) {
      const c = rgb.join(',');
      if (ic) ic.style.color = `rgb(${c})`;
      if (cic) { cic.style.background = `radial-gradient(circle at 36% 30%,rgba(${c},.5),rgba(${c},.2))`; cic.style.boxShadow = `0 0 14px rgba(${c},.4)`; }
    } else {
      if (ic) ic.style.color = '';
      if (cic) { cic.style.background = ''; cic.style.boxShadow = ''; }
    }
  }
  /** The brightness bar in the light's real colour (popup: the tall one); rgb null = back to the CSS accent. */
  _dtFill(el, rgb, popup) {
    if (!el) return;
    if (!Array.isArray(rgb) || rgb.length !== 3) { el.style.background = ''; return; }
    const c = rgb.join(','), hi = rgb.map(v => Math.round(v + (255 - v) * 0.45)).join(',');
    el.style.background = popup ? `linear-gradient(180deg,rgb(${hi}),rgb(${c}))` : `linear-gradient(90deg,rgba(${hi},.6),rgba(${c},.42))`;
  }
  /** The effects of one light. */
  _dtEffectsOf(id) {
    const a = ((this._hass.states[id] || {}).attributes) || {};
    return (a.supported_features || 0) & LIGHT_EFFECT && Array.isArray(a.effect_list) ? a.effect_list.filter(e => typeof e === 'string') : [];
  }
  /** The effects of a light or of a group, "off" (= none) first. */
  _dtEffects(ids) {
    const l = [...new Set(ids.flatMap(i => this._dtEffectsOf(i)))];
    return l.some(e => e !== 'off') ? [...l.filter(e => e === 'off'), ...l.filter(e => e !== 'off')] : [];
  }
  /** An effect as Home Assistant calls it (translated), else its own name made readable. */
  _dtEffectName(st, e) {
    if (e === 'off') return this._dtT('effect_none');
    try { const t = this._hass.formatEntityAttributeValue && this._hass.formatEntityAttributeValue(st, 'effect', e); if (t && t !== e) return t; } catch (x) { /* its own name */ }
    const s = e.replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1);
  }
  /** Linear drag: onMove(frac) redraws, onCommit(frac) calls the service (throttled, and on release;
   *  live = false: only on release). */
  _dtTrack(el, axis, onMove, onCommit, live = true) {
    const calc = e => {
      const r = el.getBoundingClientRect();
      const f = axis === 'y' ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
      return Math.max(0, Math.min(1, f));
    };
    let on = false, last = 0;
    const move = e => {
      if (!on) return;
      e.preventDefault();
      const f = calc(e);
      onMove(f);
      const n = Date.now();
      if (live && n - last > 150) { last = n; onCommit(f); }
    };
    const stop = () => {
      on = false; el._drag = false;
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    const up = e => { if (on) { stop(); onCommit(calc(e)); } };
    // taken away by the system (a scroll, a gesture): no command, back to the real state
    const cancel = () => { if (on) { stop(); this.refreshDevices(); } };
    el.addEventListener('pointerdown', e => {
      e.stopPropagation(); on = true; el._drag = true; onMove(calc(e));
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
    });
  }
  /** "Command sent": a short pulse on the button. */
  _dtPress(btn) {
    if (!btn) return;
    btn.classList.remove('sent'); void btn.offsetWidth; btn.classList.add('sent');
    setTimeout(() => btn.classList.remove('sent'), 600);
  }

  // ------------------------------------------------------------ warnings (the red triangle)
  /** device → entities that can raise a warning (battery, problem); rebuilt when the registry changes. */
  _dtWarnIndex() {
    const h = this._hass;
    // rebuilt when the registry changes, or when an entity that had no state yet gets one (the device class
    // is in the state): after a restart of Home Assistant the slow integrations come later
    if (this._dtWiRef === h.entities && this._dtWi && !this._dtWiWait.some(eid => h.states[eid])) return this._dtWi;
    const byDev = {}, wait = [];
    for (const eid in (h.entities || {})) {
      const e = h.entities[eid];
      if (!e.device_id || e.hidden || e.disabled_by) continue;
      const st = h.states[eid];
      if (!st) { wait.push(eid); continue; }
      const dc = st.attributes.device_class;
      if (dc === 'battery' || dc === 'problem') (byDev[e.device_id] = byDev[e.device_id] || []).push({ eid, dc });
    }
    this._dtWiRef = h.entities; this._dtWi = byDev; this._dtWiWait = wait;
    return byDev;
  }
  /** Warnings for a set of entities: unavailable, low battery, problem (from their devices). */
  _dtWarnFor(ids) {
    const h = this._hass;
    if (!h) return [];
    const w = [];
    for (const id of ids) { const st = h.states[id]; if (!st || st.state === 'unavailable') w.push(this._dtT('unavailable')); }
    const idx = this._dtWarnIndex(), devs = new Set();
    for (const id of ids) { const e = h.entities && h.entities[id]; if (e && e.device_id) devs.add(e.device_id); }
    for (const dev of devs) {
      for (const { eid, dc } of (idx[dev] || [])) {
        const s = h.states[eid];
        if (!s) continue;
        if (dc === 'battery') {
          if (eid.startsWith('binary_sensor.') && s.state === 'on') w.push(this._dtT('battery_low'));
          else if (eid.startsWith('sensor.') && !isNaN(+s.state) && +s.state <= 15) w.push(this._dtT('battery_low_pct', { pct: Math.round(+s.state) }));
        } else if (dc === 'problem' && s.state === 'on') w.push(s.attributes.friendly_name || this._dtT('problem'));
      }
    }
    return [...new Set(w)];
  }
  _dtRenderWarn() {
    const p = this._dtPopup;
    if (!p || !p.warnEl) return;
    const ws = p.warnFn();
    p.warnEl.hidden = !ws.length;
    p.warnEl.innerHTML = '';
    for (const x of ws) { const d = document.createElement('div'); d.textContent = '⚠️ ' + x; p.warnEl.appendChild(d); }
  }

  // ------------------------------------------------------------ tiles
  /** target: { ids: [...], rep, name?, icon? } — one light or a group driven as one. */
  _dtLightTile(target) {
    const ids = target.ids, rep = target.rep;
    const anyOn = () => ids.some(i => this._hass.states[i] && this._hass.states[i].state === 'on');
    const cell = document.createElement('div');
    const el = document.createElement('div');
    el.className = 'ct light';
    el.innerHTML = `<div class="ctr">
        <div class="cic" role="button" tabindex="0"><ha-icon icon="mdi:lightbulb"></ha-icon></div>
        <div class="cmeta"><div class="cnm"></div><div class="cstt"></div></div>
        <ha-icon class="alert" icon="mdi:alert" hidden></ha-icon>
      </div>
      <div class="cbar" hidden><i></i><span></span></div>`;
    cell.appendChild(el);
    const nm = el.querySelector('.cnm'), stt = el.querySelector('.cstt'), alert = el.querySelector('.alert'),
      cic = el.querySelector('.cic'), ic = el.querySelector('.cic ha-icon'),
      bar = el.querySelector('.cbar'), fill = bar.querySelector('i'), pct = bar.querySelector('span');
    cic.setAttribute('aria-label', this._dtT('toggle'));
    // body → popup; icon → on/off
    el.addEventListener('click', () => this.openDevicePopup(rep));
    cic.addEventListener('click', e => { e.stopPropagation(); this._dtSvc('light', anyOn() ? 'turn_off' : 'turn_on', { entity_id: ids }); });
    this._dtTrack(bar, 'x',
      f => { fill.style.width = (f * 100) + '%'; pct.textContent = Math.round(f * 100) + '%'; },
      f => {
        const p = Math.round(f * 100);
        if (p <= 0) this._dtSvc('light', 'turn_off', { entity_id: ids });
        else this._dtSvc('light', 'turn_on', { entity_id: ids, brightness_pct: p });
      });
    bar.addEventListener('click', e => e.stopPropagation());
    const update = () => {
      const st = this._hass && this._hass.states[rep];
      if (!st) return;
      const on = anyOn(), dim = this._dtDimmable(st), lit = this._dtLit(ids) || st;   // a group: its first light on
      el.classList.toggle('on', on);
      nm.textContent = target.name || st.attributes.friendly_name || rep;
      ic.setAttribute('icon', target.icon || st.attributes.icon || 'mdi:lightbulb');
      this._dtTint(cic, ic, on ? lit.attributes.rgb_color : null);
      this._dtFill(fill, on ? lit.attributes.rgb_color : null);
      const word = this._dtOffline(st) ?? this._dtLabel(on ? 'light_on' : 'light_off', { ...st, state: on ? 'on' : 'off' });
      bar.hidden = !dim;
      if (dim) {
        const b = on ? Math.round(((lit.attributes.brightness || 0) / 255) * 100) : 0;
        if (!bar._drag) { fill.style.width = b + '%'; pct.textContent = on ? b + '%' : '—'; }
        stt.textContent = on ? this._dtT('light_on_pct', { state: word, pct: b }) : word;
      } else stt.textContent = word;
      const ws = this._dtWarnFor(ids);
      alert.hidden = !ws.length; alert.title = ws.join(' · ');
    };
    return { cell, update };
  }

  /** supported_features of a cover; older covers that set none are treated as the full set (no regression). */
  _dtCoverFeat(st) {
    const sf = st && st.attributes.supported_features;
    return (sf == null) ? (CF.OPEN | CF.CLOSE | CF.SET_POSITION | CF.STOP) : sf;
  }
  _dtCoverIcon(st, open) {
    if (st.attributes.icon) return st.attributes.icon;
    const pair = COVER_ICON[st.attributes.device_class];
    return pair ? pair[open ? 1 : 0] : (open ? 'mdi:window-shutter-open' : 'mdi:window-shutter');
  }

  _dtCoverTile(id) {
    const feat = this._dtCoverFeat(this._dtSt(id) || { attributes: {} });
    const hasPos = !!(feat & CF.SET_POSITION);
    const btns = [];
    if (feat & CF.OPEN) btns.push('<button data-a="up"><ha-icon icon="mdi:chevron-up"></ha-icon></button>');
    if (feat & CF.STOP) btns.push('<button data-a="stop"><ha-icon icon="mdi:stop"></ha-icon></button>');
    if (feat & CF.CLOSE) btns.push('<button data-a="down"><ha-icon icon="mdi:chevron-down"></ha-icon></button>');
    if (hasPos) btns.push('<button data-a="half">50%</button>');
    const cell = document.createElement('div');
    cell.className = 'wide';
    const el = document.createElement('div');
    el.className = 'ct cover';
    el.innerHTML = `<div class="ctr">
        <div class="cic"><ha-icon icon="mdi:window-shutter"></ha-icon></div>
        <div class="cmeta"><div class="cnm"></div><div class="cstt"></div></div>
        <ha-icon class="alert" icon="mdi:alert" hidden></ha-icon>
      </div>
      ${btns.length ? `<div class="cb">${btns.join('')}</div>` : ''}`;
    cell.appendChild(el);
    el.addEventListener('click', () => this.openDevicePopup(id));
    el.querySelectorAll('.cb button').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation(); this._dtPress(b); this._dtCoverAction(id, b.dataset.a);
    }));
    const nm = el.querySelector('.cnm'), stt = el.querySelector('.cstt'),
      ic = el.querySelector('.cic ha-icon'), alert = el.querySelector('.alert');
    const update = () => {
      const st = this._dtSt(id);
      if (!st) return;
      const pos = st.attributes.current_position;
      const opened = st.state === 'open' || st.state === 'opening' || (typeof pos === 'number' && pos > 0);
      el.classList.toggle('on', opened);
      nm.textContent = st.attributes.friendly_name || id;
      ic.setAttribute('icon', this._dtCoverIcon(st, opened));
      let label;
      const off = this._dtOffline(st);
      if (off != null) label = off;
      else if (st.state === 'opening') label = this._dtLabel('cover_opening', st);
      else if (st.state === 'closing') label = this._dtLabel('cover_closing', st);
      else {
        const open = hasPos && typeof pos === 'number' ? pos > 1 : opened;
        const word = this._dtLabel(open ? 'cover_open' : 'cover_closed', { ...st, state: open ? 'open' : 'closed' });
        label = hasPos && typeof pos === 'number' && pos > 1 && pos < 99 ? this._dtT('cover_open_pct', { state: word, pct: pos }) : word;
      }
      stt.textContent = label;
      const ws = this._dtWarnFor([id]);
      alert.hidden = !ws.length; alert.title = ws.join(' · ');
    };
    return { cell, update };
  }

  /** up / open, down / close, stop, half — with the optimistic patch (shutters report back late). */
  _dtCoverAction(id, a) {
    if (a === 'up' || a === 'open') this._dtCmd('cover', 'open_cover', { entity_id: id }, { state: 'opening', attributes: { current_position: 100 } }, 45000);
    else if (a === 'down' || a === 'close') this._dtCmd('cover', 'close_cover', { entity_id: id }, { state: 'closing', attributes: { current_position: 0 } }, 45000);
    else if (a === 'stop') { this._dtSvc('cover', 'stop_cover', { entity_id: id }); this._dtOptClear(id); }
    else if (a === 'half') this._dtCoverTo(id, 50);
    else if (a === 'topen') this._dtSvc('cover', 'open_cover_tilt', { entity_id: id });
    else if (a === 'tclose') this._dtSvc('cover', 'close_cover_tilt', { entity_id: id });
    else if (a === 'tstop') this._dtSvc('cover', 'stop_cover_tilt', { entity_id: id });
    else if (a === 'tdn') this._dtCoverTiltStep(id, -10);
    else if (a === 'tup') this._dtCoverTiltStep(id, +10);
  }
  _dtCoverTo(id, pos) {
    const cur = this._dtSt(id).attributes.current_position ?? 0;
    this._dtCmd('cover', 'set_cover_position', { entity_id: id, position: pos },
      { state: pos > cur ? 'opening' : 'closing', attributes: { current_position: pos } }, 45000);
  }
  _dtCoverTilt(id, pos) {
    pos = Math.max(0, Math.min(100, Math.round(pos)));
    this._dtCmd('cover', 'set_cover_tilt_position', { entity_id: id, tilt_position: pos },
      { attributes: { current_tilt_position: pos } }, 20000);
  }
  _dtCoverTiltStep(id, d) { this._dtCoverTilt(id, (this._dtSt(id).attributes.current_tilt_position ?? 0) + d); }

  // ------------------------------------------------------------ popups
  _dtShowPopup(id, build, warnFn) {
    const pop = this._dtPopEl();
    if (!pop) { this._dtMoreInfo(id); return; }
    this.closeDevicePopup();
    if (!pop._fxBound) {                       // every tap on a popup button pulses ("sent")
      pop._fxBound = true;
      pop.addEventListener('click', e => {
        const btn = e.target && e.target.closest && e.target.closest('button');
        if (btn && pop.contains(btn)) this._dtPress(btn);
      }, true);
    }
    const card = document.createElement('div');
    card.className = 'cpc';
    card.addEventListener('click', e => e.stopPropagation());
    pop.appendChild(card);
    const update = build(card);
    const warnEl = document.createElement('div');
    warnEl.className = 'vwarn cpwarn'; warnEl.hidden = true;
    card.insertBefore(warnEl, card.children[1] || null);
    this._dtPopup = { id, update, warnEl, warnFn };
    this._dtUpdatePopup();
    pop.classList.add('show');
    pop.onclick = () => this.closeDevicePopup();
  }

  _dtPopHeader(card, id, name) {
    const st = this._hass.states[id];
    const h = document.createElement('div');
    h.className = 'cph';
    h.innerHTML = `<div class="cn"></div>
      <div class="ca">
        <button data-a="more"><ha-icon icon="mdi:cog"></ha-icon></button>
        <button data-a="close"><ha-icon icon="mdi:close"></ha-icon></button>
      </div>`;
    h.querySelector('.cn').textContent = name || st.attributes.friendly_name || id;
    h.querySelector('[data-a=more]').setAttribute('aria-label', this._dtT('more_info'));
    h.querySelector('[data-a=close]').setAttribute('aria-label', this._dtT('close_popup'));
    h.querySelector('[data-a=more]').onclick = () => { this.closeDevicePopup(); this._dtMoreInfo(id); };
    h.querySelector('[data-a=close]').onclick = () => this.closeDevicePopup();
    card.appendChild(h);
    return h;
  }

  _dtLightPopup(target, card) {
    const ids = target.ids, rep = target.rep;
    const anyOn = () => ids.some(i => this._hass.states[i] && this._hass.states[i].state === 'on');
    const head = this._dtPopHeader(card, rep, target.name);
    const acts = head.querySelector('.ca');
    const pw = document.createElement('button');
    pw.setAttribute('aria-label', this._dtT('toggle'));
    pw.innerHTML = '<ha-icon icon="mdi:power"></ha-icon>';
    acts.insertBefore(pw, acts.firstChild);
    pw.onclick = () => this._dtSvc('light', anyOn() ? 'turn_off' : 'turn_on', { entity_id: ids });

    const st0 = this._hass.states[rep];
    const dim = this._dtDimmable(st0);
    const modes = st0.attributes.supported_color_modes || [];
    const hasTemp = modes.includes('color_temp');
    const hasColor = modes.some(m => COLOR_MODES.includes(m));
    const kmin = st0.attributes.min_color_temp_kelvin || 2000, kmax = st0.attributes.max_color_temp_kelvin || 6500;
    const fxs = this._dtEffects(ids);
    const pick = (sel, ico, key) => `<button data-sel="${sel}" aria-label="${this._dtT(key)}" title="${this._dtT(key)}"><ha-icon icon="mdi:${ico}"></ha-icon></button>`;

    const b = document.createElement('div');
    b.className = 'cpb';
    b.innerHTML = `
      <div class="cbig"><span class="v"></span><small></small></div>
      <div class="lctl">
        ${dim ? '<div class="cvs lc lc-bri"><div class="fill"></div><div class="hd"></div></div>' : ''}
        ${hasTemp ? '<div class="cvs kelv lc lc-temp"><div class="hd"></div></div>' : ''}
        ${hasColor ? `<div class="lc lc-color"><div class="cwheel"><div class="kn"></div></div>
          <div class="cdots">
            <span class="cdot" data-rgb="255,120,80" style="background:#ff7850"></span>
            <span class="cdot" data-rgb="255,180,90" style="background:#ffb45a"></span>
            <span class="cdot" data-rgb="255,240,210" style="background:#fff0d2"></span>
            <span class="cdot" data-rgb="120,180,232" style="background:#78b8e8"></span>
            <span class="cdot" data-rgb="180,150,255" style="background:#b496ff"></span>
          </div></div>` : ''}
        ${fxs.length ? `<div class="lc lc-fx${fxs.length > 14 ? ' many' : ''}"></div>` : ''}
      </div>
      <div class="cseg amber lsel">
        ${dim ? pick('bri', 'brightness-6', 'brightness') : ''}
        ${hasTemp ? pick('temp', 'thermometer', 'color_temp') : ''}
        ${hasColor ? pick('color', 'palette', 'color') : ''}
        ${fxs.length ? pick('fx', 'creation', 'effects') : ''}
      </div>`;
    card.appendChild(b);
    const vv = b.querySelector('.cbig .v'), sm = b.querySelector('.cbig small'),
      vs = b.querySelector('.lc-bri'), fill = vs && vs.querySelector('.fill'), hd = vs && vs.querySelector('.hd'),
      temp = b.querySelector('.lc-temp'), tempHd = temp && temp.querySelector('.hd'),
      color = b.querySelector('.lc-color'), wheel = color && color.querySelector('.cwheel'),
      wheelKn = wheel && wheel.querySelector('.kn');

    // one control at a time, picked from the bar at the bottom (like Home Assistant's dialog)
    const fx = b.querySelector('.lc-fx');
    for (const e of fxs) {                      // names are text, never HTML; only to the lights of the group that have it
      const x = document.createElement('button');
      x.textContent = this._dtEffectName(st0, e); x.dataset.fx = e;
      x.onclick = () => this._dtSvc('light', 'turn_on', { entity_id: ids.filter(i => this._dtEffectsOf(i).includes(e)), effect: e });
      fx.appendChild(x);
    }
    const ctrls = { bri: vs, temp, color, fx };
    const selBtns = b.querySelectorAll('.lsel button');
    const showMode = m => {
      for (const k in ctrls) if (ctrls[k]) ctrls[k].style.display = k === m ? '' : 'none';
      selBtns.forEach(x => x.classList.toggle('act', x.dataset.sel === m));
    };
    selBtns.forEach(x => { x.onclick = () => showMode(x.dataset.sel); });
    showMode(dim ? 'bri' : hasTemp ? 'temp' : hasColor ? 'color' : 'fx');

    if (vs) this._dtTrack(vs, 'y',
      f => { fill.style.height = (f * 100) + '%'; hd.style.bottom = (f * 100) + '%'; vv.textContent = Math.round(f * 100) + '%'; },
      f => this._dtSvc('light', 'turn_on', { entity_id: ids, brightness_pct: Math.max(1, Math.round(f * 100)) }));
    if (temp) this._dtTrack(temp, 'y',
      f => { tempHd.style.bottom = (f * 100) + '%'; },
      f => this._dtSvc('light', 'turn_on', { entity_id: ids, color_temp_kelvin: Math.round(kmin + f * (kmax - kmin)) }));
    const placeKnob = hue => {
      const rad = hue * Math.PI / 180, rr = 0.37;
      wheelKn.style.left = (50 + Math.cos(rad) * rr * 100) + '%';
      wheelKn.style.top = (50 + Math.sin(rad) * rr * 100) + '%';
    };
    if (wheel) {
      const setHue = e => {
        const r = wheel.getBoundingClientRect();
        let hue = Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI;
        if (hue < 0) hue += 360;
        placeKnob(hue);
        return hue;
      };
      let on = false, last = 0;
      const send = hue => this._dtSvc('light', 'turn_on', { entity_id: ids, hs_color: [Math.round(hue), 100] });
      const move = e => {
        if (!on) return;
        e.preventDefault();
        const hue = setHue(e), n = Date.now();
        if (n - last > 150) { last = n; send(hue); }
      };
      const stop = () => {
        on = false; wheel._drag = false;
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
      };
      const up = e => { if (on) { stop(); send(setHue(e)); } };
      const cancel = () => { if (on) { stop(); this.refreshDevices(); } };
      wheel.addEventListener('pointerdown', e => {
        e.stopPropagation(); on = true; wheel._drag = true; setHue(e);
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cancel);
      });
      b.querySelectorAll('.cdot').forEach(d => {
        d.onclick = () => this._dtSvc('light', 'turn_on', { entity_id: ids, rgb_color: d.dataset.rgb.split(',').map(Number) });
      });
    }
    return () => {
      const st = this._hass && this._hass.states[rep];
      if (!st) return;
      const a = (this._dtLit(ids) || st).attributes, on = anyOn();
      const bp = on ? Math.round(((a.brightness || 0) / 255) * 100) : 0;
      vv.textContent = dim ? bp + '%' : (on ? 'On' : 'Off');
      sm.textContent = this._dtLabel(on ? 'light_on' : 'light_off', { ...st, state: on ? 'on' : 'off' });
      pw.classList.toggle('act', on);
      if (vs && !vs._drag) { fill.style.height = bp + '%'; hd.style.bottom = bp + '%'; }
      this._dtFill(fill, on ? a.rgb_color : null, true);
      if (fx) fx.querySelectorAll('button').forEach(x => x.classList.toggle('act', on && x.dataset.fx === (a.effect || 'off')));
      if (temp && !temp._drag && typeof a.color_temp_kelvin === 'number')
        tempHd.style.bottom = ((a.color_temp_kelvin - kmin) / (kmax - kmin) * 100) + '%';
      if (wheel && !wheel._drag && Array.isArray(a.hs_color)) placeKnob(a.hs_color[0]);
    };
  }

  _dtCoverPopup(id, card) {
    this._dtPopHeader(card, id);
    const feat = this._dtCoverFeat(this._dtSt(id) || { attributes: {} });
    const hasPos = !!(feat & CF.SET_POSITION);
    const hasTilt = !!(feat & (CF.SET_TILT | CF.OPEN_TILT | CF.CLOSE_TILT));
    const mainBtns = [];
    if (feat & CF.OPEN) mainBtns.push('<button data-a="up"><ha-icon icon="mdi:chevron-up"></ha-icon></button>');
    if (feat & CF.STOP) mainBtns.push('<button data-a="stop"><ha-icon icon="mdi:stop"></ha-icon></button>');
    if (feat & CF.CLOSE) mainBtns.push('<button data-a="down"><ha-icon icon="mdi:chevron-down"></ha-icon></button>');
    const segBtns = [];
    if (feat & CF.OPEN) segBtns.push('<button data-a="open"></button>');
    if (hasPos) segBtns.push('<button data-a="half">50%</button>');
    if (feat & CF.CLOSE) segBtns.push('<button data-a="close"></button>');
    const tiltHtml = !hasTilt ? '' : (feat & CF.SET_TILT
      ? `<div class="cstep ctilt">
          <button data-a="tdn"><ha-icon icon="mdi:minus"></ha-icon></button>
          <span class="tl"><span class="tlab"></span> <b></b></span>
          <button data-a="tup"><ha-icon icon="mdi:plus"></ha-icon></button>
        </div>`
      : `<div class="cbtns ctiltb">
          <button data-a="topen"><ha-icon icon="mdi:arrow-top-right"></ha-icon></button>
          ${feat & CF.STOP_TILT ? '<button data-a="tstop"><ha-icon icon="mdi:stop"></ha-icon></button>' : ''}
          <button data-a="tclose"><ha-icon icon="mdi:arrow-bottom-left"></ha-icon></button>
        </div>`);
    const b = document.createElement('div');
    b.className = 'cpb';
    b.innerHTML = `
      <div class="cbig"><span class="v"></span><small></small></div>
      ${hasPos ? '<div class="cshut"><div class="sky"></div><div class="cass"></div><div class="slats"></div></div>' : ''}
      ${mainBtns.length ? `<div class="cbtns">${mainBtns.join('')}</div>` : ''}
      ${segBtns.length ? `<div class="cseg amber">${segBtns.join('')}</div>` : ''}
      ${tiltHtml}`;
    if (b.querySelector('.cseg [data-a=open]')) b.querySelector('.cseg [data-a=open]').textContent = this._dtT('open');
    if (b.querySelector('.cseg [data-a=close]')) b.querySelector('.cseg [data-a=close]').textContent = this._dtT('close');
    if (b.querySelector('.ctilt .tlab')) b.querySelector('.ctilt .tlab').textContent = this._dtT('tilt');
    card.appendChild(b);
    const vv = b.querySelector('.cbig .v'), sm = b.querySelector('.cbig small'),
      shut = b.querySelector('.cshut'), slats = shut && shut.querySelector('.slats'),
      tiltB = b.querySelector('.ctilt b');
    if (shut) this._dtTrack(shut, 'y',
      f => { const pos = Math.round(f * 100); slats.style.height = (100 - pos) + '%'; vv.textContent = pos + '%'; },
      f => this._dtCoverTo(id, Math.round(f * 100)),
      false);                                   // one position on release: a motor restarted on every move wears out
    b.querySelectorAll('.cbtns button, .cseg button, .ctilt button').forEach(btn => { btn.onclick = () => this._dtCoverAction(id, btn.dataset.a); });
    return () => {
      const st = this._dtSt(id);
      if (!st) return;
      const a = st.attributes, pos = a.current_position;
      const p = typeof pos === 'number' ? pos : (st.state === 'open' ? 100 : 0);
      if (hasPos) {
        vv.textContent = p + '%';
        if (shut && !shut._drag) slats.style.height = (100 - p) + '%';
      } else {
        const open = st.state === 'open' || st.state === 'opening';
        vv.textContent = this._dtLabel(open ? 'cover_open' : 'cover_closed', { ...st, state: open ? 'open' : 'closed' });
      }
      sm.textContent = st.state === 'opening' ? this._dtLabel('cover_opening', st)
        : st.state === 'closing' ? this._dtLabel('cover_closing', st)
          : hasPos ? this._dtLabel(p <= 1 ? 'cover_closed' : 'cover_open', { ...st, state: p <= 1 ? 'closed' : 'open' })
            : '';
      if (tiltB) { const t = a.current_tilt_position; tiltB.textContent = (typeof t === 'number' ? Math.round(t) : 0) + '%'; }
    };
  }
  // ------------------------------------------------------------ climate
  /** supported_features of a climate; climates that set none get a sensible default (no regression). */
  _dtClimFeat(st) {
    let sf = st.attributes.supported_features;
    if (sf == null) {
      sf = CLF.TARGET_TEMP;
      if ((st.attributes.fan_modes || []).length) sf |= CLF.FAN;
      if ((st.attributes.swing_modes || []).length) sf |= CLF.SWING;
      if ((st.attributes.hvac_modes || []).length > 1) sf |= CLF.TURN_ON | CLF.TURN_OFF;
    }
    return sf;
  }
  _dtClimStepSize(st) { const s = st.attributes.target_temp_step; return (typeof s === 'number' && s > 0) ? s : 1; }
  /** A temperature as text: one decimal only when the step is below 1 degree. */
  _dtTempStr(st, v) { return this._dtClimStepSize(st) < 1 ? (Math.round(v * 10) / 10).toFixed(1) : String(Math.round(v)); }
  /** An attribute value as Home Assistant shows it (translated); falls back to the raw value. */
  _dtAttr(st, attr, val) {
    try { if (this._hass.formatEntityAttributeValue) return this._hass.formatEntityAttributeValue(st, attr, val); } catch (e) { /* fallback */ }
    return val;
  }
  _dtHvac(st, mode) {
    const m = HVAC[mode] || HVAC.off;
    let label;
    if (('hvac_' + mode) in DEVICE_TEXT) label = this._dtLabel('hvac_' + mode, { ...st, state: mode });
    else { try { label = this._hass.formatEntityState(st); } catch (e) { label = st.state; } }
    return { label, col: m.col, icon: HVAC[mode] ? m.icon : 'mdi:thermostat' };
  }
  /** Last mode other than off: in memory and in localStorage (survives a reload), so the power button turns
   *  the climate back on in the mode it was turned off from. */
  _dtLastMode(id, mode) {
    this._dtModes = this._dtModes || {};
    if (mode === undefined) {
      if (this._dtModes[id]) return this._dtModes[id];
      try { return localStorage.getItem(LAST_MODE + id) || null; } catch (e) { return null; }
    }
    if (this._dtModes[id] === mode) return mode;              // unchanged: no storage write on every update
    this._dtModes[id] = mode;
    try { localStorage.setItem(LAST_MODE + id, mode); } catch (e) { /* private mode */ }
    return mode;
  }
  /** A mode worth remembering: one of the climate's modes, not off (unknown, unavailable are not modes). */
  _dtRealMode(st) { return st.state !== 'off' && (st.attributes.hvac_modes || []).includes(st.state); }
  /** Whole degrees, inside the climate's range; optimistic. */
  _dtClimTo(id, t) {
    const st = this._dtSt(id), a = st.attributes, min = a.min_temp ?? 16, max = a.max_temp ?? 30, step = this._dtClimStepSize(st);
    t = Math.max(min, Math.min(max, min + Math.round((t - min) / step) * step));
    t = Math.round(t * 100) / 100;                       // tidy the float (e.g. 0.1 + 0.2)
    this._dtCmd('climate', 'set_temperature', { entity_id: id, temperature: t }, { attributes: { temperature: t } });
  }
  _dtClimStep(id, d) {
    const st = this._dtSt(id), a = st.attributes;
    this._dtClimTo(id, (a.temperature ?? a.current_temperature ?? 22) + d * this._dtClimStepSize(st));
  }
  /** Both targets of a range climate (heat/cool), kept in order and rounded to the step. */
  _dtClimRange(id, lo, hi) {
    const st = this._dtSt(id), a = st.attributes, min = a.min_temp ?? 16, max = a.max_temp ?? 30, step = this._dtClimStepSize(st);
    const snap = v => Math.round((Math.max(min, Math.min(max, min + Math.round((v - min) / step) * step)) * 100)) / 100;
    lo = snap(lo); hi = snap(hi);
    if (lo > hi) { const t = lo; lo = hi; hi = t; }
    this._dtCmd('climate', 'set_temperature', { entity_id: id, target_temp_low: lo, target_temp_high: hi },
      { attributes: { target_temp_low: lo, target_temp_high: hi } });
  }
  _dtClimPower(id) {
    const st = this._dtSt(id);
    if (st.state !== 'off') { this._dtCmd('climate', 'set_hvac_mode', { entity_id: id, hvac_mode: 'off' }, { state: 'off' }); return; }
    const modes = st.attributes.hvac_modes || [], last = this._dtLastMode(id);
    if (last && last !== 'off' && modes.includes(last)) { this._dtCmd('climate', 'set_hvac_mode', { entity_id: id, hvac_mode: last }, { state: last }); return; }
    const mode = modes.find(m => m !== 'off');
    if (this._dtClimFeat(st) & CLF.TURN_ON) this._dtCmd('climate', 'turn_on', { entity_id: id }, { state: mode || 'auto' });
    else if (mode) this._dtCmd('climate', 'set_hvac_mode', { entity_id: id, hvac_mode: mode }, { state: mode });
    else this._dtCmd('climate', 'turn_on', { entity_id: id }, { state: 'auto' });
  }
  /** Filter hours sensor on the climate's device (an id with "filter", unit h), cached. */
  _dtFilterFor(id) {
    const h = this._hass;
    if (!h || !h.entities) return null;
    this._dtFilt = this._dtFilt || {};
    if (this._dtFilt[id]) return this._dtFilt[id];
    const e = h.entities[id];
    let found = null;
    if (e && e.device_id) {
      for (const eid in h.entities) {
        if (!eid.startsWith('sensor.') || !/filter/i.test(eid)) continue;
        const x = h.entities[eid];
        if (!x || x.device_id !== e.device_id) continue;
        const st = h.states[eid];
        if (st && st.attributes.unit_of_measurement === 'h') { found = eid; break; }
      }
    }
    if (found) this._dtFilt[id] = found;          // not found: looked for again next time (its state may come later)
    return found;
  }

  _dtClimateTile(id) {
    const cell = document.createElement('div');
    cell.className = 'wide';
    const el = document.createElement('div');
    el.className = 'ct climate';
    el.innerHTML = `<div class="ctr">
        <div class="cic"><ha-icon icon="mdi:air-conditioner"></ha-icon></div>
        <div class="cmeta"><div class="cnm"></div><div class="cstt"></div></div>
        <span class="pill" hidden><ha-icon icon="mdi:thermometer"></ha-icon><span class="pv"></span></span>
        <ha-icon class="alert" icon="mdi:alert" hidden></ha-icon>
      </div>
      <div class="cclim">
        <div class="ctgt"><span class="tl"></span> <b></b></div>
        <div class="cb cb3">
          <button data-a="dn"><ha-icon icon="mdi:minus"></ha-icon></button>
          <button data-a="pw"><ha-icon icon="mdi:power"></ha-icon></button>
          <button data-a="up"><ha-icon icon="mdi:plus"></ha-icon></button>
        </div>
      </div>`;
    cell.appendChild(el);
    el.querySelector('.ctgt .tl').textContent = this._dtT('target_tile');
    const nm = el.querySelector('.cnm'), stt = el.querySelector('.cstt'), ic = el.querySelector('.cic ha-icon'),
      pill = el.querySelector('.pill'), pv = el.querySelector('.pv'), tgt = el.querySelector('.ctgt b'),
      alert = el.querySelector('.alert');
    el.addEventListener('click', () => this.openDevicePopup(id));
    const btn = (a, fn) => el.querySelector(`[data-a=${a}]`).addEventListener('click', e => {
      e.stopPropagation(); this._dtPress(e.currentTarget); fn();
    });
    btn('dn', () => this._dtClimStep(id, -1));
    btn('up', () => this._dtClimStep(id, +1));
    btn('pw', () => this._dtClimPower(id));
    const update = () => {
      const st = this._dtSt(id);
      if (!st) return;
      const a = st.attributes, mode = st.state, off = ['off', 'unavailable', 'unknown'].includes(mode);
      if (this._dtRealMode(st)) this._dtLastMode(id, mode);
      el.classList.toggle('on', !off);
      el.classList.toggle('cool', ['cool', 'fan_only', 'dry', 'auto'].includes(mode));
      el.classList.toggle('heat', ['heat', 'heat_cool'].includes(mode));
      ic.setAttribute('icon', a.icon || 'mdi:air-conditioner');
      nm.textContent = a.friendly_name || id;
      stt.textContent = this._dtHvac(st, mode).label;
      const cur = a.current_temperature, hum = a.current_humidity;
      pill.hidden = typeof cur !== 'number';
      if (typeof cur === 'number') pv.textContent = `${cur}°` + (typeof hum === 'number' ? ` · 💧 ${hum}%` : '');
      tgt.textContent = typeof a.temperature === 'number' ? this._dtTempStr(st, a.temperature) + '°' : '—';
      const ws = this._dtWarnFor([id]);
      alert.hidden = !ws.length; alert.title = ws.join(' · ');
    };
    return { cell, update };
  }

  _dtClimatePopup(id, card) {
    this._dtPopHeader(card, id);
    const st0 = this._dtSt(id), a0 = st0.attributes;
    const feat = this._dtClimFeat(st0);
    const isRange = !!(feat & CLF.TARGET_RANGE) && !(feat & CLF.TARGET_TEMP);
    const settable = !!(feat & (CLF.TARGET_TEMP | CLF.TARGET_RANGE));
    const fanModes = (feat & CLF.FAN) ? (a0.fan_modes || []) : [];
    const swingModes = (feat & CLF.SWING) ? (a0.swing_modes || []) : [];
    const filtId = this._dtFilterFor(id);
    // the dial: a ring of ticks over 240 degrees, the knob dragged along it
    const START = -120, SWEEP = 240, N = 61, CX = 111, CY = 111, R1 = 93, R2 = 105, KR = 7;
    let tk = '';
    for (let i = 0; i < N; i++) {
      const r = (START + SWEEP * i / (N - 1)) * Math.PI / 180;
      tk += `<line x1="${(CX + R1 * Math.sin(r)).toFixed(2)}" y1="${(CY - R1 * Math.cos(r)).toFixed(2)}"`
        + ` x2="${(CX + R2 * Math.sin(r)).toFixed(2)}" y2="${(CY - R2 * Math.cos(r)).toFixed(2)}"`
        + ' stroke-width="2.4" stroke-linecap="round"></line>';
    }
    const segBtns = HVAC_ORDER.filter(m => (a0.hvac_modes || []).includes(m))
      .map(m => `<button data-m="${m}"><ha-icon icon="${(HVAC[m] || HVAC.off).icon}"></ha-icon></button>`).join('');
    const dialUi = `
      <div class="cdial tk" tabindex="0" role="slider">
        <svg class="tks" viewBox="0 0 222 222">${tk}</svg>
        <div class="kw"><span class="kn" style="top:${CY - (R1 + R2) / 2 - KR}px"></span></div>
        <div class="c"><b></b><div class="lab"></div><div class="now"></div></div>
      </div>
      <div class="cstep">
        <button data-a="dn"><ha-icon icon="mdi:minus"></ha-icon></button>
        <span class="tl"></span>
        <button data-a="up"><ha-icon icon="mdi:plus"></ha-icon></button>
      </div>`;
    const rangeRow = (k, labKey) => `<div class="rgrow" data-k="${k}">
        <button data-a="${k}dn"><ha-icon icon="mdi:minus"></ha-icon></button>
        <div class="rgv"><span class="rl">${this._dtT(labKey)}</span><b></b></div>
        <button data-a="${k}up"><ha-icon icon="mdi:plus"></ha-icon></button>
      </div>`;
    const rangeUi = `<div class="crange">${rangeRow('lo', 'heat_to')}${rangeRow('hi', 'cool_to')}</div>
      <div class="cnow2"></div>`;
    const roUi = '<div class="cro"><b></b><div class="now"></div></div>';
    const tempUi = settable ? (isRange ? rangeUi : dialUi) : roUi;
    const b = document.createElement('div');
    b.className = 'cpb';
    b.innerHTML = `
      ${tempUi}
      <div class="cseg azure">${segBtns}</div>
      <div class="crow">
        ${fanModes.length ? `<div class="fanctl">
          <button data-a="fdn"><ha-icon icon="mdi:minus"></ha-icon></button>
          <div class="fv"><b></b><span class="fl"></span></div>
          <button data-a="fup"><ha-icon icon="mdi:plus"></ha-icon></button></div>` : ''}
        ${swingModes.length ? '<button class="swingb" data-a="swing"></button>' : ''}
      </div>
      ${filtId ? `<div class="cfil">
        <div class="r"><ha-icon class="fi" icon="mdi:air-filter"></ha-icon><span class="fil"></span><b></b></div>
        <div class="ln"><i></i></div>
      </div>` : ''}`;
    card.appendChild(b);
    const q = sel => b.querySelector(sel);
    if (q('.cstep .tl')) q('.cstep .tl').textContent = this._dtT('target');
    if (q('.cdial')) q('.cdial').setAttribute('aria-label', this._dtT('target_temp'));
    if (q('.fv .fl')) q('.fv .fl').textContent = this._dtT('fan');
    if (q('.swingb')) q('.swingb').textContent = this._dtT('swing');
    if (q('.cfil .fil')) q('.cfil .fil').textContent = this._dtT('filter');

    const range = () => { const a = this._dtSt(id).attributes; return { min: a.min_temp ?? 16, max: a.max_temp ?? 30 }; };
    // single-target dial
    const dial = q('.cdial'), kw = q('.cdial .kw'), tks = b.querySelectorAll('.tks line'),
      tb = q('.cdial .c b'), lab = q('.cdial .lab'), now = q('.cdial .now');
    if (dial) {
      q('[data-a=dn]').onclick = () => this._dtClimStep(id, -1);
      q('[data-a=up]').onclick = () => this._dtClimStep(id, +1);
      // whole steps under the finger; strict (the first touch): null in the middle and in the gap at the bottom
      const tempAt = (e, strict) => {
        const r = dial.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        let an = Math.atan2(dx, -dy) * 180 / Math.PI;
        if (strict && (Math.hypot(dx, dy) < r.width * 0.3 || an < START - 15 || an > START + SWEEP + 15)) return null;
        an = Math.max(START, Math.min(START + SWEEP, an));
        const { min, max } = range();
        return Math.max(min, Math.min(max, Math.round(min + (an - START) / SWEEP * (max - min))));
      };
      let drag = false, shown = null, sent = null, last = 0;
      const show = t => { if (t !== shown) { shown = t; this._dtOptSet(id, { attributes: { temperature: t } }); } };
      const commit = t => { if (t !== null && t !== sent) { sent = t; last = Date.now(); this._dtClimTo(id, t); } };
      dial.addEventListener('pointerdown', e => {
        const t = tempAt(e, true);
        if (t === null) return;
        drag = true; shown = null; last = Date.now(); sent = this._dtSt(id).attributes.temperature;
        try { dial.setPointerCapture(e.pointerId); } catch (_) { /* ok */ }
        show(t);
      });
      dial.addEventListener('pointermove', e => {
        if (!drag) return;
        show(tempAt(e, false));
        if (Date.now() - last >= DIAL_MS) commit(shown);
      });
      dial.addEventListener('pointerup', () => { if (drag) { drag = false; commit(shown); } });
      dial.addEventListener('pointercancel', () => {
        if (!drag) return;
        drag = false;
        if (shown !== sent) this._dtOptClear(id);
      });
      dial.addEventListener('keydown', e => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { this._dtClimStep(id, +1); e.preventDefault(); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { this._dtClimStep(id, -1); e.preventDefault(); }
      });
    }
    // range: two steppers (heat to / cool to)
    const loB = q('.rgrow[data-k=lo] b'), hiB = q('.rgrow[data-k=hi] b'), rnow = q('.cnow2');
    if (isRange) {
      const cur = () => { const a = this._dtSt(id).attributes; return { lo: a.target_temp_low ?? a.min_temp ?? 16, hi: a.target_temp_high ?? a.max_temp ?? 30 }; };
      const d = () => this._dtClimStepSize(this._dtSt(id));
      q('[data-a=lodn]').onclick = () => { const c = cur(); this._dtClimRange(id, c.lo - d(), c.hi); };
      q('[data-a=loup]').onclick = () => { const c = cur(); this._dtClimRange(id, c.lo + d(), c.hi); };
      q('[data-a=hidn]').onclick = () => { const c = cur(); this._dtClimRange(id, c.lo, c.hi - d()); };
      q('[data-a=hiup]').onclick = () => { const c = cur(); this._dtClimRange(id, c.lo, c.hi + d()); };
    }
    // read-only current temperature (no settable target)
    const roB = q('.cro b'), roNow = q('.cro .now');
    b.querySelectorAll('.cseg button').forEach(btn => {
      btn.onclick = () => this._dtCmd('climate', 'set_hvac_mode', { entity_id: id, hvac_mode: btn.dataset.m }, { state: btn.dataset.m });
    });
    const fdn = q('[data-a=fdn]'), fup = q('[data-a=fup]'), fvb = q('.fanctl .fv b');
    const fanStep = dir => {
      const a = this._dtSt(id).attributes;
      let i = fanModes.indexOf(a.fan_mode);
      if (i < 0) i = 0;
      const n = Math.max(0, Math.min(fanModes.length - 1, i + dir));
      if (n !== i) this._dtCmd('climate', 'set_fan_mode', { entity_id: id, fan_mode: fanModes[n] }, { attributes: { fan_mode: fanModes[n] } });
    };
    if (fdn) fdn.onclick = () => fanStep(-1);
    if (fup) fup.onclick = () => fanStep(+1);
    const swingBtn = q('[data-a=swing]');
    if (swingBtn) swingBtn.onclick = () => {
      const is = (x, w) => String(x).toLowerCase() === w;
      const onv = ['on', 'both', 'vertical', 'horizontal'].map(w => swingModes.find(x => is(x, w))).find(Boolean)
        || swingModes.find(x => !is(x, 'off')) || swingModes[swingModes.length - 1];
      const offv = swingModes.find(x => is(x, 'off')) || swingModes[0];
      const next = this._dtSt(id).attributes.swing_mode === onv ? offv : onv;
      this._dtCmd('climate', 'set_swing_mode', { entity_id: id, swing_mode: next }, { attributes: { swing_mode: next } });
    };
    const fil = q('.cfil'), filIc = fil && fil.querySelector('.fi'), filV = fil && fil.querySelector('.r b'),
      filLn = fil && fil.querySelector('.ln i');
    const ang = t => { const { min, max } = range(); return START + SWEEP * ((t - min) / (max - min || 1)); };
    const nowStr = a => (typeof a.current_temperature === 'number' ? this._dtT('now_temp', { t: a.current_temperature }) : '')
      + (typeof a.current_humidity === 'number' ? ` · 💧 ${a.current_humidity}%` : '');
    return () => {
      const st = this._dtSt(id);
      if (!st) return;
      const a = st.attributes, mode = st.state, m = this._dtHvac(st, mode);
      if (this._dtRealMode(st)) this._dtLastMode(id, mode);
      if (dial) {
        const t = typeof a.temperature === 'number' ? a.temperature : a.current_temperature || 22;
        const an = ang(t), idx = Math.round((an - START) / SWEEP * (tks.length - 1));
        for (let i = 0; i < tks.length; i++) tks[i].setAttribute('stroke', i <= idx ? m.col[0] : 'rgba(255,255,255,.13)');
        kw.style.transform = `rotate(${an}deg)`;
        tb.textContent = this._dtTempStr(st, t) + '°';
        lab.textContent = m.label; lab.style.color = m.col[0];
        dial.setAttribute('aria-valuenow', t);
        now.textContent = nowStr(a);
      }
      if (loB) loB.textContent = typeof a.target_temp_low === 'number' ? this._dtTempStr(st, a.target_temp_low) + '°' : '—';
      if (hiB) hiB.textContent = typeof a.target_temp_high === 'number' ? this._dtTempStr(st, a.target_temp_high) + '°' : '—';
      if (rnow) rnow.textContent = nowStr(a);
      if (roB) { roB.textContent = m.label; roB.style.color = m.col[0]; }
      if (roNow) roNow.textContent = nowStr(a);
      b.querySelectorAll('.cseg button').forEach(x => x.classList.toggle('act', x.dataset.m === mode));
      if (fvb) {
        fvb.textContent = a.fan_mode ? this._dtAttr(st, 'fan_mode', a.fan_mode) : '—';
        const i = fanModes.indexOf(a.fan_mode);
        if (fdn) fdn.disabled = i <= 0;
        if (fup) fup.disabled = i >= fanModes.length - 1;
      }
      if (swingBtn) swingBtn.classList.toggle('act', !!a.swing_mode && !/off/i.test(a.swing_mode));
      if (fil) {
        const fs = filtId && this._hass.states[filtId];
        const hrs = fs && !isNaN(+fs.state) ? +fs.state : null;
        if (hrs === null) fil.style.display = 'none';
        else {
          fil.style.display = '';
          const c = hrs <= FILTER.crit ? '#ff6b6b' : hrs <= FILTER.warn ? '#ffce5a' : '#7fd29a';
          filV.textContent = Math.round(hrs) + ' h'; filV.style.color = c;
          filIc.setAttribute('icon', hrs <= FILTER.warn ? 'mdi:alert-outline' : 'mdi:air-filter');
          filIc.style.color = c;
          filLn.style.width = Math.max(2, Math.round(hrs / FILTER.max * 100)) + '%';
          filLn.style.background = c;
        }
      }
    };
  }

  // ------------------------------------------------------------ switch
  _dtSwitchTile(id) {
    const cell = document.createElement('div');
    const el = document.createElement('div');
    el.className = 'ct switch';
    el.innerHTML = `<div class="ctr">
        <div class="cic"><ha-icon icon="mdi:toggle-switch-variant"></ha-icon></div>
        <div class="cmeta"><div class="cnm"></div><div class="cstt"></div></div>
        <ha-icon class="alert" icon="mdi:alert" hidden></ha-icon>
        <div class="ctog" role="button" tabindex="0"><span class="kn"></span></div>
      </div>`;
    cell.appendChild(el);
    const nm = el.querySelector('.cnm'), stt = el.querySelector('.cstt'), alert = el.querySelector('.alert'),
      ic = el.querySelector('.cic ha-icon'), tog = el.querySelector('.ctog');
    tog.setAttribute('aria-label', this._dtT('toggle'));
    el.addEventListener('click', () => this.openDevicePopup(id));
    tog.addEventListener('click', e => { e.stopPropagation(); this._dtSwitchToggle(id); });
    const update = () => {
      const st = this._dtSt(id);
      if (!st) return;
      const on = st.state === 'on';
      el.classList.toggle('on', on);
      nm.textContent = st.attributes.friendly_name || id;
      ic.setAttribute('icon', st.attributes.icon || 'mdi:toggle-switch-variant');
      stt.textContent = this._dtLabel(on ? 'switch_on' : 'switch_off', st);
      const ws = this._dtWarnFor([id]);
      alert.hidden = !ws.length; alert.title = ws.join(' · ');
    };
    return { cell, update };
  }
  _dtSwitchToggle(id) {
    const st = this._hass.states[id];
    this._dtSvc('switch', st && st.state === 'on' ? 'turn_off' : 'turn_on', { entity_id: id });
  }
  _dtSwitchPopup(id, card) {
    this._dtPopHeader(card, id);
    const b = document.createElement('div');
    b.className = 'cpb';
    b.innerHTML = `<div class="cbig"><span class="v"></span><small></small></div>
      <button class="bigtog"><ha-icon icon="mdi:power"></ha-icon></button>`;
    card.appendChild(b);
    const vv = b.querySelector('.cbig .v'), sm = b.querySelector('.cbig small'), tg = b.querySelector('.bigtog');
    tg.setAttribute('aria-label', this._dtT('toggle'));
    tg.onclick = () => this._dtSwitchToggle(id);
    return () => {
      const st = this._dtSt(id);
      if (!st) return;
      const on = st.state === 'on';
      vv.textContent = this._dtLabel(on ? 'switch_on' : 'switch_off', st);
      sm.textContent = this._dtT(on ? 'tap_to_turn_off' : 'tap_to_turn_on');
      tg.classList.toggle('act', on);
    };
  }

  // ------------------------------------------------------------ media players
  _dtMediaOn(st) { return !!st && !MEDIA_OFF.has(st.state); }
  _dtMediaHas(st, bits) { return !!st && ((st.attributes.supported_features || 0) & bits) !== 0; }
  _dtMediaIcon(st) { return st.attributes.icon || MEDIA_ICON[st.attributes.device_class] || 'mdi:cast'; }
  /** The state's name: the card's word for the known states (getText), else Home Assistant's. */
  _dtMediaLabel(st) {
    const key = 'media_' + st.state;
    if (key in DEVICE_TEXT) return this._dtLabel(key, st);
    try { if (this._hass.formatEntityState) return this._hass.formatEntityState(st); } catch (e) { /* raw below */ }
    return st.state;
  }
  /** What is playing: { title, who } (who = artist or series), or null. */
  _dtMediaTrack(st) {
    const a = st.attributes;
    if (!this._dtMediaOn(st) || !a.media_title) return null;
    return { title: String(a.media_title), who: a.media_artist || a.media_album_artist || a.media_series_title || '' };
  }
  /** What the power button can do now: 'turn_on' | 'turn_off' (the player's own), 'wake' | 'key' (the TV's remote, from
   *  `media_remotes`: many TVs switch off by themselves but only switch on with the remote), null = nothing, so no button. */
  _dtMediaPower(id, st) {
    const on = this._dtMediaOn(st), r = this.mediaRemote(id), target = !!r && !!(r.remote || (r.send && r.send.target)), key = target && !(r.keys && r.keys.power === null);
    if (on) return this._dtMediaHas(st, MP.TURN_OFF) ? 'turn_off' : key ? 'key' : null;
    // the power key is a toggle: never to a TV that may be on (unavailable, unknown), unless `wake_states` says so
    const asleep = ((r && r.wake_states) || ['off', 'standby']).includes(st.state);
    if (r && r.power_on && asleep && (r.power_on.service || target)) return 'wake';
    return this._dtMediaHas(st, MP.TURN_ON) ? 'turn_on' : key && asleep ? 'wake' : null;
  }
  /** Presses a key of the TV's remote, the way the TV Remote Card does (its options `keys` and `send`). */
  _dtRemoteKey(id, r, key) {
    const s = r.send || {}, [domain, service] = (s.service || 'remote.send_command').split('.'), code = (r.keys && r.keys[key]) || (key === 'power' ? 'KEY_POWER' : key);
    this._dtSvc(domain, service, { entity_id: s.target || r.remote, ...(s.data || {}), [s.field || 'command']: code }, id);
  }
  _dtMediaPowerPress(id) {
    const real = this._hass && this._hass.states[id], st = this._dtSt(id); if (!real || !st) return;
    this._dtWoken = this._dtWoken || {};
    if (this._dtMediaOn(real)) delete this._dtWoken[id];
    else if (Date.now() - (this._dtWoken[id] || 0) < WAKE_MS) return;                      // on its way
    const e = { entity_id: id }, how = this._dtMediaPower(id, st), r = this.mediaRemote(id);
    if (how === 'turn_off') this._dtCmd('media_player', 'turn_off', e, { state: 'off' }, 10000);
    else if (how === 'turn_on') this._dtCmd('media_player', 'turn_on', e, { state: 'on' }, 10000);
    else if (how === 'key') { this._dtRemoteKey(id, r, 'power'); this._dtOptSet(id, { state: 'off' }, 10000); }
    else if (how === 'wake') {
      this._dtWoken[id] = Date.now(); const p = r.power_on || {};
      if (p.service) { const [d, s] = p.service.split('.'); this._dtSvc(d, s, { ...e, ...(p.data || {}) }, id); } else this._dtRemoteKey(id, r, p.key || 'power');
      this._dtOptSet(id, { state: 'on' }, WAKE_MS);
    }
  }
  /** Power, play/pause, mute, previous, next, stop, volume up/down; optimistic where the result is known. */
  _dtMediaAction(id, a) {
    const st = this._dtSt(id);
    if (!st) return;
    const e = { entity_id: id };
    if (a === 'power') this._dtMediaPowerPress(id);
    else if (a === 'play') {
      const next = st.state === 'playing' ? 'paused' : st.state === 'paused' ? 'playing' : null;
      this._dtCmd('media_player', 'media_play_pause', e, next && { state: next }, 8000);
    } else if (a === 'mute') {
      const m = !st.attributes.is_volume_muted;
      this._dtCmd('media_player', 'volume_mute', { ...e, is_volume_muted: m }, { attributes: { is_volume_muted: m } }, 8000);
    } else {
      const svc = { prev: 'media_previous_track', next: 'media_next_track', stop: 'media_stop',
        vup: 'volume_up', vdn: 'volume_down' }[a];
      if (svc) this._dtSvc('media_player', svc, e);
    }
  }
  _dtMediaVolume(id, f) {
    const v = Math.round(f * 100) / 100;
    this._dtCmd('media_player', 'volume_set', { entity_id: id, volume_level: v }, { attributes: { volume_level: v } }, 5000);
  }
  _dtMediaSource(id, source) {
    this._dtCmd('media_player', 'select_source', { entity_id: id, source }, { attributes: { source } }, 10000);
  }

  _dtMediaTile(id) {
    const cell = document.createElement('div');
    cell.className = 'wide';
    const el = document.createElement('div');
    el.className = 'ct media';
    el.innerHTML = `<div class="ctr">
        <div class="cic"><ha-icon icon="mdi:cast"></ha-icon></div>
        <div class="cmeta"><div class="cnm"></div><div class="cstt"></div></div>
        <ha-icon class="alert" icon="mdi:alert" hidden></ha-icon>
      </div>
      <div class="cb">
        <button data-a="power"><ha-icon icon="mdi:power"></ha-icon></button>
        <button data-a="play"><ha-icon icon="mdi:play"></ha-icon></button>
        <button data-a="mute"><ha-icon icon="mdi:volume-high"></ha-icon></button>
      </div>`;
    cell.appendChild(el);
    const q = sel => el.querySelector(sel);
    const nm = q('.cnm'), stt = q('.cstt'), ic = q('.cic ha-icon'), alert = q('.alert'), row = q('.cb'),
      bPow = q('[data-a=power]'), bPlay = q('[data-a=play]'), bMute = q('[data-a=mute]');
    bPow.setAttribute('aria-label', this._dtT('toggle'));
    bPlay.setAttribute('aria-label', this._dtT('play_pause'));
    bMute.setAttribute('aria-label', this._dtT('mute'));
    el.addEventListener('click', () => this.openDevicePopup(id));
    for (const b of [bPow, bPlay, bMute]) b.addEventListener('click', e => {
      e.stopPropagation(); this._dtPress(b); this._dtMediaAction(id, b.dataset.a);
    });
    const update = () => {
      const st = this._dtSt(id);
      if (!st) return;
      const a = st.attributes, on = this._dtMediaOn(st), track = this._dtMediaTrack(st);
      el.classList.toggle('on', on);
      nm.textContent = a.friendly_name || id;
      ic.setAttribute('icon', this._dtMediaIcon(st));
      const where = a.source || a.app_name;
      stt.textContent = track ? [track.title, track.who].filter(Boolean).join(' · ')
        : [this._dtMediaLabel(st), on && where].filter(Boolean).join(' · ');
      // only the buttons the player has; play and mute wait for it to be on
      bPow.hidden = !this._dtMediaPower(id, st);
      bPow.classList.toggle('act', on);
      bPlay.hidden = !this._dtMediaHas(st, MP.PLAY | MP.PAUSE);
      bPlay.disabled = !on;
      bPlay.querySelector('ha-icon').setAttribute('icon', st.state === 'playing' ? 'mdi:pause' : 'mdi:play');
      bMute.hidden = !this._dtMediaHas(st, MP.VOLUME_MUTE);
      bMute.disabled = !on;
      bMute.classList.toggle('act', !!a.is_volume_muted);
      bMute.querySelector('ha-icon').setAttribute('icon', a.is_volume_muted ? 'mdi:volume-off' : 'mdi:volume-high');
      row.hidden = bPow.hidden && bPlay.hidden && bMute.hidden;
      const ws = this._dtWarnFor([id]);
      alert.hidden = !ws.length; alert.title = ws.join(' · ');
    };
    return { cell, update };
  }

  /** Media view (now playing, transport, volume, sources) and, with mediaRemote(id) and the TV Remote Card
   *  installed, a Remote tab with that card in it. */
  _dtMediaPopup(id, card) {
    const acts = this._dtPopHeader(card, id).querySelector('.ca');
    const pw = document.createElement('button');
    pw.dataset.a = 'power';
    pw.setAttribute('aria-label', this._dtT('toggle'));
    pw.innerHTML = '<ha-icon icon="mdi:power"></ha-icon>';
    acts.insertBefore(pw, acts.firstChild);
    pw.onclick = () => this._dtMediaAction(id, 'power');

    let rc = null;
    const rcfg = this.mediaRemote(id);
    if (rcfg && customElements.get(REMOTE_CARD)) {
      try { rc = document.createElement(REMOTE_CARD); rc.setConfig({ media_player: id, embedded: true, ...rcfg }); }
      catch (e) { console.warn('floorplan-3d-card: TV Remote Card config', e); rc = null; }
    }
    const b = document.createElement('div');
    b.className = 'cpb';
    b.innerHTML = `
      ${rc ? '<div class="cseg amber mtabs"><button data-tab="remote"></button><button data-tab="media"></button></div><div class="mview mremote"></div>' : ''}
      <div class="mview mmedia">
        <div class="mart"><img alt="" hidden><ha-icon icon="mdi:cast"></ha-icon></div>
        <div class="mnow"><div class="mt"></div><div class="ms"></div></div>
        <button class="bigtog mpow"><ha-icon icon="mdi:power"></ha-icon></button>
        <div class="cbtns mtr">
          <button data-a="prev"><ha-icon icon="mdi:skip-previous"></ha-icon></button>
          <button data-a="play"><ha-icon icon="mdi:play"></ha-icon></button>
          <button data-a="next"><ha-icon icon="mdi:skip-next"></ha-icon></button>
          <button data-a="stop"><ha-icon icon="mdi:stop"></ha-icon></button>
        </div>
        <div class="mvol">
          <button data-a="vdn"><ha-icon icon="mdi:volume-minus"></ha-icon></button>
          <div class="vbar"><i></i><span></span></div>
          <button data-a="vup"><ha-icon icon="mdi:volume-plus"></ha-icon></button>
          <button data-a="mute"><ha-icon icon="mdi:volume-high"></ha-icon></button>
        </div>
        <div class="msrc"></div>
      </div>`;
    card.appendChild(b);
    const q = sel => b.querySelector(sel);
    const media = q('.mmedia'), art = q('.mart'), img = art.querySelector('img'), artIc = art.querySelector('ha-icon'),
      mt = q('.mnow .mt'), ms = q('.mnow .ms'), bigPow = q('.mpow'), tr = q('.mtr'), vol = q('.mvol'),
      vbar = q('.vbar'), vfill = vbar.querySelector('i'), vpct = vbar.querySelector('span'), src = q('.msrc');
    const btn = a => b.querySelector(`.mmedia [data-a=${a}]`);
    const labels = { prev: 'previous', play: 'play_pause', next: 'next', stop: 'stop', vdn: 'volume_down',
      vup: 'volume_up', mute: 'mute' };
    for (const a in labels) {
      const x = btn(a);
      x.setAttribute('aria-label', this._dtT(labels[a]));
      x.onclick = () => this._dtMediaAction(id, a);
    }
    bigPow.setAttribute('aria-label', this._dtT('toggle'));
    bigPow.onclick = () => this._dtMediaAction(id, 'power');
    vbar.setAttribute('aria-label', this._dtT('volume'));
    this._dtTrack(vbar, 'x',
      f => { vfill.style.width = (f * 100) + '%'; vpct.textContent = Math.round(f * 100) + '%'; },
      f => this._dtMediaVolume(id, f));
    img.onerror = () => { img.hidden = true; artIc.hidden = false; };

    if (rc) {                                   // tabs: the remote first, the last one chosen is remembered
      q('.mremote').appendChild(rc);
      const tabs = b.querySelectorAll('.mtabs button');
      tabs[0].textContent = this._dtT('tab_remote');
      tabs[1].textContent = this._dtT('tab_media');
      this._dtMediaTabs = this._dtMediaTabs || {};
      const show = tab => {
        this._dtMediaTabs[id] = tab;
        q('.mremote').hidden = tab !== 'remote';
        media.hidden = tab !== 'media';
        tabs.forEach(x => x.classList.toggle('act', x.dataset.tab === tab));
      };
      tabs.forEach(x => { x.onclick = () => show(x.dataset.tab); });
      show(this._dtMediaTabs[id] || 'remote');
    }

    let srcKey = null;
    return () => {
      const st = this._dtSt(id);
      if (!st) return;
      const a = st.attributes, on = this._dtMediaOn(st), track = this._dtMediaTrack(st);
      if (rc) rc.hass = this._hass;
      pw.hidden = !this._dtMediaPower(id, st);
      pw.classList.toggle('act', on);
      // now playing: artwork (the local copy when Home Assistant has one), title, artist / source / state
      const pic = on && (a.entity_picture_local || a.entity_picture);
      const url = pic ? (this._hass.hassUrl ? this._hass.hassUrl(pic) : pic) : '';
      if (img._url !== url) { img._url = url; if (url) img.src = url; img.hidden = !url; artIc.hidden = !!url; }
      artIc.setAttribute('icon', this._dtMediaIcon(st));
      art.classList.toggle('on', on);
      const where = a.source || a.app_name || '', label = this._dtMediaLabel(st);
      if (track) { mt.textContent = track.title; ms.textContent = [track.who, where].filter(Boolean).join(' · '); }
      else { mt.textContent = on && where ? where : label; ms.textContent = on && where ? label : ''; }
      // off: only the big power button; on: the controls the player has
      bigPow.hidden = on || pw.hidden;
      const has = bit => on && this._dtMediaHas(st, bit);
      btn('prev').hidden = !has(MP.PREVIOUS);
      btn('next').hidden = !has(MP.NEXT);
      btn('stop').hidden = !has(MP.STOP);
      btn('play').hidden = !has(MP.PLAY | MP.PAUSE);
      btn('play').querySelector('ha-icon').setAttribute('icon', st.state === 'playing' ? 'mdi:pause' : 'mdi:play');
      tr.hidden = ['prev', 'next', 'stop', 'play'].every(x => btn(x).hidden);
      vbar.hidden = !has(MP.VOLUME_SET);
      btn('vdn').hidden = btn('vup').hidden = !has(MP.VOLUME_STEP | MP.VOLUME_SET);
      btn('mute').hidden = !has(MP.VOLUME_MUTE);
      btn('mute').classList.toggle('act', !!a.is_volume_muted);
      btn('mute').querySelector('ha-icon').setAttribute('icon', a.is_volume_muted ? 'mdi:volume-off' : 'mdi:volume-high');
      vol.hidden = vbar.hidden && btn('vup').hidden && btn('mute').hidden;
      if (!vbar._drag) {
        const v = typeof a.volume_level === 'number' ? Math.round(a.volume_level * 100) : 0;
        vfill.style.width = v + '%';
        vpct.textContent = a.is_volume_muted ? this._dtT('muted') : v + '%';
      }
      vbar.classList.toggle('muted', !!a.is_volume_muted);
      // sources: rebuilt only when the list changes
      const list = has(MP.SELECT_SOURCE) && Array.isArray(a.source_list) ? a.source_list : [];
      const key = JSON.stringify(list);
      if (key !== srcKey) {
        srcKey = key;
        src.innerHTML = '';
        for (const s of list) {
          const x = document.createElement('button');
          x.textContent = s; x.title = s; x.dataset.src = s;
          x.onclick = () => this._dtMediaSource(id, s);
          src.appendChild(x);
        }
      }
      src.hidden = !list.length;
      src.querySelectorAll('button').forEach(x => x.classList.toggle('act', x.dataset.src === a.source));
    };
  }

  // ------------------------------------------------------------ vacuums
  _dtVacHas(st, bits) { return !!st && ((st.attributes.supported_features || 0) & bits) !== 0; }
  _dtVacLabel(st) {
    const key = 'vacuum_' + st.state;
    if (key in DEVICE_TEXT) return this._dtLabel(key, st);
    try { if (this._hass.formatEntityState) return this._hass.formatEntityState(st); } catch (e) { /* raw below */ }
    return st.state;
  }
  /** Battery %: the vacuum's attribute, else a battery sensor of the same device (newer integrations). */
  _dtVacBattery(id, st) {
    if (typeof st.attributes.battery_level === 'number') return st.attributes.battery_level;
    const h = this._hass, e = h.entities && h.entities[id];
    if (!e || !e.device_id) return null;
    this._dtVacBat = this._dtVacBat || {};
    let bid = this._dtVacBat[id];
    if (!bid || this._dtVacBatRef !== h.entities) {
      this._dtVacBatRef = h.entities;
      bid = Object.keys(h.entities).find(x => x.startsWith('sensor.') && h.entities[x].device_id === e.device_id
        && h.states[x] && h.states[x].attributes.device_class === 'battery');
      if (bid) this._dtVacBat[id] = bid;
    }
    const b = bid && h.states[bid], v = b ? parseFloat(b.state) : NaN;
    return Number.isFinite(v) ? v : null;
  }
  /** Start, or pause / stop while it cleans or goes back. */
  _dtVacMain(id) {
    const st = this._dtSt(id);
    if (!st) return;
    const e = { entity_id: id };
    if (st.state === 'cleaning' && this._dtVacHas(st, VF.PAUSE)) this._dtCmd('vacuum', 'pause', e, { state: 'paused' }, 15000);
    else if (st.state === 'cleaning' || st.state === 'returning') this._dtCmd('vacuum', 'stop', e, { state: 'idle' }, 15000);
    else this._dtCmd('vacuum', 'start', e, { state: 'cleaning' }, 15000);
  }
  _dtVacMainLook(st) {
    if (st.state === 'cleaning' && this._dtVacHas(st, VF.PAUSE)) return ['mdi:pause', 'pause'];
    if (st.state === 'cleaning' || st.state === 'returning') return ['mdi:stop', 'stop'];
    return ['mdi:play', 'start'];
  }

  _dtVacuumTile(id) {
    const cell = document.createElement('div');
    cell.className = 'wide';
    const el = document.createElement('div');
    el.className = 'ct vacuum';
    el.innerHTML = `<div class="ctr">
        <div class="cic"><ha-icon icon="mdi:robot-vacuum"></ha-icon></div>
        <div class="cmeta"><div class="cnm"></div><div class="cstt"></div></div>
        <ha-icon class="alert" icon="mdi:alert" hidden></ha-icon>
      </div>
      <div class="cb">
        <button data-a="main"><ha-icon icon="mdi:play"></ha-icon></button>
        <button data-a="home"><ha-icon icon="mdi:home-import-outline"></ha-icon></button>
      </div>`;
    cell.appendChild(el);
    const q = sel => el.querySelector(sel);
    const nm = q('.cnm'), stt = q('.cstt'), ic = q('.cic ha-icon'), alert = q('.alert'),
      bMain = q('[data-a=main]'), bHome = q('[data-a=home]');
    bHome.setAttribute('aria-label', this._dtT('return_home'));
    el.addEventListener('click', () => this.openDevicePopup(id));
    bMain.addEventListener('click', e => { e.stopPropagation(); this._dtPress(bMain); this._dtVacMain(id); });
    bHome.addEventListener('click', e => {
      e.stopPropagation(); this._dtPress(bHome);
      this._dtCmd('vacuum', 'return_to_base', { entity_id: id }, { state: 'returning' }, 15000);
    });
    const update = () => {
      const st = this._dtSt(id);
      if (!st) return;
      const active = st.state === 'cleaning' || st.state === 'returning';
      el.classList.toggle('on', active);
      nm.textContent = st.attributes.friendly_name || id;
      ic.setAttribute('icon', st.attributes.icon || 'mdi:robot-vacuum');
      const word = this._dtVacLabel(st), bat = this._dtVacBattery(id, st);
      stt.textContent = bat === null ? word : this._dtT('vacuum_battery', { state: word, pct: Math.round(bat) });
      const [icon, label] = this._dtVacMainLook(st);
      bMain.querySelector('ha-icon').setAttribute('icon', icon);
      bMain.setAttribute('aria-label', this._dtT(label));
      bMain.hidden = !this._dtVacHas(st, VF.START | VF.PAUSE | VF.STOP);
      bHome.hidden = !this._dtVacHas(st, VF.RETURN_HOME);
      bHome.disabled = st.state === 'docked';
      q('.cb').hidden = bMain.hidden && bHome.hidden;
      const ws = this._dtWarnFor([id]);
      alert.hidden = !ws.length; alert.title = ws.join(' · ');
    };
    return { cell, update };
  }

  /** The X20+ Vacuum Card when configured (vacuumCard) and installed; else state, battery, start / pause,
   *  base, locate and the suction power (fan_speed_list). */
  _dtVacuumPopup(id, card) {
    this._dtPopHeader(card, id);
    const b = document.createElement('div');
    b.className = 'cpb';
    card.appendChild(b);
    const vcfg = this.vacuumCard(id);
    if (vcfg && customElements.get(VACUUM_CARD)) {
      try {
        const vc = document.createElement(VACUUM_CARD);
        const { vacuum, ...opts } = vcfg;   // eslint-disable-line no-unused-vars
        vc.setConfig({ header: false, embedded: true, ...opts, entity: id });
        const box = document.createElement('div');
        box.className = 'vcard';
        box.appendChild(vc);
        b.appendChild(box);
        card.classList.add('wide');
        return () => { vc.hass = this._hass; };
      } catch (e) { console.warn('floorplan-3d-card: X20+ Vacuum Card config', e); b.innerHTML = ''; }
    }
    b.innerHTML = `<div class="cbig"><span class="v"></span><small></small></div>
      <div class="vbat"><ha-icon icon="mdi:battery"></ha-icon><span></span></div>
      <div class="cbtns">
        <button data-a="main"><ha-icon icon="mdi:play"></ha-icon><b></b></button>
        <button data-a="home"><ha-icon icon="mdi:home-import-outline"></ha-icon><b></b></button>
        <button data-a="locate"><ha-icon icon="mdi:map-marker-radius"></ha-icon><b></b></button>
      </div>
      <div class="cseg amber vfan"></div>`;
    const q = sel => b.querySelector(sel);
    const vv = q('.cbig .v'), sm = q('.cbig small'), bat = q('.vbat'), main = q('[data-a=main]'),
      home = q('[data-a=home]'), loc = q('[data-a=locate]'), fan = q('.vfan');
    home.querySelector('b').textContent = this._dtT('return_home');
    loc.querySelector('b').textContent = this._dtT('locate');
    main.onclick = () => this._dtVacMain(id);
    home.onclick = () => this._dtCmd('vacuum', 'return_to_base', { entity_id: id }, { state: 'returning' }, 15000);
    loc.onclick = () => this._dtSvc('vacuum', 'locate', { entity_id: id });
    let fanKey = null;
    return () => {
      const st = this._dtSt(id);
      if (!st) return;
      const a = st.attributes, level = this._dtVacBattery(id, st);
      vv.textContent = this._dtVacLabel(st);
      sm.textContent = a.status && a.status !== st.state ? String(a.status) : '';
      bat.hidden = level === null;
      if (level !== null) {
        bat.querySelector('span').textContent = `${Math.round(level)}%`;
        bat.querySelector('ha-icon').setAttribute('icon', level <= 15 ? 'mdi:battery-alert' : 'mdi:battery');
      }
      const [icon, label] = this._dtVacMainLook(st);
      main.querySelector('ha-icon').setAttribute('icon', icon);
      main.querySelector('b').textContent = this._dtT(label);
      main.hidden = !this._dtVacHas(st, VF.START | VF.PAUSE | VF.STOP);
      home.hidden = !this._dtVacHas(st, VF.RETURN_HOME);
      home.disabled = st.state === 'docked';
      loc.hidden = !this._dtVacHas(st, VF.LOCATE);
      const speeds = this._dtVacHas(st, VF.FAN_SPEED) && Array.isArray(a.fan_speed_list) ? a.fan_speed_list : [];
      const key = JSON.stringify(speeds);
      if (key !== fanKey) {
        fanKey = key;
        fan.innerHTML = '';
        for (const s of speeds) {
          const x = document.createElement('button');
          x.textContent = s; x.title = s; x.dataset.s = s;
          x.onclick = () => this._dtCmd('vacuum', 'set_fan_speed', { entity_id: id, fan_speed: s },
            { attributes: { fan_speed: s } }, 10000);
          fan.appendChild(x);
        }
        fan.setAttribute('aria-label', this._dtT('suction'));
      }
      fan.hidden = !speeds.length;
      fan.querySelectorAll('button').forEach(x => x.classList.toggle('act', x.dataset.s === a.fan_speed));
    };
  }
};
