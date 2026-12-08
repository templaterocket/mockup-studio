// Stage sizes and showreel presets, shared by the editor (Stage → Preset) and reel.mjs.
// Units: the device is scaled so its longest side is 1.

// what a stage looks like when only its type is given
export const STAGE_DEFAULTS = {
  none: {},
  // a white box pedestal: the device stands in the middle of its top
  plinth: { width: 1.15, depth: 0.75, height: 1.4, offsetZ: 0, shade: 0.62, texture: 'stucco', textureAmount: 2, textureScale: 0.5, falloff: 0.2, bevel: 0.014 },
  // a long slab fixed to the back wall; `height` is its thickness, the front edge is in frame
  shelf: { width: 14, depth: 0.62, height: 0.09, offsetZ: -0.08, shade: 0.42 },
};

// Measured off a studio reference. The wall colour is the wall at the device's level: it
// falls into shade upwards and is lighter on the side the light comes from. Tops are light,
// the sides facing the camera fall into a cool grey, contact shadows are faint, and the
// aluminium picks up one long cool softbox (scene.hdri: 'softbox').
const SHADOW = { strength: 0.22, softness: 1.3, azimuth: -10, elevation: 80, contact: 0.6, occlusion: 0.5 };
const LIGHT = { hdri: 'softbox', envIntensity: 1, envRotation: 0, keyLight: 0.35, rim: { power: 2.2, x: 0.45, y: 0.3, z: 0.8 } };
// looking up at the display: a bright wall, a white plinth with a mid-grey side
const HIGH_KEY = { studio: { on: true, color: '#e6f3fb', glow: -0.45, lightX: 0.55, wall: 2.4 }, stage: { color: '#fdfeff', shade: 0.62 } };
// frontal on a shelf: a greyer wall, an off-white shelf with a dark front edge
const LOW_KEY = { studio: { on: true, color: '#c7d2d9', glow: 0.8, lightX: 0.6, wall: 2.4 }, stage: { color: '#dde8ef', shade: 0.38 } };

// Framing rule: the device's stand never visibly ends in mid-air. Either the frame cuts the
// stand, or the device stands on a plinth, a shelf or the studio floor.
// Each preset: a partial state (`state`) plus the camera at the start and at the end of a
// shot (`from` → `to`, a slow push-in). The editor shows `to`.
export const PRESETS = {
  'hero-low-plinth': {
    label: 'Hero, low angle on plinth',
    state: {
      scene: { stage: { type: 'plinth', ...STAGE_DEFAULTS.plinth, ...HIGH_KEY.stage }, studio: { ...HIGH_KEY.studio }, shadow: { ...SHADOW }, ...LIGHT },
      blur: { enabled: false, dof: false },
    },
    from: { azimuth: -34, elevation: -20, roll: 0, distance: 1.75, focal: 24, panX: 0, panY: 0 },
    to: { azimuth: -29, elevation: -18, roll: 0, distance: 1.55, focal: 24, panX: 0, panY: 0.01 },
  },
  'front-shelf': {
    label: 'Front on shelf',
    state: {
      scene: { stage: { type: 'shelf', ...STAGE_DEFAULTS.shelf, ...LOW_KEY.stage }, studio: { ...LOW_KEY.studio }, shadow: { ...SHADOW }, ...LIGHT },
      blur: { enabled: false, dof: false },
    },
    from: { azimuth: 0, elevation: 1.5, roll: 0, distance: 3.3, focal: 60, panX: 0, panY: -0.14 },
    to: { azimuth: 0, elevation: 1.5, roll: 0, distance: 2.95, focal: 60, panX: 0, panY: -0.13 },
  },
  'three-quarter-plinth': {
    label: 'Three-quarter on plinth',
    state: {
      scene: { stage: { type: 'plinth', ...STAGE_DEFAULTS.plinth, ...HIGH_KEY.stage }, studio: { ...HIGH_KEY.studio }, shadow: { ...SHADOW }, ...LIGHT },
      blur: { enabled: false, dof: false },
    },
    from: { azimuth: 24, elevation: 4, roll: 0, distance: 3.1, focal: 50, panX: 0, panY: -0.16 },
    to: { azimuth: 18, elevation: 3, roll: 0, distance: 2.8, focal: 50, panX: 0, panY: -0.15 },
  },
};
