# Mockup Studio

Web editor + headless renderer for Dribbble-style device mockups: close-up camera, lens control,
tilt-shift blur (independent top / bottom) and optional true depth-of-field.

## Run the editor
    npm run dev          # http://localhost:5273  (drag & drop a screenshot onto the page)
Mouse: drag = orbit, shift+drag = pan, wheel = distance.

## Render from the CLI (for an AI agent)
    node render.mjs --out out/shot.png --device iphone16pro --screen ui.png --width 2400 \
      --state '{"camera":{"azimuth":-30,"elevation":14,"focal":70,"distance":1.6},
                "blur":{"focusPos":0.5,"focusSize":0.2,"topStrength":1,"bottomStrength":1.2,"maxBlur":0.07}}'
Devices: iphone16pro, ipadpro, studiodisplay, proxdr. Presets saved from the editor ("Save preset")
can be passed via `--config preset.json`. In the browser the same API lives at `window.mockup`
(`setState`, `getState`, `loadScreen`, `exportPNG`, `loadWall`, `applyFrame`, `presets`).

## State reference (all keys optional)
- camera: azimuth, elevation, roll (deg) · focal (mm, 36x24 sensor) · distance (device-heights) · panX, panY
- blur: enabled, maxBlur (Strength, fraction of frame height), focusSize (Size), focusX / focusPos
  (Position X / Y, 0..1, Y from the bottom), angle, smartAngle (angle follows camera.roll),
  topStrength/topSize, bottomStrength/bottomSize (topFalloff/topCurve, bottomFalloff/bottomCurve
  are kept but not in the panel), dof, dofFocusOffset, dofStrength
- scene: transparent, meshOn, mesh [glow 1, glow 2, base 1, base 2], meshPos [x1, y1, x2, y2],
  meshReflect, photoOn, photoReflect, bgTop, bgBottom, envIntensity, envRotation, keyLight,
  exposure, tone, grain
  - scene.stage: type (none | plinth | shelf), width, depth, height, offsetZ, color. What the
    device stands on; it snaps onto the top surface. plinth = a box pedestal; shelf = a long slab
    fixed to the back wall whose front edge is in frame (height = its thickness). A type given
    without sizes gets that type's usual size (`src/presets.js`). Units: the device's longest
    side is 1.
  - scene.studio: on, color, glow, lightX, wall, wallImage, imageWidth, imageY. A seamless backdrop
    (floor curving up into a back wall). color = the wall at the device's level, e.g. `#dbe8ef`
    or a brand colour like `#eeed2e`; glow = how much the wall falls into shade upwards;
    lightX = which side the light comes from (-1 left … 1 right); wall = distance from the
    device to the back wall. A picture or video can hang on the wall (`window.mockup.loadWall(url)`,
    "Wall picture / video…" in the panel), imageWidth wide and moved up by imageY. With
    `transparent` the backdrop is left out.
  - scene.hdri: what lights the device and reflects in it. '' = the built-in room; 'softbox' =
    a dark studio with one long cool light at eye level (cool gradient on the aluminium, dark
    tops, light rims; the presets use it); 'studio' = a photo studio (`public/hdri/studio.hdr`,
    "Monochrome Studio 02" from Poly Haven, CC0). In the panel: Skybox → Lighting → Light from.
  - scene.stage.shade: how light the stage's side facing the camera is next to its top
    (0.62 = a mid grey side, 0.38 = a dark edge). A shelf throws no shadow down the wall.
  - scene.stage.texture / textureAmount / textureScale / falloff: a fine surface grain on the
    stage ('' = flat paint, 'stucco' = matte painted plaster, public/textures/stucco.jpg, Poly
    Haven "White Stucco", CC0). Only the picture's light and dark is used, so the colour stays
    yours. falloff darkens the sides towards the bottom. scene.stage.bevel rounds the edges (a radius). Panel: Thing → Stage.
  - scene.studio.glow: above 0 the wall falls into shade upwards; below 0 (down to -1) it is
    the other way round, lightest at the top and a little darker at the device's level.
  - Metal grain: a device in src/devices.js can set aluminium.grain ('aluminium' =
    public/textures/aluminium.jpg, ambientCG "Metal 050 A", CC0), grainAmount and grainScale.
    The grain is laid on by position, so the model needs no UVs; it varies how matte and how
    bright the metal is from point to point. The Pro Display XDR uses it.
  - scene.shadow: strength, softness, azimuth, elevation, contact, occlusion. Soft shadows of
    the device on the stage and of both on the studio floor and wall; azimuth / elevation aim
    the shadow light. contact = the tight dark seam right under the device's foot; occlusion =
    the shade in the corner where a shelf meets the wall.
  - scene.rim: power, x, y, z. A small cool lamp low behind the device (x to the side, y above
    the surface it stands on, z behind the foot). It gives brushed metal a sheen that changes
    along the surface, which the environment alone cannot. Panel: Thing → Light → Rim.
- anim: enabled, duration, loop, keys [{ t, state }]
- screen: fit (cover|stretch), rotate, flipX, flipY, brightness (0 = black), blur (0..1, the
  picture out of focus; with brightness it makes a power-on: black → blurred → sharp) · aspect: 4:3 | 3:2 | 16:9 | 1:1 | 4:5 | 3:4 | 9:16

Models live in `public/models/` (Sketchfab, see `src/devices.js` for credits). Check each
model's license on its Sketchfab page before publishing renders or making this repo public.

## Showreels (`reel.mjs`)

    node reel.mjs reels/nodezy.json                # → the MP4 named in the file ("out")
    node reel.mjs reels/nodezy.json --stills dir   # first and last frame of each shot, to check framing
    node reel.mjs reels/nodezy.json --keep         # keep the rendered PNG frames

A reel is a list of shots. Each shot is a device on a stage with a camera that moves from
`from` to `to` while a screen recording plays on the screen; shots are joined with a cut, a
crossfade or a fade through white. Output: H.264 MP4, 30 fps, `aspect` 1:1 by default (4:5 and
the other aspects work too), `width` 1080. Needs `ffmpeg` and Chrome.

```json
{
  "out": "~/Downloads/reel.mp4", "aspect": "1:1", "width": 1080, "fps": 30,
  "device": "proxdr",
  "source": "~/Downloads/recording.mov",
  "state": { "scene": { "studio": { "color": "#d2dfe6" } } },
  "wall": { "video": "bg.mp4", "in": 0 },
  "shots": [
    { "preset": "hero-low-plinth", "duration": 3.6, "screen": { "in": 0.6, "out": 4.2 },
      "powerOn": 1.3, "transition": { "type": "crossfade", "duration": 0.5 } },
    { "preset": "front-shelf", "duration": 3.2, "screen": { "in": 5.4, "out": 8.6 },
      "from": { "distance": 3.3 }, "to": { "distance": 2.95 } }
  ]
}
```

- `state`: partial state for every shot; a shot's own `state` goes over it, both go over the preset.
- `source`: the recording used by shots that name no `screen.video`. `screen.in` / `screen.out`
  are seconds in it; when the span differs from the shot's `duration` the recording is sped up
  or slowed down to fit; without `out` it plays at normal speed. `screen.image` puts a still.
- `preset` (`src/presets.js`, also in the panel under Stage → Preset): `hero-low-plinth` (low
  angle looking up at the display on a plinth, slow push-in), `front-shelf` (frontal, on a shelf),
  `three-quarter-plinth`. `from` / `to` are camera values that go over the preset's.
- `ease`: `out` (default), `inOut` or `linear`. The camera only eases; it never bounces or
  overshoots.
- `powerOn`: seconds for the screen to come on at the start of the shot.
- `transition` to the next shot: `cut` (default), `crossfade`, `white`, with a `duration`. It
  overlaps the two shots, so the reel lasts the sum of the durations minus the transitions.
- `wall`: an optional video (or `image`) on the studio's back wall, running through the whole reel.
- `device` can also be set per shot.

Framing rule: the device's stand never visibly ends in mid-air. Either the frame cuts the
stand, or the device stands on a plinth, a shelf or the studio floor.

## Transparent background + brand mesh

`--transparent` (or `scene.transparent: true`) exports RGBA with the blur applied to the alpha edge,
so the background can live in CSS. `scene.meshOn` + `scene.mesh` (4 hex colours) + `scene.meshReflect`
feed brand-coloured panels into the environment, so the colours show up as reflections on the device.
Aspect `16:10` is available.

## Cases panel (personal site)

With `npm run dev`, the "Cases (personal site)" folder lists every screenshot in
`~/DNP/personal-site/source-images/mock/<case>/` (override with `CASES_SITE=`). Pick a project
and screen (‹ › beside the list, or Alt+←/→), tune, then "Save this shot" (Cmd+S); "Revert"
shows up next to it while there are unsaved changes, "✓ Saved" when there are none. Settings go
to `source-images/mock/shots.json`; `node tools/mock-cases.mjs` in the site renders saved shots
with them and the rest with presets. The frame shows the case's CSS mesh behind the transparent
render; on the Skybox tab its colours can be changed and saved into the site's `styles.css`
("Save background to case"; reflections need a re-render). A shot's aspect starts from the slot it
fills on the case page; if you change it, the page crops the image to the slot (object-fit: cover). The batch renderer opens the page with
`?render=1`, which leaves the Cases panel out.

## Tabs

- **Thing**: device (with the screenshot size that fills its screen), Animate, camera
  (Angle X/Y/Z = pitch/yaw/roll, Position X/Y = pan), blur (Strength, Size, Position X/Y,
  Angle or Smart angle that follows Angle Z, Top/Bottom strength and size), stage (preset,
  plinth or shelf, its size and colour, shadows), screen (with Brightness and Blur for a
  power-on), light, export.
- **Skybox**, in two parts.
  - *Background*: Show (off = transparent PNG; in case mode, where the site draws the
    background in CSS and the render is always transparent, it hides it in the preview), type
    (mesh gradient, photo, gradient or studio: a seamless backdrop with its colour, light
    gradient, wall distance and an optional wall picture or video), its colours; the two mesh glows are moved by dragging
    their dots on the preview (saved to the case as `--p1`/`--p2`).
  - *Lighting*: Background glow (how strongly the background's colours reflect on the device),
    Rotate, and a Light gradient (`scene.light`) that can be switched off: a map around the
    device (back · left · front · right · back). Click it to add a point, drag to move,
    double-click to delete; the selected point has colour, size and power.
- **Undo**: Cmd/Ctrl+Z, redo Cmd/Ctrl+Shift+Z. A run of quick changes to one setting (arrow
  keys, a slider drag, a mouse drag on the preview) is one step; undo stays within one case screen.
- **Animate** (`src/anim.js`): a timeline under the stage. "＋ Key" stores the Thing settings at
  the playhead; edits go into the selected keyframe; numbers are eased between keyframes.
  Space plays, "● Record" plays once and downloads a WebM of the preview.
