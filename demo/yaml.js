// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright © 2026 xT4nk — Floorplan 3D Card, https://github.com/xT4nk/HA-floorplan-3D-card (see LICENSE)
/* The plan drawn on the demo page as YAML to paste in Home Assistant: only the shape of the home, because the entities and the
 * areas of the demo do not exist in yours. */
const text = v => (typeof v === 'string' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map(text).join(', ')}]` : v && typeof v === 'object' ? `{ ${Object.entries(v).map(([k, x]) => `${k}: ${text(x)}`).join(', ')} }` : String(v));
const ENTITIES = ['area', 'entities', 'exclude_entities', 'lights', 'climate', 'temperature', 'humidity', 'cover', 'contact'];
export function planToYaml(config) {
  const row = o => `  - ${text(Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && !ENTITIES.includes(k))))}`;
  return ['type: custom:floorplan-3d-card', '# drawn on the demo page: now choose the area of each room in the visual editor', 'rooms:', ...config.rooms.map(row),
    ...((config.openings || []).length ? ['openings:', ...config.openings.map(row)] : []), ''].join('\n');
}
