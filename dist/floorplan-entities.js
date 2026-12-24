// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* Floorplan 3D Card — which entities belong to a room (pure: it only reads `hass`).
 *
 * One place for these rules, used by the card and by its visual editor: what the editor lists is what the card shows.
 */

/** The order of the domains in a room's list. */
export const DOMAIN_ORDER = ['light', 'climate', 'cover', 'fan', 'media_player', 'switch', 'vacuum', 'lock',
  'humidifier', 'water_heater', 'sensor', 'binary_sensor', 'camera', 'scene', 'script', 'button'];
/** Domains that never appear in the room panel. */
export const PANEL_SKIP = new Set(['automation', 'update', 'device_tracker', 'person', 'zone', 'event', 'tts', 'stt',
  'conversation', 'wake_word', 'assist_satellite', 'image', 'todo', 'calendar', 'notify', 'text', 'select', 'number']);
/** Room panel: environment sensors as chips, the rest as tiles grouped in these sections (the `sections` option). */
export const DEFAULT_SECTIONS = [
  { name: 'Lights', domains: ['light'] },
  { name: 'Covers', domains: ['cover'] },
  { name: 'Climate', domains: ['climate', 'fan', 'humidifier', 'water_heater'] },
  { name: 'Media', domains: ['media_player'] },
  { name: 'Vacuum', domains: ['vacuum'] },
  { name: 'Other', domains: ['switch', 'lock', 'camera', 'scene', 'script', 'button'] },
  { name: 'Sensors', domains: ['sensor', 'binary_sensor'] },
];
/** In the `lights` list of a room: "and the other lights of the area". */
export const AREA = 'area';

export const domainOf = id => id.split('.')[0];
/** Area of a registry entry: its own, else its device's (most entities inherit it from the device). */
export const entityArea = (ent, devices) =>
  (ent && (ent.area_id || (ent.device_id && devices[ent.device_id] ? devices[ent.device_id].area_id : null))) || null;

export function friendly(hass, id) {
  const s = hass.states[id];
  return (s && s.attributes && s.attributes.friendly_name) || id;
}

/** Entities of an area, in no order: without the hidden ones, the settings and diagnostics of the devices, and `exclude`.
 *  With or without a state: after a restart the states of slow integrations arrive later. */
export function areaIds(hass, area, exclude = new Set()) {
  if (!hass || !hass.entities || !area) return [];
  const devices = hass.devices || {}, out = [];
  for (const [id, ent] of Object.entries(hass.entities)) {
    if (exclude.has(id) || ent.hidden || ent.entity_category) continue;
    if (entityArea(ent, devices) === area) out.push(id);
  }
  return out;
}

/** By domain, then by name. */
export function sortIds(hass, ids) {
  const rank = id => { const i = DOMAIN_ORDER.indexOf(domainOf(id)); return i < 0 ? 99 : i; };
  return ids.sort((a, b) => rank(a) - rank(b) || friendly(hass, a).localeCompare(friendly(hass, b)));
}

/** The lights that make a room glow: the area's, or the `lights` list; `area` in the list stands for the area's. Those
 *  with a place of their own are left out: they make their own halo. */
export function glowLights(lights, placed, areaEntities) {
  const area = () => areaEntities.filter(id => id.startsWith('light.'));
  const list = !lights ? area() : lights.includes(AREA) ? [...new Set([...lights.filter(id => id !== AREA), ...area()])] : lights;
  return list.filter(id => !placed.has(id));
}
