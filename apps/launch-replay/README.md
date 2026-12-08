# Launch Replay

An animated replay of a night-time orbital rocket launch, drawn entirely with HTML canvas. It runs in any modern browser from a single folder of static files, with no build step, no external dependencies and no API keys.

![Launch Replay mid-ascent at Max-Q](screenshot.png)

## What it shows

- A night sky with stars, a launch pad and tower, floodlights and the rocket on the pad.
- An on-screen countdown from T-10 to 0, with ignition and a growing exhaust plume and pad smoke.
- Liftoff, then a gravity-turn ascent that arcs downrange while the camera follows and zooms out.
- Mission callouts: Max-Q, MECO (main engine cutoff), stage separation with the booster falling away, second-stage ignition, and orbit insertion at about 200 km and 27,000 km/h.
- A telemetry HUD showing mission time (T+/T-), altitude, velocity, downrange distance, throttle and the current event, plus a flight-profile timeline on the right.

## Controls

| Control | Action |
| --- | --- |
| Start / Launch / Replay button | Start or restart the launch |
| Pause | Pause and resume |
| 1x / 2x / 4x | Playback speed |
| Sound | Toggle synthesized launch audio (Web Audio, off by default) |
| Space | Launch / pause |
| R | Replay |
| 1 / 2 / 3 | 1x / 2x / 4x |

A full replay from T-10 to orbit takes about 24 seconds at 1x. The countdown runs in real time; the ascent is time-compressed.

## Run it

Open `index.html` in a browser, or serve the repo root locally:

```bash
python3 -m http.server 8000
# then open http://localhost:8000/apps/launch-replay/
```

## Notes

The flight profile is stylized but plausible. It is driven by keyframes of altitude, velocity, flight-path angle, downrange distance and throttle, interpolated smoothly. It is not a physics simulation. All art (rocket, tower, smoke, exhaust trail, sky and Earth's curved limb) is drawn procedurally in code.

## Inspiration

Inspired by a launch photo by [John Kraus](https://x.com/johnkrausphotos/status/1960548631032828176). No photos are reused. Every visual here is generated procedurally.
