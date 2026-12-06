# Changelog

What comes next: [ROADMAP.md](ROADMAP.md).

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
