// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* The home of the online demo: a made-up `hass` that answers the commands of the card like Home Assistant would.
 * Nothing leaves the page: no network, no real devices.
 */
const AREAS = { living_room: 'Living room', kitchen: 'Kitchen', hallway: 'Hall', bedroom: 'Bedroom', bathroom: 'Bathroom', closet: 'Closet', office: 'Office' };
const svg = inner => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${inner}</svg>`);
const ART = [
  svg('<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#0b1a33"/><stop offset="1" stop-color="#173a4a"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><path d="M0 48C25 30 45 62 100 34V52C60 70 30 44 0 66Z" fill="#3fe0a0" opacity=".55"/><path d="M0 60C30 46 55 70 100 50V60C55 78 30 56 0 72Z" fill="#7a5cff" opacity=".45"/><path d="M0 100V84L18 74 30 82 46 70 62 84 80 76 100 86V100Z" fill="#06101c"/>'),
  svg('<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#ffb36b"/><stop offset="1" stop-color="#b5446e"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="66" cy="40" r="13" fill="#fff0c8"/><path d="M0 70L24 46 44 66 66 40 100 74V100H0Z" fill="#54264f"/><path d="M0 84L30 66 60 84 82 72 100 82V100H0Z" fill="#2d1433"/>'),
  svg('<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#0a4b6e"/><stop offset="1" stop-color="#041a2b"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><path d="M20 58C34 40 58 40 72 56L86 44V72L72 60C58 76 34 76 20 58Z" fill="#ffc15e"/><circle cx="33" cy="54" r="2.6" fill="#04121d"/>')];
const FILMS = [['Northern Lights', 'Planet Earth'], ['The Long Ridge', 'Mountains'], ['Blue Water', 'Oceans']];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function fromHs([h, s]) { const f = n => { const k = (n + h / 60) % 6; return Math.round(255 * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1)))); }; return [f(5), f(3), f(1)]; }
function hueOf([r, g, b]) { const x = Math.max(r, g, b), d = x - Math.min(r, g, b); if (!d) return [0, 0]; const h = x === r ? ((g - b) / d) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4; return [Math.round((h * 60 + 360) % 360), Math.round(d / x * 100)]; }
function fromKelvin(k) { const t = k / 100, c = v => Math.round(clamp(v, 0, 255)); return t <= 66 ? [255, c(99.47 * Math.log(t) - 161.12), t <= 19 ? 0 : c(138.52 * Math.log(t - 10) - 305.04)] : [c(329.7 * (t - 60) ** -0.1332), c(288.12 * (t - 60) ** -0.0755), 255]; }

/** @returns {{ hass: object, onChange: function, evening: boolean, setEvening(on), setWeather(condition) }} */
export function fakeHome({ evening = false } = {}) {
  const st = (state, attributes = {}) => ({ state, attributes, last_changed: new Date().toISOString() });
  const color = { supported_color_modes: ['color_temp', 'hs'], min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500 };
  const states = {
    'light.living_room': st('off', { friendly_name: 'Ceiling light', brightness: 200, color_temp_kelvin: 3000, rgb_color: fromKelvin(3000), ...color }),
    'light.floor_lamp': st('off', { friendly_name: 'Floor lamp', brightness: 210, color_temp_kelvin: 2400, rgb_color: [255, 168, 88], ...color }),
    'light.tv_strip': st('off', { friendly_name: 'TV strip', brightness: 190, hs_color: [265, 70], rgb_color: fromHs([265, 70]), supported_color_modes: ['hs'], supported_features: 4, effect: 'off',
      effect_list: ['off', 'candle', 'fire', 'prism', 'sparkle', 'opal', 'glisten', 'underwater', 'cosmos', 'sunbeam', 'enchant'] }),
    'light.kitchen': st('on', { friendly_name: 'Kitchen light', brightness: 230, supported_color_modes: ['brightness'] }),
    'light.hall_strip': st('off', { friendly_name: 'Hall strip', brightness: 170, hs_color: [28, 45], rgb_color: [255, 196, 140], supported_color_modes: ['hs'] }),
    'light.bedroom': st('off', { friendly_name: 'Bedside lamp', brightness: 110, hs_color: [30, 60], rgb_color: fromHs([30, 60]), ...color }),
    'light.office': st('on', { friendly_name: 'Desk lamp', supported_color_modes: ['onoff'] }),
    'cover.living_room': st('open', { friendly_name: 'Living room shutter', current_position: 100, supported_features: 15 }),
    'cover.balcony': st('open', { friendly_name: 'Balcony shutter', current_position: 60, supported_features: 15 }),
    'cover.bedroom': st('closed', { friendly_name: 'Bedroom shutter', current_position: 0, supported_features: 15 }),
    'cover.office': st('open', { friendly_name: 'Office shutter', current_position: 30, supported_features: 15 }),
    'binary_sensor.kitchen_window': st('on', { friendly_name: 'Kitchen window', device_class: 'window' }),
    'binary_sensor.hall_motion': st('off', { friendly_name: 'Hall motion', device_class: 'motion' }),
    'sensor.living_temperature': st('21.4', { friendly_name: 'Temperature', device_class: 'temperature', unit_of_measurement: '°C' }),
    'sensor.living_humidity': st('48', { friendly_name: 'Humidity', device_class: 'humidity', unit_of_measurement: '%' }),
    'sensor.bedroom_temperature': st('19.8', { friendly_name: 'Temperature', device_class: 'temperature', unit_of_measurement: '°C' }),
    'sensor.office_temperature': st('22.6', { friendly_name: 'Temperature', device_class: 'temperature', unit_of_measurement: '°C' }),
    'climate.living_room': st('off', { friendly_name: 'Air conditioner', temperature: 24, current_temperature: 25.6, hvac_action: 'off', min_temp: 16, max_temp: 30, hvac_modes: ['off', 'auto', 'cool', 'dry', 'fan_only', 'heat'],
      fan_modes: ['auto', 'low', 'medium', 'high'], fan_mode: 'auto', swing_modes: ['off', 'vertical'], swing_mode: 'off', supported_features: 425 }),
    'climate.bedroom': st('off', { friendly_name: 'Bedroom heat pump', temperature: 21, current_temperature: 19.4, hvac_action: 'off', min_temp: 16, max_temp: 30, hvac_modes: ['off', 'heat', 'cool', 'dry', 'fan_only'], supported_features: 385 }),
    'media_player.tv': st('playing', { friendly_name: 'TV', device_class: 'tv', supported_features: 23997, media_title: FILMS[0][0], media_series_title: FILMS[0][1], source: 'Streaming',
      source_list: ['TV', 'HDMI 1', 'HDMI 2', 'Streaming'], volume_level: 0.24, is_volume_muted: false, entity_picture: ART[0] }),
    'media_player.office_speaker': st('paused', { friendly_name: 'Office speaker', device_class: 'speaker', supported_features: 16437, media_title: 'Morning Jazz', media_artist: 'Demo Trio', volume_level: 0.4 }),
    'vacuum.robot': st('docked', { friendly_name: 'Robot vacuum', battery_level: 92, fan_speed: 'standard', fan_speed_list: ['quiet', 'standard', 'strong', 'max'], supported_features: 12860 }),
    'switch.dishwasher': st('on', { friendly_name: 'Dishwasher' }),
    'switch.extractor_fan': st('off', { friendly_name: 'Extractor fan', icon: 'mdi:fan' }),
    'sensor.home_power': st('0', { friendly_name: 'Home power', device_class: 'power', unit_of_measurement: 'W' }),
    'sensor.climate_power': st('0', { friendly_name: 'Climate', device_class: 'power', unit_of_measurement: 'W' }),
    'sensor.dishwasher_power': st('0', { friendly_name: 'Dishwasher', device_class: 'power', unit_of_measurement: 'W' }),
    'todo.shopping': st('3', { friendly_name: 'Shopping list' }),
    'sun.sun': st('above_horizon', { elevation: 42, azimuth: 180, rising: false }),
    'weather.home': st('partlycloudy', { friendly_name: 'Home', temperature: 18, temperature_unit: '°C' }),
  };
  const where = { living_room: ['light.living_room', 'light.floor_lamp', 'light.tv_strip', 'cover.living_room', 'cover.balcony', 'climate.living_room', 'media_player.tv', 'sensor.living_temperature', 'sensor.living_humidity'],
    kitchen: ['light.kitchen', 'switch.dishwasher', 'binary_sensor.kitchen_window'], hallway: ['light.hall_strip', 'vacuum.robot', 'binary_sensor.hall_motion'],
    bedroom: ['light.bedroom', 'cover.bedroom', 'climate.bedroom', 'sensor.bedroom_temperature'], office: ['light.office', 'cover.office', 'media_player.office_speaker', 'sensor.office_temperature'], bathroom: ['switch.extractor_fan'] };
  const entities = Object.fromEntries(Object.keys(states).map(id => [id, { entity_id: id, area_id: null }]));
  for (const [area, ids] of Object.entries(where)) for (const id of ids) entities[id].area_id = area;
  let list = ['Milk', 'Bread', 'Coffee'].map((summary, i) => ({ uid: String(i + 1), summary, status: 'needs_action' })), film = 0;
  const moving = {}, ids = d => [d.entity_id].flat().filter(id => home.hass.states[id]);

  const home = { evening: false, onChange: null };
  const set = (id, state, attrs = {}, quiet = false) => {
    const s = home.hass.states[id]; home.hass = { ...home.hass, states: { ...home.hass.states, [id]: st(state ?? s.state, { ...s.attributes, ...attrs }) } };
    if (!quiet) power();
  };
  /** The meter follows what is on. */
  function power() {
    const S = home.hass.states, on = id => S[id].state === 'on', air = ['climate.living_room', 'climate.bedroom'].reduce((w, id) => w + (['cooling', 'heating', 'drying'].includes(S[id].attributes.hvac_action) ? 640 : S[id].state !== 'off' ? 60 : 0), 0);
    const dish = on('switch.dishwasher') ? 420 : 0, lights = Object.keys(S).filter(id => id.startsWith('light.') && on(id)).reduce((w, id) => w + 9 * (S[id].attributes.brightness || 255) / 255, 0);
    const all = 210 + air + dish + lights + (['off', 'standby'].includes(S['media_player.tv'].state) ? 0 : 95) + (on('switch.extractor_fan') ? 25 : 0) + (S['vacuum.robot'].state === 'docked' ? 0 : 40);
    set('sensor.climate_power', String(air), {}, true); set('sensor.dishwasher_power', String(dish), {}, true); set('sensor.home_power', String(Math.round(all)), {}, true);
    if (home.onChange) home.onChange(home.hass);
  }
  function climate(id, mode, attrs = {}) {
    const a = { ...home.hass.states[id].attributes, ...attrs }, d = a.temperature - a.current_temperature;
    const act = mode === 'off' ? 'off' : mode === 'dry' ? 'drying' : mode === 'fan_only' ? 'fan' : mode === 'heat' || (mode === 'auto' && d > 0) ? (d > 0 ? 'heating' : 'idle') : d < 0 ? 'cooling' : 'idle';
    set(id, mode, { ...attrs, hvac_action: act });
  }
  function shutter(id, to) {                       // it takes its time, as a real one
    clearInterval(moving[id]); if (to === null) { const p = home.hass.states[id].attributes.current_position; set(id, p ? 'open' : 'closed'); return; }
    moving[id] = setInterval(() => {
      const p = home.hass.states[id].attributes.current_position, n = p + clamp(to - p, -5, 5);
      if (n === to) clearInterval(moving[id]);
      set(id, n === to ? (n ? 'open' : 'closed') : to > p ? 'opening' : 'closing', { current_position: n });
    }, 110);
  }
  const DO = {
    light(service, d) {
      for (const id of ids(d)) {
        const s = home.hass.states[id]; if (service === 'turn_off' || (service === 'toggle' && s.state === 'on')) { set(id, 'off'); continue; }
        const a = {}; if (d.brightness_pct !== undefined) a.brightness = Math.round(d.brightness_pct * 2.55);
        if (d.color_temp_kelvin) Object.assign(a, { color_temp_kelvin: d.color_temp_kelvin, rgb_color: fromKelvin(d.color_temp_kelvin), hs_color: undefined });
        if (d.hs_color) Object.assign(a, { hs_color: d.hs_color, rgb_color: fromHs(d.hs_color) });
        if (d.rgb_color) Object.assign(a, { rgb_color: d.rgb_color, hs_color: hueOf(d.rgb_color) });
        if (d.effect) a.effect = d.effect; set(id, 'on', a);
      }
    },
    cover(service, d) { for (const id of ids(d)) shutter(id, { open_cover: 100, close_cover: 0, stop_cover: null, set_cover_position: d.position }[service] ?? null); },
    climate(service, d) {
      for (const id of ids(d)) {
        const s = home.hass.states[id]; if (service === 'turn_off') climate(id, 'off'); else if (service === 'turn_on') climate(id, id === 'climate.bedroom' ? 'heat' : 'cool');
        else if (service === 'set_hvac_mode') climate(id, d.hvac_mode); else if (service === 'set_temperature') climate(id, d.hvac_mode || s.state, { temperature: d.temperature });
        else if (service === 'set_fan_mode') set(id, null, { fan_mode: d.fan_mode }); else if (service === 'set_swing_mode') set(id, null, { swing_mode: d.swing_mode });
      }
    },
    switch(service, d) { for (const id of ids(d)) set(id, service === 'turn_on' || (service === 'toggle' && home.hass.states[id].state !== 'on') ? 'on' : 'off'); },
    media_player(service, d) {
      for (const id of ids(d)) {
        const s = home.hass.states[id], a = s.attributes, tv = id === 'media_player.tv';
        if (service === 'turn_off') set(id, 'off'); else if (service === 'turn_on') set(id, 'playing');
        else if (service === 'media_play_pause') set(id, s.state === 'playing' ? 'paused' : 'playing');
        else if (service === 'volume_set') set(id, null, { volume_level: d.volume_level }); else if (service === 'volume_mute') set(id, null, { is_volume_muted: d.is_volume_muted });
        else if (service === 'volume_up' || service === 'volume_down') set(id, null, { volume_level: clamp(a.volume_level + (service === 'volume_up' ? 0.04 : -0.04), 0, 1) });
        else if (service === 'select_source') set(id, null, { source: d.source });
        else if (tv && /^media_(next|previous)_track$/.test(service)) { film = (film + (service.includes('next') ? 1 : 2)) % 3; set(id, 'playing', { media_title: FILMS[film][0], media_series_title: FILMS[film][1], entity_picture: ART[film] }); }
      }
    },
    vacuum(service, d) {
      for (const id of ids(d)) {
        clearTimeout(moving[id]); if (service === 'start') set(id, 'cleaning'); else if (service === 'pause') set(id, 'paused'); else if (service === 'stop') set(id, 'idle');
        else if (service === 'return_to_base') { set(id, 'returning'); moving[id] = setTimeout(() => set(id, 'docked'), 4000); } else if (service === 'set_fan_speed') set(id, null, { fan_speed: d.fan_speed });
      }
    },
    todo(service, d) {
      if (service === 'add_item') list = [...list, { uid: String(Date.now()), summary: String(d.item), status: 'needs_action' }];
      if (service === 'remove_item') list = list.filter(i => ![d.item].flat().some(x => x === i.uid || x === i.summary));
      set('todo.shopping', String(list.length));
    },
  };

  home.hass = {
    states, entities, devices: {}, areas: Object.fromEntries(Object.entries(AREAS).map(([id, name]) => [id, { area_id: id, name }])),
    themes: { darkMode: true }, locale: { language: 'en', time_format: '24' }, language: 'en',
    formatEntityState(s) { const u = s.attributes.unit_of_measurement; if (u) return `${s.state} ${u}`; const t = s.state.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); },
    /** Answers a little later, as a device would. */
    callService: (domain, service, data = {}) => new Promise(ok => setTimeout(() => { if (DO[domain]) DO[domain](service, data); ok(); }, 90)),
    connection: {
      async sendMessagePromise(m) {
        if (m.type === 'todo/item/list') return { items: list };
        if (m.type !== 'history/history_during_period') return {};
        const t0 = Date.parse(m.start_time) / 1000, t1 = Date.parse(m.end_time) / 1000;
        return Object.fromEntries(m.entity_ids.map(id => [id, Array.from({ length: 90 }, (_, i) => { const t = t0 + (t1 - t0) * i / 89;
          return { s: String(Math.round(520 + 330 * Math.sin(t / 2400) + (i % 17 === 0 ? 1100 : 0) + 110 * Math.sin(t / 300))), lu: t }; })]));
      },
      subscribeMessage(cb, m) {
        if (m.type === 'weather/subscribe_forecast' && m.forecast_type === 'hourly') setTimeout(() => cb({ forecast: Array.from({ length: 24 }, (_, i) => ({ datetime: new Date(Date.now() + (i + 1) * 3600e3).toISOString(),
          temperature: Math.round(17 + 4 * Math.sin(i / 4)), condition: i < 6 ? 'partlycloudy' : i < 14 ? 'cloudy' : 'rainy' })) }), 50);
        return Promise.resolve(() => {});
      },
    },
  };
  home.setWeather = c => set('weather.home', c, { temperature: { snowy: -1, rainy: 12, 'lightning-rainy': 15, fog: 8, sunny: 24 }[c] ?? 18 });
  /** Evening: the sun is down and somebody is home. */
  home.setEvening = on => {
    home.evening = on; set('sun.sun', on ? 'below_horizon' : 'above_horizon', on ? { elevation: -14, azimuth: 280 } : { elevation: 42, azimuth: 180 }, true);
    for (const id of ['light.floor_lamp', 'light.tv_strip', 'light.hall_strip', 'light.bedroom']) set(id, on ? 'on' : 'off', {}, true);
    climate('climate.bedroom', on ? 'heat' : 'off');
  };
  power(); if (evening) home.setEvening(true);
  return home;
}
