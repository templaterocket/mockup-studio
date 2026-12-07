// Stage sizes and showreel presets, shared by the editor (Stage → Preset) and reel.mjs.
// Units: the device is scaled so its longest side is 1.

// what a stage looks like when only its type is given
export const STAGE_DEFAULTS = {
  none: {},
  // a white box pedestal: the device stands in the middle of its top
  plinth: { width: 1.15, depth: 0.75, height: 1.4, offsetZ: 0, shade: 0.62 },
  // a long slab fixed to the back wall; `height` is its thickness, the front edge is in frame
  shelf: { width: 14, depth: 0.62, height: 0.09, offsetZ: -0.08, shade: 0.42 },
};

// measured off a studio reference: a cool grey wall that gets lighter towards the floor, white
// tops, grey sides, faint contact shadows, softbox reflections on the aluminium
const STUDIO = { on: true, color: '#d2dfe6', glow: 1, wall: 2.4 };
const SHADOW = { strength: 0.24, softness: 1.2, azimuth: -10, elevation: 80 };
const LIGHT = { hdri: 'studio', envIntensity: 1, envRotation: 0, keyLight: 0.6 };

// Framing rule: the device's stand never visibly ends in mid-air. Either the frame cuts the
// stand, or the device stands on a plinth, a shelf or the studio floor.
// Each preset: a partial state (`state`) plus the camera at the start and at the end of a
// shot (`from` → `to`, a slow push-in). The editor shows `to`.
export const PRESETS = {
  'hero-low-plinth': {
    label: 'Hero, low angle on plinth',
    state: {
      scene: { stage: { type: 'plinth', ...STAGE_DEFAULTS.plinth, color: '#f7fbff' }, studio: { ...STUDIO }, shadow: { ...SHADOW }, ...LIGHT },
      blur: { enabled: false, dof: false },
    },
    from: { azimuth: -34, elevation: -20, roll: 0, distance: 1.75, focal: 24, panX: 0, panY: 0 },
    to: { azimuth: -29, elevation: -18, roll: 0, distance: 1.55, focal: 24, panX: 0, panY: 0.01 },
  },
  'front-shelf': {
    label: 'Front on shelf',
    state: {
      scene: { stage: { type: 'shelf', ...STAGE_DEFAULTS.shelf, color: '#f7fbff' }, studio: { ...STUDIO }, shadow: { ...SHADOW }, ...LIGHT },
      blur: { enabled: false, dof: false },
    },
    from: { azimuth: 0, elevation: 1.5, roll: 0, distance: 3.3, focal: 60, panX: 0, panY: -0.14 },
    to: { azimuth: 0, elevation: 1.5, roll: 0, distance: 2.95, focal: 60, panX: 0, panY: -0.13 },
  },
  'three-quarter-plinth': {
    label: 'Three-quarter on plinth',
    state: {
      scene: { stage: { type: 'plinth', ...STAGE_DEFAULTS.plinth, color: '#f7fbff' }, studio: { ...STUDIO }, shadow: { ...SHADOW }, ...LIGHT },
      blur: { enabled: false, dof: false },
    },
    from: { azimuth: 24, elevation: 4, roll: 0, distance: 3.1, focal: 50, panX: 0, panY: -0.16 },
    to: { azimuth: 18, elevation: 3, roll: 0, distance: 2.8, focal: 50, panX: 0, panY: -0.15 },
  },
};
