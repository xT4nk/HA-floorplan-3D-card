# Roadmap

Where the card is going: what is done, what comes next, and ideas for later. The details of each version
are in the [changelog](CHANGELOG.md). Plans can change.
Ideas and requests are welcome in the issues.

The goal: one card for the whole home. The 3D plan, the room panel, and tiles and popups for every common
device, all built on Home Assistant's standard entities. That way they work with any brand that has an
integration, and you set them up in the visual editor or in YAML.

## Done

| Version | What it brought |
|---|---|
| 0.1.0 | The 3D plan from a few lines of YAML: walls built from the rooms, doors and windows, live lights, shutters and temperatures, tap a room to zoom in and list its area's entities |
| 0.2.0 | `theme: sun`; rooms that belong to another one (`part_of`: a balcony opens the living room) and railings for open areas; the room temperature uses the sensor chosen for the area in Home Assistant; hooks for extensions |
| 0.3.0 | The room panel in sections: sensor chips at the top, entities grouped by domain, one switch for all the lights of the room; `sections` option to rename and reorder them |
| 0.4.0 | The card's own tiles and popups for **lights** and **covers**: brightness, colour temperature, colour wheel, shutter dragged to a position, instant response to taps, warnings for low battery or unavailable devices; `light_groups`; `tiles: native` to keep Home Assistant's tile cards |
| 0.4.1 | Tiles and popups for **climate** (dial for the target temperature, modes, fan, swing, filter hours, back on in the last mode) and **switches** |
| 0.4.2 | **TV and media players**: now playing with artwork, volume, sources, power, only the buttons each player supports. The remote tab uses [TV Remote Card](https://github.com/xT4nk/HA-TV-Remote-Card) when it is installed; without it, the popup shows the media controls |
| 0.4.3 | **Vacuums**. A generic part for every brand: state, start, pause or stop, return to base, locate, suction power, and the battery, also when it is a separate sensor of the device. For the Xiaomi Robot Vacuum X20+ the popup shows the X20+ Vacuum Card (a separate card) when it is installed: base actions, modes, consumables and faults in plain words |
| 0.4.4 | **Weather sky**: the sky behind the plan follows the weather and the sun (clouds, rain, snow, stars at night), with the temperature, the indoor values and the next 24 hours on screen |
| 0.4.5 | Covers and climate follow `supported_features`: only the buttons each device has, tilt for venetian blinds, thermostats with two targets, the device's temperature step |
| 0.5.0 | **Overview of the home**: power with a limit, a 24 h graph and a breakdown by device; the shopping list (`todo`); chips for the devices at work; a right column that can be hidden |
| 0.5.1 | **Lights and air where they are**: a halo around a lamp or along an LED strip; the air of the climate units, coloured by mode, with waves while they work |
| 0.6.0 | **Visual editor**, from *Edit card*: draw the rooms, the doors and the windows with their entities, give lamps and climate units their place, over a photo of the plan |

## Next

| Version | Planned |
|---|---|
| 0.5.x | Presence: a room pulses softly while its motion or occupancy sensor is on. Layers: chips to show or hide lights, climate, presence and openings in the plan |
| 0.5.x | `supported_features` for more device types; keyboard and screen-reader access to tiles and popups |

## Later

Ideas, in no fixed order.

- **More of `supported_features`.** Covers and climate follow it since 0.4.5; next are the other device types,
  and the temperature unit from the device (°F).
- **Devices in the plan**: an icon where each device is, animated while it works (a speaker playing, a
  washing machine running, the robot vacuum), placed in YAML first and dragged in the visual editor later.
- **The last 24 hours**: a bar to replay the day in the plan from Home Assistant's history (lights, motion,
  doors, shutters).
- **Robot vacuum on the map**: its real position and path, where the integration gives them.
- **Visual editor**: more than one floor, furniture, weather and power without YAML.
- **1.0.0**: once the YAML format is stable, with the card in HACS's default list.
