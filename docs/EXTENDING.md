# Extending Floorplan 3D Card

The card is three layers, each usable on its own:

| Module | What it does | Depends on |
|---|---|---|
| `floorplan-geometry.js` | Validates the config, derives walls from rooms, places openings. Pure functions. | nothing |
| `floorplan-scene.js` | `FloorplanScene`: Three.js scene, camera, picking, focus/ghosts, overlays. Knows nothing about Home Assistant. | Three.js |
| `floorplan-devices.js` | `DeviceTiles` mixin: tiles and popups of lights, covers, climate and switches, optimistic state, warnings. Knows nothing about the 3D view. | nothing |
| `floorplan-entities.js` | Which entities belong to a room, in which order and section. Pure functions. | nothing |
| `floorplan-editor.js`, `floorplan-editor-model.js`, `floorplan-editor-picture.js` | The visual editor: the page, the plan being edited (pure), the picture to trace. Loaded only from *Edit card*. | geometry, scene, entities |
| `floorplan-3d-card.js` | `Floorplan3DCard`: the Lovelace element. Reads `hass`, feeds the scene, renders the panel. | the three above |

## Your own card on top of it
Take the class, subclass it, override the hooks you need, register a new element name. The plan stays in
YAML (or in your own file), the engine stays untouched.

Get the class from the registry instead of importing it by path: HACS loads the card with a `?hacstag=…`
URL that changes with every update, and importing another URL would load a second copy (or an old one from
the cache). Everything an extension needs hangs on the class: `THREE`, `FloorplanScene`, `normalizeConfig`,
`buildPlan`, `VERSION`, `DeviceTiles`, `DEVICE_CSS`, `DEVICE_TEXT`.

```js
// /config/www/my-home-card.js — add it as a resource (JavaScript module) next to the HACS one
await customElements.whenDefined('floorplan-3d-card');
const Floorplan3DCard = customElements.get('floorplan-3d-card');
const { THREE } = Floorplan3DCard;

class MyHomeCard extends Floorplan3DCard {
  // the panel: your own tile for some entities, the default tile card for the others
  createPanelTile(id, room) {
    if (!id.startsWith('light.')) return null;                     // null = default tile, false = leave it out
    const tile = document.createElement('div');
    tile.className = 'wide';                                       // full width of the 2-column grid
    tile.onclick = () => this.openMoreInfo(id);
    Object.defineProperty(tile, 'hass', { set: hass => {         // called on every hass update
      tile.textContent = `${hass.states[id].attributes.friendly_name}: ${hass.formatEntityState(hass.states[id])}`;
    } });
    return tile;
  }

  // something above the sections of one room
  renderPanelTop(room) {
    if (room.id !== 'kitchen') return [];
    const note = document.createElement('div');
    note.className = 'sec';
    note.textContent = 'Oven, dishwasher…';
    return [note];
  }

  // tap on a window: your own popup
  onOpeningTap(opening) {
    if (opening.cover) this.openMoreInfo(opening.cover);
  }

  // glow and label: your own rules
  getRoomState(room) {
    const st = super.getRoomState(room);
    if (room.id === 'bathroom' && this.hass.states['fan.bathroom']?.state === 'on') st.sub = 'Fan on';
    return st;
  }

  // objects in the scene (plan coordinates in cm: x → x, plan y → z, height → y)
  onSceneReady(scene) {
    const sofa = new THREE.Mesh(new THREE.BoxGeometry(200, 40, 90),
      new THREE.MeshStandardMaterial({ color: 0x556070 }));
    sofa.position.set(250, 30, 330);
    scene.addToRoom('living', sofa);      // fades with the room when another room is focused
  }

  // chips, badges, anything over the 3D view
  onHassUpdate(hass) {
    if (!this._chip) { this._chip = document.createElement('div'); this.overlay.appendChild(this._chip); }
    this._chip.textContent = `${hass.states['sensor.power']?.state ?? '–'} W`;
  }

  extraStyles() { return '#overlay div{position:absolute;right:60px;top:14px;color:#ffb35c}'; }

  // keep the plan clear of your own column on the right while no room is open
  getViewInset(roomId) { return roomId ? super.getViewInset(roomId) : { right: 320 }; }
}
customElements.define('my-home-card', MyHomeCard);
```

## Hooks
| Method | Default | Notes |
|---|---|---|
| `roomName(room)` | `name`, else the area name, else `id` | |
| `getRoomEntities(room)` | entities of the area (or `entities:`), sorted by domain | used by the default panel |
| `getRoomState(room)` | `{ glow: {intensity, color}, sub: "21.4° · 48%" }` | called on every `hass` update: keep it cheap. The glow leaves out the lights that have a place |
| `getLightSpotState(id)` | on: `{ intensity: brightness 0..1, color: rgb_color }`; off: `{ intensity: 0 }` | for the lights with a place (`lights: [{ entity, at }]`) |
| `getClimateState(id)` | from `hvac_action`, else the mode: `{ mode: 'cool'\|'heat'\|'dry'\|'fan', active, label: '22°' }`; `null` when off | the air of a climate unit; `active: false` = a faint tint, no waves |
| `renderRoomPanel(room, list)` | chips, `renderPanelTop()`, then the sections of the `sections` option with `createPanelTile()` or native tile cards | override only to replace the whole panel; may be `async`; check `this._room === room.id` after awaits |
| `isPanelChip(id)` | temperature, humidity, illuminance sensors; motion, occupancy, door, window, moisture | chips row at the top of the panel instead of a section |
| `renderPanelTop(room)` | `[]` | elements above the sections; called first on every render. A `.grid` element is animated tile by tile |
| `createPanelTile(id, room)` | the card's tile (`createDeviceTile`) for lights, covers, climate, switches, media players and vacuums, `null` for the rest; `null` for all with `tiles: native` | an element for this entity, `null` for the native tile card, `false` to leave it out |
| `getText(key)` | English | texts of the card: `no_entities`, `no_area`, `all_lights` and the device words in `DEVICE_TEXT` (`null` there = the state as Home Assistant shows it, translated). Placeholders: `{state}`, `{pct}`, `{t}`. Section names come from the `sections` option |
| `deviceGroup(id)` | from `light_groups` | `{ name, icon, entities }` shown and driven as one light, or `null` |
| `vacuumCard(id)` | from `vacuum_cards` | the X20+ Vacuum Card config of a vacuum (`{ …its options }`), or `null`. With a config and the card installed, the vacuum's popup shows that card |
| `mediaRemote(id)` | from `media_remotes` | the [TV Remote Card](https://github.com/xT4nk/HA-TV-Remote-Card) config of a media player (`{ remote, …its options }`), or `null`. With a config and the card installed, the media popup gets a Remote tab |
| `onDeviceTap(id)` | the device popup (more-info with `tiles: native`) | a tap on a lamp with a place or on the badge of a climate unit |
| `onOpeningTap(opening)` | the popup of `cover` (more-info with `tiles: native`), else more-info of `contact` | `opening` has `id, type, name, cover, contact, rooms, center…` |
| `getActiveInfo(id, state, listed)` | climate on, vacuum cleaning or returning, media playing, cover moving; an entity of the `active` option also when on or running (`on`, `run`, `running`…) | `{ name, sub, sev }` for a chip in the overview (`sev`: `null`, `'warn'` or `'alert'` colours the dot), or `null`. `listed` = the entity is in `active`. Called for the entities of the plan's areas and those in `active` |
| `getRoomMeta(room, state)` | `"16.6 m² · 21.4° · 48%"` | second line of the panel header; `''` hides it |
| `getViewInset(roomId)` | the panel: `{left}`, or `{bottom}` on narrow cards; in the overview `{right}` for the overview column when it shows, else `null` | `{left, right, top, bottom}` in px covered over the 3D view; the plan is framed in the rest. Call `refreshInset()` when your overlays change size |
| `getTheme()` | from the `theme` option (`auto`, `sun`, `dark`, `light`) | return `'dark'` or `'light'`; called on every `hass` update |
| `onSceneReady(scene)` | — | once per config; `scene.addToRoom(roomId, object3D)` |
| `onHassUpdate(hass)` | — | after the scene has been updated |
| `extraStyles()` | `''` | CSS added to the shadow root |

Panel elements returned by the hooks get the current `hass` right away and on every update when they have a
`hass` setter. Classes ready to use inside the panel: `sec` (section header), `grid` (two columns, one on
narrow cards), `wide` (full width in a grid), `chip`, `row`, `empty`.

Helpers: `selectRoom(id | null)` (a `part_of` room opens its parent), `openMoreInfo(entityId)`,
`areaEntities(room)` (entity ids of the room's area, cached), `refreshInset()`, `refreshPanel()` (push `hass`
to the panel elements again, after a local change), `isMobile`,
`createDeviceTile(id)` (the card's tile for a light, cover, climate, switch, media player or vacuum, `null` for other domains), `openDevicePopup(id)`,
`closeDevicePopup()`, `refreshDevices()`,
`this.overlay` (layer over the canvas), `this.hass`. Event: `floorplan-room-changed` (`detail.room`).

Names starting with `_` are internal and may change in any release; mixins can use them for their own
fields without clashing with the hooks above.

`room` objects are the normalized rooms: `id, name, area, poly, bbox, labelAt, floor, entities, exclude,
lights, temperature, humidity, walls, railing, part_of, disabled, raw` (`raw` is the YAML as written, so you
can add your own keys to it).

### Overview column and your own overlays
The overview column (`power`, `todo`, the chips of the devices at work) is drawn only when it has something to
show. A card with its own column should set `active: false` and leave out `power` and `todo`, so nothing of the
card's column appears. The column's internals are named `_ov…` (methods and fields), `fp-…` (ids) and `fpo-…`
(classes): keep your own names out of these, so a subclass never replaces or styles them by accident.

## Device tiles in another card
`DeviceTiles` works without the 3D view. The host needs `this._hass`, a shadow root with an element
`#fpPop` (class `cpop`) for the popups and `DEVICE_CSS` in its styles, and calls `this._dtHass()` at the start
of `set hass`, then pushes `hass` to its tiles and calls `this._dtUpdatePopup()`:

```js
const { DeviceTiles, DEVICE_CSS } = customElements.get('floorplan-3d-card');
class MyTiles extends DeviceTiles(HTMLElement) {
  set hass(h) { this._hass = h; this._dtHass(); if (this._tile) this._tile.hass = h; this._dtUpdatePopup(); }
  setConfig(c) {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' }).innerHTML = `<style>${DEVICE_CSS}
      :host{--fp-txt:#e8e4dc;--fp-dim:#9aa3ad;--fp-accent:#ffb35c;--fp-line:rgba(255,255,255,.08)}</style>
      <div id="fpPop" class="cpop"></div>`;
    this._tile = this.createDeviceTile(c.entity);
    this.shadowRoot.appendChild(this._tile);
  }
}
customElements.define('my-tiles', MyTiles);
```

## Scene API (`FloorplanScene`)
`setRoomGlow(id, 0..1, [r,g,b])`, `setRoomSubLabel(id, text)`, `setRoomName(id, text)`,
`setShutter(openingId, closed 0..1)`, `setOpenAlert(openingId, bool)`,
`setLightSpot(key, { rooms, a, b, radius, height }, 0..1, [r,g,b])`,
`setClimate(key, { rooms, a, radius, height }, { mode, active, label } | null)` (built on the first call for a key), `focusRoom(id | null)`, `resetView()`,
`setTheme('dark' | 'light')`, `setAutoRotate(bool)`, `setInset({left, right, top, bottom} | null)`,
`addToRoom(id, object3D)`, `invalidate()` (draw one
frame after you changed something yourself), `scene`, `camera`, `world` (Three.js objects).

Draw on demand: after changing objects directly, call `scene.invalidate()`; nothing is redrawn otherwise.
