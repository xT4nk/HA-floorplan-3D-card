# Changelog

What comes next: [ROADMAP.md](ROADMAP.md).

## 0.6.0

- **Visual editor: rooms, doors, windows and devices.** In “Edit card” there is now a “Draw the plan” button: it opens a full-screen page where you draw
  the rooms, with the 3D view beside. Works with mouse, touch and keyboard.
  - A picture to trace: a photo or a scan of the plan under the drawing. Draw a line along a wall and type its length: the picture takes the right
    size and is straightened. It stays in the browser: it is not sent anywhere and it does not go in the card.
  - Draw a rectangle for each room: it snaps to the walls and corners of the others. The walls come by themselves, as in YAML.
  - The wall between two rooms is one: moving it moves both rooms, with the doors and windows on it.
  - Sizes in centimetres are always on screen and can be typed: they are the ones you measure inside the room, from wall to wall. For an L-shaped room or a niche, split a wall and drag one half; corners can be freed
    for slanted walls.
  - Name, Home Assistant area and floor of each room; copy, delete, undo and redo; a warning when two rooms overlap.
  - Doors, windows and open passages: tap a wall to put one, drag it along the wall or onto another, drag its ends or type its width and the
    distance from the corners. They never overlap and never leave the wall.
  - For a window: its shutter or blind, its open/closed sensor (those of the room's area come first) and “down to the floor”.
  - Balconies and terraces: a room without walls, with a railing.
  - Devices: each room lists what it shows, that is the devices of its Home Assistant area; hide the ones you do not want. “Devices in no room”
    tells which ones the plan is missing, and why.
  - Lamps, LED strips and climate units: give them a place and drag them on the plan. The 3D view shows the light and the air from there.
    When a wall moves, a lamp stays inside its room and a climate unit follows its wall.
  - What the editor does not touch goes back to the YAML exactly as it was.
- **`area` in `lights`**: `lights: [area, { entity: light.sofa, at: [x, y] }]` gives one lamp its place and leaves the other lights of the area
  as they are. Before, naming one lamp meant naming them all. Lists without `area` work as before.
- Weather, power and the other options are still set in the code editor.
- **Light effects**: the popup of a light, or of a group, has a page with its effects, called as Home Assistant calls them.
- **Colour wheel**: the light takes the colour under the finger. The wheel was drawn a quarter of a turn away from it.
- **Real colours**: the brightness bars of the tile and of the popup take the colour of the bulb.
- **TVs that cannot switch on by themselves** (many Samsung ones): the power button now sends the power key of the remote set in `media_remotes`,
  following its `keys`, `send` and `power_on`; while the TV wakes a second tap does nothing. Before, the button gave an error. Where nothing can
  switch a player on, the button is not shown.
- **The floor area of a room** in its panel is now the one inside the walls: before it was measured from the middle of the walls, a little more.
- `FloorplanScene.setPlan(model, plan)`: shows another plan on the same canvas.

## 0.5.3
Changed
- **A sharper weather sky.** Clouds are drawn from fractal noise lit from above — bright tops, shaded bellies, a
  far and a near layer that drift at different speeds — instead of blurred blobs; every condition has its own:
  thin cirrus, broken white clouds, overcast, rain, storm, snow. Fog comes in drifting banks. Rain, snow and hail
  fall at three depths. Lightning is a bolt that lights up the clouds around it, no longer the whole sky. The sun
  has a disc and a soft lens flare, stars have sizes and colours, and gradients no longer show bands.
  The clouds are drawn once and only slide afterwards: two layers to move instead of up to eleven.

Fixed
- **The plan comes back after a standby**: when the browser takes the WebGL context away and gives it back, the
  card draws again at once; before, it stayed empty until something changed in the home.
- **Cards that left the page free their WebGL context** (after 30 seconds, so moving a card around stays instant).
  Before, after opening many views the browser dropped the oldest 3D card.
- **Zoom with a trackpad** follows the distance scrolled; it used to jump to the nearest or farthest distance.
- **Shopping list**: what you are typing is no longer lost when the list changes meanwhile.
- **Weather hours** follow the 12/24-hour format chosen in the user's profile.

## 0.5.2
- **Overview chips**: a climate, vacuum, media player or cover now shows up when its area comes from its device
  (as for most entities), not only when the area is set on the entity itself.
- README: Floorplan 3D Card is in the default HACS catalog — install it by searching in HACS; the custom
  repository route stays as the fallback.

## 0.5.1
New — lights and air where they are.
- **Lights with a place**: in `lights`, `{ entity, at: [x, y] }` for a lamp or `{ entity, from, to }` for an
  LED strip lights a halo on the floor around it, clipped at the room's walls, in the bulb's colour; the
  brighter the bulb, the wider and brighter the halo. It also draws the lamp (grey when off). `radius` and
  `height` are optional. Lights without a place still light the whole room.
- **Climate air**: an air conditioner tints the air from the unit — blue cooling, red heating, teal drying,
  grey fan — with waves that move out while it works and a faint tint when it has reached the target. A badge
  over the unit shows the mode and the target. By default the area's climate entities, from the middle of the
  room; `climate: [{ entity, at, spread: [room ids], reach, height }]` puts the unit where it is and lets the air
  into the rooms it reaches; `climate: false` turns it off for a room.
- A tap on the badge of a climate unit, or on a lamp, opens its popup.
- Room names are lighter and smaller, so they cover less of the plan.
- Extensions: hooks `getLightSpotState(id)`, `getClimateState(id)` and `onDeviceTap(id)`; scene methods
  `setLightSpot` and `setClimate`.

## 0.5.0
New — the overview of the home, next to the plan. All optional, all in YAML, drawn only in the overview and only
when something changes.
- **Power** (`power: { entity, max, warn, devices, switch }`): the home's current draw and a bar against the meter
  limit (amber from `warn`, default 80%; red from 90%). Tap to open it in place: a graph of the last hour, 12 or
  24 hours (one `history/history_during_period` call when opened, cached for a minute, no polling), peak and
  average, a breakdown of the listed `devices` with a "Rest" slice for what they do not cover, and a toggle for a
  `switch` (e.g. a load-shedding automation). When the meter is unavailable the sum of `devices` is shown,
  marked *meter offline*.
- **Shopping list** (`todo: { entity: todo.… }`): a chip with the number of items and a preview; tap to open it
  and add or remove items. The list is fetched again when the count changes, also when it is edited elsewhere.
- **Devices at work**: a chip for each device in the plan's areas that is doing something now — a climate that is
  on, a vacuum cleaning or going back, a media player playing, a cover moving — with a pulsing dot; tap opens its
  popup. `active: [switch.boiler, …]` adds entities of your choice (shown while on or running); `active: false`
  hides the chips.
- The column on the right can be hidden (» / «, remembered on the device) and the plan re-frames to use the space.
  The weather stays top-left.
- Entities listed in `active` count as at work also in state `run` (Home Connect appliances:
  `sensor.…_operation_state`).
- Extensions: hook `getActiveInfo(id, state, listed)` to decide which devices get a chip and what it says; words
  `power`, `peak`, `average`, `breakdown`, `fail_safe`, `shopping`, `add_item`… in `DEVICE_TEXT`. The column's
  internals use their own names (`_ov…`, ids `fp-…`, classes `fpo-…`), so a card built on this one keeps its own
  power or shopping widgets untouched; such a card sets `active: false` to hide the engine's chips.

Changed
- The overview frames the home closer: the camera distance is measured on the corners of the rooms, from the
  floor to the labels, along the real view direction, so the home fills the free part of the card (a long or
  L-shaped home no longer sits small in the middle). With `auto_rotate` it is measured from all around.

Fixed
- The room temperature no longer comes from an oven or a boiler: when no sensor is chosen for the area in Home
  Assistant, the first one with a room's value (-30…60 °C) is used.

## 0.4.5
New — covers and climate follow `supported_features`, so the card's tiles and popups fit many more devices.
- Covers: only the buttons a cover has (a garage door, a gate or a simple motor gets open and close only); icons
  by type (garage, gate, door, window, blind, shade, curtain, shutter, awning, damper); tilt for venetian blinds.
- Climate: thermostats with two targets (heat and cool) get two steppers; the temperature step comes from the
  device (0.5°); power on with `set_hvac_mode` when there is no `turn_on`; no temperature controls when there is
  no settable target; fan modes with the names translated by Home Assistant.
- A device that reports no `supported_features` is treated as having all of them: nothing that worked changes.

## 0.4.4
New
- **Weather sky** (`weather: weather.…`): the 3D plan floats on a sky that follows `sun.sun` (day, golden
  hour, twilight, night) and the weather (clear, few clouds, overcast, fog, rain, thunderstorm, snow, hail,
  exceptional; the other states use the nearest one). The ground under the house fades into it.
  `sky: static` keeps it still, `sky: off` keeps the plain background. Rain, snow and hail are drawn on a
  canvas at about 24 frames per second only while they fall; everything else is CSS. Nothing moves while
  the card is hidden or scrolled out of view; with the system's reduced motion the sky stays still.
- **Weather on screen** in the overview: temperature, today's high and low, the `indoor` temperature and
  humidity, and the next 24 hours in a row that scrolls (forecasts pushed by Home Assistant,
  `weather/subscribe_forecast`; tried again every minute while the weather entity refuses). `weather_info: false`
  hides it.

## 0.4.3
New
- **Vacuum** tile and popup, for every brand: state and battery (the vacuum's attribute, or a battery sensor of
  the same device), start, pause (or stop when the vacuum cannot pause), return to base, locate, suction power
  (`fan_speed_list`). Only the buttons the vacuum supports are shown (`supported_features`).
- `vacuum_cards` option: the popup of a Xiaomi Robot Vacuum X20+ shows the X20+ Vacuum Card (a separate card:
  base actions, modes, consumables, faults in plain words) when that card is installed. The card is used, not
  copied: its options go in the same entry.
- Extensions: hook `vacuumCard(id)`; device words `vacuum_<state>`, `vacuum_battery`, `start`, `pause`,
  `return_home`, `locate`, `suction` in `DEVICE_TEXT`.

## 0.4.2
New
- **Media player** tile and popup (TVs, speakers, receivers): what is playing (title and artist, else the
  source or app), power, play/pause and mute on the tile; artwork, previous / play / next / stop, volume bar,
  volume buttons, mute and sources in the popup. Only the buttons the player supports are shown
  (`supported_features`); when it is off, the popup shows one big power button. Taps answer at once
  (optimistic state).
- `media_remotes` option: a **Remote** tab in the popup of a TV with the
  [TV Remote Card](https://github.com/xT4nk/HA-TV-Remote-Card) in it, when that card is installed. The card is
  used, not copied: its own options (keys, shortcuts, other TVs) go in the same entry.
- Extensions: hook `mediaRemote(id)`; device words `media_<state>`, `tab_remote`, `tab_media`, `muted` and the
  button labels in `DEVICE_TEXT`.

## 0.4.1
New
- **Climate** tile and popup: target temperature in whole degrees (−, +, and a dial to drag), current
  temperature and humidity, modes in a fixed order (off, auto, cool, dry, fan, heat/cool, heat), fan speed
  steps, swing, and the filter hours when the device has a filter sensor (an id with "filter", unit h).
  The power button turns the climate back on in the last mode it had (remembered in the browser).
- **Switch** tile (toggle) and popup (one big button).

Fixed
- An open window seen while another room is in focus kept the wrong colour once back in the overview.
- Devices whose state arrived late (Home Assistant still starting while the card was already open) were left
  out of the room panel, the room glow and the warnings until the page was reloaded.
- A drag taken away by the system (a scroll or a gesture of the browser) left the brightness bar, the shutter
  or the colour wheel stuck, still sending commands when the mouse moved.
- The WebGL context of the 3D view is released when the card is rebuilt (every change of its YAML): browsers
  keep only a few, and after many edits the 3D view could stop showing.
- Two stray CSS lines dropped the margin of the warnings in the popups.
- After a change of theme (sunset with `theme: sun`) the faded rooms kept the colours of the old theme.
- Dragging the shutter in its popup sent a new position several times a second, restarting the motor: now one
  position, on release.
- A light group whose first light was off showed "On · 0%": brightness and colour now come from the first
  light that is on.
- A device popup stayed open after a change of the card's config.
- Two openings with the same `id` are refused with a clear error (before, only one of them followed its cover
  or contact).
- Every module of the card now carries its license (GPL-3.0-or-later) at the top.
- A tap on an **offline device** (`unavailable`) no longer shows a fake "Opening" / "On" / "Cleaning" for
  45 s, and a command the server refuses rolls the tile back instead of leaving it stuck (M3).
- An `unavailable` or `unknown` light, cover or climate now reads as Home Assistant shows it, not "Off",
  "Closed" or the raw "hvac_unavailable" (M4).
- On a touch screen, scrolling the room panel with a finger that starts on a brightness or
  colour-temperature bar now scrolls the panel instead of moving the bar by mistake (M5).

## 0.4.0
New
- Tiles and popups of the card for **lights** and **covers**, now the default (`tiles: native` gives back Home
  Assistant's tile cards and more-info):
  - light: tap the icon to switch, drag the bar for brightness; the popup has brightness, colour temperature
    and a colour wheel (only what the light supports; on/off lights open more-info);
  - cover: up, stop, down, 50%; the popup draws the shutter and sets any position by dragging it;
  - the tile answers the tap at once (optimistic state) and follows the real state when it arrives;
  - a red triangle for unavailable devices, low battery and problem sensors of the same device.
- Tap on a window: the popup of its cover.
- `light_groups` option: several lights in one tile and one popup.
- States are Home Assistant's (translated); the card's own words can be translated with `getText`.
- Extensions: `DeviceTiles` mixin and `DEVICE_CSS` / `DEVICE_TEXT` on the element class, usable by other
  cards; hook `deviceGroup(id)`; helpers `createDeviceTile`, `openDevicePopup`, `closeDevicePopup`,
  `refreshDevices`.

## 0.3.0
New
- Room panel in sections: environment sensors (temperature, humidity, illuminance, motion, doors and windows,
  leaks) as chips at the top, the rest as native tile cards grouped by domain, two columns (one on narrow
  cards), with the tile features of each domain (brightness, open/close, target temperature…).
- One switch in the Lights header turns all the lights of the room on or off.
- `sections` option: names, order and domains of the panel sections (e.g. in your language).
- States in the panel are formatted by Home Assistant (`hass.formatEntityState`): translated, with units.
- Extensions: hooks `isPanelChip(id)`, `renderPanelTop(room)`, `createPanelTile(id, room)`, `getText(key)`; helper
  `refreshPanel()`.

Changed
- The default panel looks different (chips and sections instead of one grid of tiles); `renderRoomPanel`
  still replaces it entirely.
- On narrow cards the bottom panel sizes to its content (up to 52% of the card).

## 0.2.0
License
- From this version the card is licensed under the **GNU GPL v3.0 or later** (it was MIT). You can still use,
  change and share it freely; whoever distributes it, changed or not, must do so under the same license and
  with the source code. 0.1.0 stays under MIT. Three.js keeps its MIT license (`THIRD_PARTY_NOTICES.md`).

New
- `theme: sun`: dark after sunset, light during the day (follows `sun.sun`).
- Rooms: `part_of: <room id>` (a balcony that belongs to the living room: a tap opens the living room and the
  balcony stays visible with it) and `railing: true` for open areas (`walls: false`).
- `temperature: false` / `humidity: false` to show no value on a room.
- Room labels use the temperature/humidity sensor chosen for the area in Home Assistant (*Settings → Areas*)
  before falling back to the area's first sensor (which could be an appliance, e.g. an oven).
- Extensions: hooks `getViewInset(roomId)`, `getRoomMeta(room, state)`, `getTheme()`; helpers
  `areaEntities(room)`, `refreshInset()`, `isMobile`; `THREE`, `FloorplanScene`, `normalizeConfig`,
  `buildPlan`, `VERSION` on the element class, so extensions do not import the card by path.
- Scene: `setInset({left, right, top, bottom})` frames the plan in the free area on any side.

Fixed
- Tapping a ghosted window of another room could open a room with nothing to show (e.g. a balcony); it now
  follows `part_of` and skips disabled rooms.
- Documentation link and the import path in `docs/EXTENDING.md` (`HA-floorplan-3D-card`).

Changed
- `_areaEntities(room)` is now the public `areaEntities(room)`.
- `setInset({ top })` meant "covered at the bottom"; use `{ bottom }` (`top` now really means the top).

## 0.1.0
First release.
