# Floorplan 3D Card

Your home in 3D, as a [Home Assistant](https://www.home-assistant.io/) Lovelace card. Draw the rooms, the doors and the
windows in the visual editor, over a photo of your plan if you have one, or write them in a few lines of YAML; the walls
are built for you.

**[Try the live demo](https://xt4nk.github.io/HA-floorplan-3D-card/demo/)**: a made-up home you can tap, or draw yours there and copy the YAML.
Nothing is sent anywhere.

![The card: evening, the colour of an LED strip, a shutter closing, rain and snow](docs/demo-card.webp)

- **Live**: lights glow in their room (colour and brightness), or as a halo around the lamp or along the LED
  strip when you give them a place; air conditioners tint the air from the unit, with waves while they work
  (blue cooling, red heating, teal drying, grey fan); roller shutters follow the covers, open windows turn
  amber, each room shows its temperature and humidity.
- **Tap a room**: the camera flies in, the other rooms fade out, and a side panel shows that room's Home
  Assistant **area**: temperature, humidity and motion as chips, the rest as native tile cards grouped in
  sections (Lights, Covers, Climate…), with one switch for all the lights of the room.
- **Tiles and popups of its own** for lights, covers, climate, switches, media players and vacuums: brightness bar,
  colour, colour temperature and effects, shutter drawn in the popup and dragged to a position, a dial for the target
  temperature with modes, fan, swing and filter hours, now playing with artwork, volume and sources (and the
  [TV Remote Card](https://github.com/xT4nk/HA-TV-Remote-Card) in a tab, when installed), start / pause / base
  and suction for vacuums (with the X20+ Vacuum Card for the Xiaomi X20+, when installed), warnings for low
  battery or unavailable devices.
  The tile answers the tap at once, even when the device reports back late. Other domains use Home Assistant's
  tile cards (more coming).
- **Tap a window**: the popup of its cover (or more-info of its contact sensor).
- Drag to rotate, pinch or scroll to zoom, two fingers or right-drag to pan.
- Light on resources: frames are drawn only when something changes (no render loop), auto-rotation is off
  by default, nothing is drawn while the dashboard is in the background.
- No build step, no external requests: Three.js is bundled.


![Overview](docs/screenshot.png)
![Evening — a floor lamp and an LED strip with their halo, air conditioners cooling and heating](docs/screenshot-evening.png)
![Visual editor — the plan to draw on, with the 3D view beside](docs/screenshot-editor.png)
![Room](docs/screenshot-room.png)
![Light popup](docs/screenshot-light.png)
![Shutter popup](docs/screenshot-cover.png)
![Climate popup](docs/screenshot-climate.png)
![Media popup — the Glass TV Remote Card in the TV's popup](docs/screenshot-media.png)
![Vacuum popup — the X20+ Vacuum Card in the robot's popup](docs/screenshot-vacuum.png)

## Installation
**HACS** (recommended): open HACS (on Home Assistant 2026.11 and later, the *Marketplace*), search for
*Floorplan 3D Card*, install it, then reload the browser. Or open it in HACS directly:

[![Open in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=xT4nk&repository=HA-floorplan-3D-card&category=plugin)

**HACS, custom repository** (if the search does not find it): HACS → ⋮ → *Custom repositories* →
this repository's URL, type *Dashboard* → install *Floorplan 3D Card* → reload the browser.

**Manual**: copy the whole `dist/` folder to `/config/www/floorplan-3d-card/`, then
*Settings → Dashboards → ⋮ → Resources → Add*: URL `/local/floorplan-3d-card/floorplan-3d-card.js`,
type *JavaScript module*. The other files in `dist/` are loaded from the same folder.

Add the card from the card picker (*Floorplan 3D Card*): it starts with a demo apartment that you then
replace with yours, in the [visual editor](#the-visual-editor) or [in YAML](#drawing-your-home-in-yaml). Tip: a view of type **Panel** with `height: calc(100vh - 56px)` gives a full-screen plan.

## The visual editor
![Drawing a home over a photo of its plan](docs/demo-editor.webp)

*Edit card* → **Draw your home** opens a full-screen page with the plan on one side and the 3D view on the other. It works
with a mouse, with fingers and with the keyboard.

1. **A picture to trace** (optional): *Picture to trace* → choose a photo or a scan of your plan, taken straight from above
   (for a PDF, a screenshot of the page). Draw a line along a wall you know the length of and type it in centimetres: the
   picture takes the right size, and is straightened when it is a little tilted. The picture stays in your browser: it is not
   sent anywhere and it does not go in the card.
2. **Rooms**: *Room*, then drag a rectangle along the middle of the walls. Next to another room it snaps to its walls, and
   the wall between them is one: moving it moves both. For an L shape, tap a wall → *Split the wall* and drag one half.
3. **Doors and windows**: *Door* or *Window*, then tap a wall. Drag it along the wall, or type its width and its distance
   from the corners. A window can follow a shutter and an open/closed sensor.
4. **Devices**: choose the Home Assistant area of each room and its devices appear by themselves. *Devices* hides the ones
   you do not want and gives lamps, LED strips and climate units their place.

Sizes are the ones you measure **inside** the room, from wall to wall. *Done* gives the plan back to the card; what the
editor does not touch (weather, power, sections…) stays as you wrote it.

## Drawing your home in YAML
Measure in **centimetres**. Pick an origin (for example the top-left inside corner of the home):
**x grows to the right, y grows down**, like on a paper plan.

```yaml
type: custom:floorplan-3d-card
rooms:
  - id: living
    area: living_room            # Home Assistant area id → panel entities, lights, temperature
    rect: [0, 0, 520, 420]       # x, y, width, depth
  - id: kitchen
    area: kitchen
    rect: [520, 0, 300, 260]
    floor: tile
  - id: hall
    area: hallway
    points: [[520, 260], [820, 260], [820, 420], [520, 420]]   # any polygon (L shapes, angled walls)
openings:
  - { type: opening, from: [520, 40], to: [520, 220] }          # open kitchen: no wall there
  - { type: door, at: [520, 340], width: 90 }                     # a point on the wall + width
  - { type: window, at: [260, 0], width: 200, cover: cover.living_room }
```

A complete example is in [`examples/demo.yaml`](examples/demo.yaml).

How walls are made: every room edge becomes a wall; where two rooms touch, the shared edge becomes
**one** wall that belongs to both. Doors, windows and openings are cut out of the wall they sit on
(the opening's point must be on a room edge, within a wall thickness). Rooms must not overlap.
The edges are the **middle of the walls**: a room 400 cm wide inside, with walls of 12 cm, is 412 cm wide in YAML. (The visual
editor does this for you.)

### Card options
| Option | Default | Description |
|---|---|---|
| `rooms` | — | List of rooms (required), see below |
| `openings` | `[]` | Doors, windows, open passages |
| `height` | `480px` | Card height (any CSS length: `70vh`, `calc(100vh - 56px)`) |
| `theme` | `auto` | `auto` follows Home Assistant's dark mode, `sun` is dark after sunset (`sun.sun`), or `dark` / `light` |
| `auto_rotate` | `false` | Slow rotation of the overview; pauses for 45 s after you touch it |
| `labels` | `true` | Room names and temperatures floating over the rooms |
| `wall_thickness` | `12` | cm |
| `wall_height` | `130` | Visual height of the walls (they are cut away so you can see inside) |
| `floor_height` | `10` | Visual thickness of the floor |
| `sill` | `45` | Default window sill, on the `wall_height` scale |
| `door_width` / `window_width` | `80` / `120` | Defaults when `width` is omitted |
| `tiles` | `custom` | `custom`: the card's tiles and popups where it has them; `native`: Home Assistant's tile cards and more-info |
| `light_groups` | — | Lights shown and driven as one tile: `- { name: TV lamps, icon: mdi:lamps, entities: [light.a, light.b] }` |
| `vacuum_cards` | — | The popup of a vacuum shows the X20+ Vacuum Card (install it first) instead of the generic controls: `- { vacuum: vacuum.robot, house_area: 63 }` plus any option of that card |
| `media_remotes` | — | A Remote tab in the popup of a TV, with the [TV Remote Card](https://github.com/xT4nk/HA-TV-Remote-Card) in it (install it first): `- { media_player: media_player.tv, remote: remote.tv }` plus any option of that card (`keys`, `send`, `shortcuts`…). Without it the popup shows the media controls only. When the player cannot switch on by itself, the power button uses this remote (also without that card installed) |
| `sections` | Lights, Covers, Climate, Media, Vacuum, Other, Sensors | Sections of the room panel: `- { name: Luci, domains: [light] }`. Rename them, reorder them, merge domains; entities of a domain in no section are not shown |
| `weather` | — | A weather entity (`weather.home`): the sky behind the plan follows it and the sun, and the temperature with the next 24 hours shows in the corner of the overview |
| `sky` | `animated` | With `weather`: `animated`, `static` (the right sky, nothing moves) or `off` (the card's plain background) |
| `weather_info` | `true` | `false` keeps the sky and hides the temperature and the hours |
| `indoor` | — | `{ temperature: sensor.…, humidity: sensor.… }`: the values inside the home, next to the outside ones |
| `power` | — | `{ entity: sensor.…, max: 3000, warn: 0.8, devices: [sensor.…], switch: input_boolean.… }`: the home's power in the overview (W or kW), with a limit in W, a graph and a breakdown. See [Overview](#overview) |
| `todo` | — | `{ entity: todo.shopping }`: the shopping list in the overview |
| `active` | automatic | Chips for the devices at work in the plan's areas. A list of entities adds them, shown while on or running (`[switch.boiler, sensor.oven_operation_state]`); `false` hides the chips |

### Room options
| Option | Description |
|---|---|
| `id` | Unique id (defaults to `area`) |
| `rect` **or** `points` | `[x, y, width, depth]` or a polygon `[[x, y], …]` |
| `area` | Home Assistant area id: its entities fill the panel, its lights make the glow, its temperature/humidity sensors make the label |
| `name` | Label (defaults to the area name) |
| `floor` | `wood`, `wood2`, `tile`, `carpet`, `concrete`, `stone`, `dark` or a colour `'#a08060'` |
| `entities` | Explicit panel list (replaces the area's) |
| `exclude_entities` | Entities of the area to leave out |
| `lights` | Lights that make the glow (default: the area's lights). An item `{ entity, at: [x, y] }` (a lamp) or `{ entity, from: [x, y], to: [x, y] }` (an LED strip) lights a halo around that place instead, with optional `radius` (cm of light, default 220 for a lamp, 130 for a strip, at full brightness: dimmer is smaller) and `height` (cm over the floor, where the lamp is drawn). The word `area` in the list stands for all the other lights of the area. See [Lights and climate](#lights-and-climate) |
| `climate` | Air conditioners and heat pumps of the room. Default: the area's `climate.*` entities, with the air coming from the middle of the room. A list of `{ entity, at: [x, y], spread: [room ids], reach, height }` puts the unit where it is and lets the air into the rooms it reaches (`reach`: cm, default most of the way to the farthest corner); `false` shows none |
| `temperature` / `humidity` | Sensors for the label; `false` shows none. Default: the sensors chosen for the area in Home Assistant (*Settings → Areas*), else the area's first ones |
| `walls: false` | No walls (balcony, terrace, open space shown as a floor) |
| `railing: true` | With `walls: false`: a railing on the edges that do not touch another room |
| `part_of` | Id of another room this one belongs to (a balcony of the living room): a tap opens that room, and this one stays visible with it |
| `label: [x, y]` | Where to put the label, if the automatic spot is not good |
| `disabled: true` | Not clickable |

### Opening options
| Option | Description |
|---|---|
| `type` | `door` (default), `window`, `opening` (a gap with no door, e.g. open kitchen) |
| `at` + `width` **or** `from` + `to` | Centre point on the wall and width, or the two ends |
| `sill` | Windows only: height of the sill on the `wall_height` scale; `0` for a French window |
| `cover` | Cover entity: roller shutter drawn outside, follows `current_position`; tap = the cover's popup (more-info with `tiles: native`) |
| `contact` | Binary sensor: glass turns amber when open |
| `shutter: false` | Hide the roller shutter of a window that has a cover |
| `name` | Label used by extensions |

### Lights and climate
A light with a place lights the floor around it, clipped at the walls of its room; the colour and the brightness
are the bulb's. Lights without a place light the whole room, as before: give a place to a floor lamp or an LED
strip, not to a ceiling light.

An air conditioner tints the air from where the unit is: a stronger colour near it that fades across the room.
While it works, waves move out of it; when it has reached the target (`hvac_action: idle`), only a faint tint
stays. A badge over the unit shows the mode and the target temperature. Off: nothing.

```yaml
rooms:
  - id: living
    area: living_room
    rect: [0, 300, 457, 364]
    lights:
      - entity: light.floor_lamp        # a lamp in a corner
        at: [24, 324]
      - entity: light.tv_strip          # a short LED strip on the wall
        from: [28, 656]
        to: [56, 656]
        height: 45
      - area                            # the other lights of the area: no place, the whole room glows
    climate:
      - entity: climate.living_room     # the unit is over the hall door, and blows into the hall and the kitchen
        at: [595, 338]
        spread: [hall, kitchen]
```
With `prefers-reduced-motion` the waves stay still. The waves need about 25 frames a second while a unit
works; the rest of the time the card draws only when something changes.

### Weather sky

```yaml
weather: weather.home
indoor: { temperature: sensor.living_room_temperature, humidity: sensor.living_room_humidity }
```

The sky has the colours of the moment from `sun.sun` (day, golden hour, twilight, night; the sun glow on the
left in the morning, on the right in the afternoon) and the weather on top: clouds, fog, rain, snow, hail,
lightning. Only the falling drops and flakes use a small canvas; the rest is CSS, and nothing moves while the
card is hidden or with `sky: static`. In the overview the corner shows the temperature, today's high and low,
the `indoor` values and the next 24 hours (swipe the row); it steps aside when a room is open. If the weather
entity is unavailable the sky of the sun stays, without the numbers.

### Overview

```yaml
power:
  entity: sensor.home_power          # the meter, in W or kW
  max: 3000                          # the contract limit, in W (default 3000)
  warn: 0.8                          # amber from 80% (red from 90%)
  devices: [sensor.oven_power, sensor.washer_power]   # optional breakdown
  switch: input_boolean.load_shedding                 # optional toggle in the open card
todo: { entity: todo.shopping }
active: [switch.boiler]              # optional extras; the climate, vacuums, media and covers at work come by themselves
```

A column on the right of the overview: the **power** card (tap it for the graph of the last hour, 12 or 24 hours,
the peak and the average, and the breakdown of `devices`, with *Rest* for the part they do not cover), the
**shopping list** (tap it to add or remove items) and a **chip for each device at work** (tap it for its popup).
The » button hides the column and the plan takes the space; the choice is remembered on the device. If the meter is
unavailable the card shows the sum of `devices`, marked *meter offline*. Nothing here polls: the graph asks
Home Assistant's history once when opened.

## Preview without Home Assistant
```bash
python3 -m http.server      # from the repo root
# open http://localhost:8000/examples/preview.html  (also ?room=living, ?theme=light, ?rotate=1)
# the visual editor: http://localhost:8000/examples/editor.html
# the online demo: http://localhost:8000/demo/
```
A fake Home Assistant feeds the demo apartment; the buttons flip lights, shutters and sensors.

## Roadmap
What is done and what comes next: [ROADMAP.md](ROADMAP.md). Changes of each version: [CHANGELOG.md](CHANGELOG.md).

## Extending
The card is a class you can extend: your own panel, popups, objects in the scene, extra overlays.
See [docs/EXTENDING.md](docs/EXTENDING.md).

## Troubleshooting
- **Error "openings[n] … is not on any room edge"**: the point is not on a wall. Doors between rooms go on
  the shared edge; check the coordinates.
- **Empty panel**: the room has no `area`, or the area has no entities (entities can get their area from
  their device). Use `entities:` to list them by hand.
- **No glow**: the glow comes from the `light.*` entities of the area (or `lights:`).
- **Wrong temperature on a room** (e.g. the oven's): choose the room sensor for the area in Home Assistant
  (*Settings → Areas*), set `temperature:` on the room, or `temperature: false`.
- **Blank card**: the browser has no WebGL (very old tablets). The error is shown at the bottom of the card.

## Development
```bash
node --test tests/                           # geometry tests
for f in dist/floorplan-*.js; do node --check "$f"; done
```

## License
Copyright © 2026 xT4nk. Licensed under the **GNU General Public License v3.0 or later** — see
[LICENSE](LICENSE). You can use, study, change and share the card freely; if you distribute it or a modified
version, you must do so under the same license, with the source code. Versions up to 0.1.0 were released
under the MIT license.

Bundles [Three.js](https://threejs.org/) r128 (`dist/three.module.js`), © 2010-2021 Three.js Authors, under
its own MIT license — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
