import * as THREE from 'three';
import { initCases } from './cases.js';
import { initAnim } from './anim.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Pane } from 'tweakpane';
import { DEVICES } from './devices.js';
import { BlurPass, MAX_SAMPLES } from './blur.js';
import { STAGE_DEFAULTS, PRESETS } from './presets.js';

const D2R = Math.PI / 180;
const ASPECTS = { '4:3': 4 / 3, '3:2': 3 / 2, '16:10': 16 / 10, '16:9': 16 / 9, '2:1': 2, '1:1': 1, '4:5': 4 / 5, '3:4': 3 / 4, '9:16': 9 / 16 };

// ───────────────────────── state ─────────────────────────
const DEFAULTS = {
  device: 'iphone16pro',
  aspect: '4:3',
  camera: { azimuth: -28, elevation: 14, roll: 0, distance: 3.2, focal: 50, panX: 0, panY: 0 },
  blur: {
    enabled: true, maxBlur: 0.06, samples: 64,
    focusX: 0.5, focusPos: 0.5, focusSize: 0.3, angle: 0, smartAngle: true,
    topStrength: 1, topSize: 0, topFalloff: 0.45, topCurve: 1.6,
    bottomStrength: 1, bottomSize: 0, bottomFalloff: 0.45, bottomCurve: 1.6,
    dof: false, dofFocusOffset: 0, dofStrength: 0.6,
  },
  scene: {
    // mesh: [glow 1, glow 2, base 1, base 2], drawn like .mock on the personal site
    // meshPos: centres of glow 1 and glow 2 in the frame, 0..1 (x1, y1, x2, y2)
    bgTop: '#f2f2f3', bgBottom: '#c9cacf', transparent: false, meshOn: false, mesh: ['#7c5cff', '#ff7a59', '#f1f1f2', '#d9d9dc'], meshReflect: 1.5,
    meshPos: [0.72, 0.38, 0.22, 0.82],
    photoOn: false, photoReflect: 1, envIntensity: 1, envRotation: 0,
    // hdri: what lights the device and reflects in it. '' = the built-in room, 'softbox' = a dark
    // studio with one long cool light at eye level, 'studio' = a photo (public/hdri/studio.hdr)
    hdri: '',
    // light gradient: soft coloured lights around the device, independent of the background.
    // x 0..1 = around (0.5 in front of the screen), y 0..1 = top..bottom, size, power
    light: { on: false, strength: 1, points: [
      { x: 0.38, y: 0.22, color: '#ffffff', size: 0.3, power: 3 },
      { x: 0.72, y: 0.42, color: '#ffd9b0', size: 0.22, power: 2 },
    ] },
    keyLight: 1.2, exposure: 1, tone: 'None', grain: 1.5,
    // stage: what the device stands on. plinth = a box pedestal, shelf = a long slab fixed to
    // the back wall (height = its thickness). The device snaps onto the top surface.
    stage: { type: 'none', width: 1.15, depth: 0.75, height: 1.4, offsetZ: 0, color: '#f7fbff', shade: 0.62, texture: '', textureAmount: 1, textureScale: 0.5, falloff: 0, bevel: 0 },
    // stage.bevel: the radius of the stage's rounded edges (0 = knife-sharp)
    // stage.texture: a fine surface grain from public/textures/<name>.jpg ('' = flat paint,
    // 'stucco' = matte painted plaster). Only its light and dark is used, so the colour stays
    // yours. textureAmount = how strong, textureScale = the size of one tile. falloff = how
    // much the sides darken towards the bottom, as on a real block lit from above.
    // studio: a seamless backdrop (floor curving up into a back wall) in one colour with a
    // soft light gradient. wall = distance from the device to the back wall; wallImage puts
    // a picture or video (loadWall) on the wall, imageWidth wide, shifted up by imageY
    studio: { on: false, color: '#dbe8ef', glow: 1, lightX: 0.5, wall: 2.4, wallImage: false, imageWidth: 9, imageY: 0 },
    // soft shadows of the device on the stage and of both on the studio floor and wall
    // contact: the tight dark seam right under the device's foot; occlusion: the shade gathered in
    // the corner where a shelf meets the wall
    shadow: { strength: 0.24, softness: 1.2, azimuth: -10, elevation: 80, contact: 0.6, occlusion: 0.5 },
    // rim: a lamp behind the device for the sheen on metal. x = to the side, y = above the
    // surface the device stands on, z = behind the foot (all in device units)
    rim: { power: 0, x: 0.25, y: 0.12, z: 0.3 },
  },
  screen: { fit: 'cover', align: 'center', flipX: false, flipY: false, rotate: 0, brightness: 1, blur: 0 },
  export: { width: 2400, supersample: 2 },
  // keyframes: [{ t (s), state: { camera, blur, screen, scene } }], see anim.js
  anim: { enabled: false, duration: 4, loop: true, keys: [] },
};
const S = structuredClone(DEFAULTS);

// ───────────────────────── renderer / scene ─────────────────────────
const canvas = document.getElementById('gl');
const frame = document.getElementById('frame');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.autoClear = false;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 4 / 3, 0.05, 60);
const blurPass = new BlurPass(renderer);

const pmrem = new THREE.PMREMGenerator(renderer);
let photoTex = null, photoId = 0, photoAspect = 1; // Skybox photo (not part of the state: too big)
let envTex = null, envKey = '';
let discTex = null;
function softDisc() {
  if (discTex) return discTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, '#fff'); r.addColorStop(0.35, 'rgba(255,255,255,.65)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return (discTex = new THREE.CanvasTexture(c));
}
// 'softbox': a dark studio drawn here, not a photo. One long cool-white light wraps around
// the front and the sides at eye level; the ceiling, the floor and the back are dark. On
// brushed aluminium that gives a soft cool gradient seen from the front, a dark face seen
// from below, dark tops and light rims. Drawn as a panorama: x = around (front at 1/4 of
// the width), y = up.
let softboxTex = null;
function softboxMap() {
  if (softboxTex) return softboxTex;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d'), W = c.width, Hh = c.height;
  g.fillStyle = '#050607'; g.fillRect(0, 0, W, Hh);
  const row = (elev) => (0.5 - elev / 180) * Hh; // degrees above the horizon → y
  // the band: brightest a little above eye level, fading up and down
  const band = g.createLinearGradient(0, row(26), 0, row(-16));
  band.addColorStop(0, 'rgba(196,214,226,0)'); band.addColorStop(0.3, 'rgba(206,223,234,.75)'); band.addColorStop(0.55, 'rgba(214,230,240,1)');
  band.addColorStop(0.8, 'rgba(190,208,220,.6)'); band.addColorStop(1, 'rgba(180,200,212,0)');
  const layer = document.createElement('canvas'); layer.width = W; layer.height = Hh;
  const l = layer.getContext('2d');
  l.fillStyle = band; l.fillRect(0, 0, W, Hh);
  // …and only around the front and the sides: fade it out towards the back
  l.globalCompositeOperation = 'destination-in';
  const around = l.createLinearGradient(0, 0, W, 0); // front = 0.25, back = 0.75
  for (const [x, a] of [[0, 0.75], [0.25, 1], [0.5, 0.75], [0.62, 0], [0.88, 0], [1, 0.75]]) around.addColorStop(x, `rgba(0,0,0,${a})`);
  l.fillStyle = around; l.fillRect(0, 0, W, Hh);
  g.drawImage(layer, 0, 0);
  // Behind the device the lit wall: nothing at the horizon (there the device reflects
  // itself), rising to a soft grey higher up, gone again at the ceiling. A flat top like the
  // stand's foot then runs from dark at the back to a grey sheen at the front, instead of
  // one even black.
  const back = document.createElement('canvas'); back.width = W; back.height = Hh;
  const bk = back.getContext('2d');
  const rise = bk.createLinearGradient(0, row(78), 0, row(-4));
  for (const [t, a] of [[0, 0], [0.3, 0.2], [0.55, 0.5], [0.8, 0.22], [0.93, 0.05], [1, 0]]) rise.addColorStop(t, `rgba(200,216,227,${a})`);
  bk.fillStyle = rise; bk.fillRect(0, 0, W, Hh);
  bk.globalCompositeOperation = 'destination-in';
  const behind = bk.createLinearGradient(0, 0, W, 0); // back = 0.75
  for (const [x, a] of [[0, 0.15], [0.45, 0.15], [0.6, 0.8], [0.75, 1], [0.9, 0.8], [1, 0.15]]) behind.addColorStop(x, `rgba(0,0,0,${a})`);
  bk.fillStyle = behind; bk.fillRect(0, 0, W, Hh);
  g.drawImage(back, 0, 0);
  // two brighter boxes at the sides, for the rims of the frame
  for (const x of [0.02, 0.48]) {
    const r = g.createRadialGradient(x * W, row(8), 0, x * W, row(8), W * 0.07);
    r.addColorStop(0, 'rgba(255,255,255,.9)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, W, Hh);
  }
  softboxTex = new THREE.CanvasTexture(c); softboxTex.colorSpace = THREE.SRGBColorSpace;
  return softboxTex;
}
const hdris = {}; // name → texture, or a promise while loading
let hdriPending = 0;
function loadHdri(name) {
  const h = hdris[name];
  if (h?.isTexture) return h;
  if (!h) {
    hdriPending++;
    hdris[name] = new RGBELoader().loadAsync(`/hdri/${name}.hdr`).then((t) => { hdris[name] = t; }, (e) => { console.warn('no hdri', name, e); hdris[name] = false; })
      .finally(() => { hdriPending--; envKey = ''; applyAll(); });
  }
  return null;
}
// Surface grain for the stage: a photo's light and dark around its own average, so it only
// modulates the paint. Cached per name and amount; null while the picture loads.
const grains = {};
function loadGrain(name, amount) {
  const key = name + ':' + amount, h = grains[key];
  if (h?.isTexture) return h;
  if (h === undefined) {
    hdriPending++;
    grains[key] = new THREE.ImageLoader().loadAsync(`/textures/${name}.jpg`).then((img) => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
      let mean = 0;
      for (let i = 0; i < px.length; i += 4) mean += px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
      mean /= px.length / 4;
      for (let i = 0; i < px.length; i += 4) {
        const n = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / mean;
        px[i] = px[i + 1] = px[i + 2] = Math.max(0, Math.min(255, GRAIN_MEAN * 255 * (1 + (n - 1) * 2.2 * amount)));
      }
      g.putImageData(d, 0, 0);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      grains[key] = t;
    }, (e) => { console.warn('no texture', name, e); grains[key] = false; }).finally(() => { hdriPending--; stageKey = ''; applyAll(); });
  }
  return null;
}
const GRAIN_MEAN = 0.92; // the grain's average, below white so its light specks have room
function buildEnv() {
  const usePhoto = S.scene.photoOn && photoTex;
  const k = (S.scene.meshOn ? S.scene.mesh.join() + S.scene.meshReflect : usePhoto ? '' : S.scene.bgTop + S.scene.bgBottom + S.scene.meshReflect) + (usePhoto ? photoId + ':' + S.scene.photoReflect : '');
  const L = S.scene.light;
  const hdr = S.scene.hdri && S.scene.hdri !== 'softbox' ? loadHdri(S.scene.hdri) : null; // null while it loads: the room for now
  const kk = k + (L?.on ? JSON.stringify(L) : '') + (hdr || S.scene.hdri === 'softbox' ? 'hdri:' + S.scene.hdri : '');
  if (envTex && kk === envKey) return;
  envKey = kk;
  let room;
  if (S.scene.hdri === 'softbox') {
    room = new THREE.Scene();
    room.add(new THREE.Mesh(new THREE.SphereGeometry(12, 48, 24), new THREE.MeshBasicMaterial({ map: softboxMap(), color: new THREE.Color(1.9, 1.9, 1.9), side: THREE.BackSide, toneMapped: false })));
  } else if (hdr) {
    // the studio photo on a big sphere around the device, cooled a little (the photo is warm)
    room = new THREE.Scene();
    room.add(new THREE.Mesh(new THREE.SphereGeometry(12, 48, 24), new THREE.MeshBasicMaterial({ map: hdr, color: new THREE.Color(0.9, 0.97, 1.06), side: THREE.BackSide, toneMapped: false })));
  } else room = new RoomEnvironment();
  if (S.scene.meshOn && !hdr && S.scene.hdri !== 'softbox') {
    // brand-coloured emissive panels around the room: they show up as reflections on glass/metal
    const spots = [[-4.2, 3, 0, Math.PI / 2], [4.2, 3, 0, -Math.PI / 2], [0, 3, -4.2, 0], [0, 6.2, 0, 0, true]];
    S.scene.mesh.slice(0, 4).forEach((hex, i) => {
      const [x, y, z, ry, top] = spots[i];
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(S.scene.meshReflect), side: THREE.DoubleSide, toneMapped: false });
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 4.5), mat);
      pl.position.set(x, y, z);
      if (top) pl.rotation.x = Math.PI / 2; else pl.rotation.y = ry;
      room.add(pl);
    });
  }
  if (!S.scene.meshOn && !usePhoto && !hdr && S.scene.hdri !== 'softbox' && S.scene.meshReflect > 0) {
    // plain gradient: its top and bottom colours as a soft ceiling and floor
    for (const [hex, y, rx] of [[S.scene.bgTop, 6.2, Math.PI / 2], [S.scene.bgBottom, -2, -Math.PI / 2]]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(S.scene.meshReflect * 0.5), side: THREE.DoubleSide, toneMapped: false }));
      pl.position.y = y; pl.rotation.x = rx; room.add(pl);
    }
  }
  if (usePhoto && !hdr && S.scene.hdri !== 'softbox') {
    // the photo on big panels around the device, so it shows up in glass and aluminium
    const mat = new THREE.MeshBasicMaterial({ map: photoTex, color: new THREE.Color(1, 1, 1).multiplyScalar(S.scene.photoReflect), side: THREE.DoubleSide, toneMapped: false });
    for (const [x, y, z, ry] of [[0, 2.5, -5, 0], [-5, 2.5, 0, Math.PI / 2], [5, 2.5, 0, -Math.PI / 2], [0, 2.5, 5, Math.PI]]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(9, 6), mat);
      pl.position.set(x, y, z); pl.rotation.y = ry; room.add(pl);
    }
  }
  if (L?.on) {
    // each point of the light gradient is a soft glowing disc on a sphere around the device
    for (const p of L.points) {
      const a = (p.x - 0.5) * Math.PI * 2, e = (0.5 - p.y) * Math.PI;
      const mat = new THREE.MeshBasicMaterial({ map: softDisc(), color: new THREE.Color(p.color).multiplyScalar(p.power * L.strength), transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      m.scale.setScalar(Math.max(0.05, p.size) * 9);
      m.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(4);
      m.lookAt(0, 0, 0);
      room.add(m);
    }
  }
  envTex?.dispose();
  envTex = pmrem.fromScene(room, 0.03).texture;
  scene.environment = envTex;
}
buildEnv();
const key = new THREE.DirectionalLight(0xffffff, 1.2);
key.position.set(-2, 3, 4);
scene.add(key);

const bgCanvas = document.createElement('canvas');
bgCanvas.width = 512; bgCanvas.height = 512;
const bgTex = new THREE.CanvasTexture(bgCanvas);
bgTex.colorSpace = THREE.SRGBColorSpace;
scene.background = bgTex;

const holder = new THREE.Group();
scene.add(holder);

// ───────────────────────── screen texture ─────────────────────────
// pulled a little towards the camera: some models keep their own wallpaper right behind the
// screen, and from far away the two flickered through each other
const screenMat = new THREE.MeshBasicMaterial({ toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
let screenTex = null;
let screenAspect = 0.5; // w/h of the screen mesh in device space
const orbitTarget = new THREE.Vector3();
let imageAspect = 1;
let screenLabel = 'placeholder';

function placeholderCanvas() {
  const c = document.createElement('canvas'); c.width = 1170; c.height = 2532;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, c.width, c.height);
  grd.addColorStop(0, '#d7ff3a'); grd.addColorStop(0.55, '#2dd4bf'); grd.addColorStop(1, '#0b3b4a');
  g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffffff'; g.font = '700 110px system-ui,sans-serif'; g.textAlign = 'center';
  g.fillText('Drop a screenshot', c.width / 2, c.height / 2 - 20);
  g.font = '500 60px system-ui,sans-serif'; g.globalAlpha = 0.8;
  g.fillText('or use Screen → Load image', c.width / 2, c.height / 2 + 80);
  return c;
}

function setScreenImage(source, label = 'image') {
  if (screenTex) screenTex.dispose();
  screenTex = source instanceof HTMLCanvasElement ? new THREE.CanvasTexture(source) : new THREE.Texture(source);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  screenTex.generateMipmaps = true;
  screenTex.minFilter = THREE.LinearMipmapLinearFilter;
  screenTex.center.set(0.5, 0.5);
  screenTex.needsUpdate = true;
  imageAspect = (source.naturalWidth || source.width) / (source.naturalHeight || source.height);
  screenSrc = source; softKey = '';
  screenMat.map = screenTex; screenMat.needsUpdate = true;
  screenLabel = label;
  applyScreen();
}

function loadScreenURL(url) {
  return new Promise((res, rej) => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => { setScreenImage(img, url.slice(0, 40)); res(); };
    img.onerror = () => rej(new Error('cannot load ' + url));
    img.src = url;
  });
}

// Screen blur (0..1): the picture out of focus, for a power-on (black → blurred → sharp).
// Drawn on a small canvas with a CSS blur; a tiny stretched copy underneath keeps the
// edges from fading out.
let screenSrc = null, softTex = null, softKey = '';
const softCanvas = document.createElement('canvas');
function softScreen(amount) {
  const sw = screenSrc.naturalWidth || screenSrc.videoWidth || screenSrc.width, sh = screenSrc.naturalHeight || screenSrc.videoHeight || screenSrc.height;
  const W = Math.min(960, sw), Hh = Math.max(2, Math.round(W * sh / sw));
  const k = `${amount.toFixed(3)}|${W}x${Hh}`;
  if (k === softKey && softTex) return softTex;
  softKey = k;
  if (softCanvas.width !== W || softCanvas.height !== Hh) { softCanvas.width = W; softCanvas.height = Hh; softTex?.dispose(); softTex = null; }
  const g = softCanvas.getContext('2d');
  const tiny = document.createElement('canvas'); tiny.width = 24; tiny.height = Math.max(2, Math.round(24 * Hh / W));
  tiny.getContext('2d').drawImage(screenSrc, 0, 0, tiny.width, tiny.height);
  g.filter = 'none'; g.imageSmoothingQuality = 'high'; g.drawImage(tiny, 0, 0, W, Hh);
  g.filter = `blur(${(amount * W * 0.045).toFixed(2)}px)`; g.drawImage(screenSrc, 0, 0, W, Hh); g.filter = 'none';
  if (!softTex) { softTex = new THREE.CanvasTexture(softCanvas); softTex.colorSpace = THREE.SRGBColorSpace; softTex.center.set(0.5, 0.5); }
  softTex.needsUpdate = true;
  return softTex;
}

function applyScreen() {
  if (!screenTex) return;
  const { fit, align, flipX, flipY, rotate, brightness } = S.screen;
  const tex = (S.screen.blur ?? 0) > 0.002 && screenSrc ? softScreen(Math.min(1, S.screen.blur)) : screenTex;
  if (screenMat.map !== tex) { screenMat.map = tex; screenMat.needsUpdate = true; }
  const rot = ((rotate % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const ia = swap ? 1 / imageAspect : imageAspect;
  let rx = 1, ry = 1;
  if (fit === 'cover') { if (ia > screenAspect) rx = screenAspect / ia; else ry = ia / screenAspect; }
  // crop around the centre (or keep the top of a tall page), never from a corner
  // (three's uv transform is about `center`, so a centred crop needs no offset)
  const oy = align === 'top' ? (1 - ry) / 2 : align === 'bottom' ? -(1 - ry) / 2 : 0;
  tex.center.set(0.5, 0.5);
  tex.rotation = rot * D2R;
  tex.repeat.set((flipX ? -1 : 1) * rx, (flipY ? -1 : 1) * ry);
  tex.offset.set(0, flipY ? -oy : oy);
  screenMat.color.setScalar(Math.max(0, brightness));
  tex.updateMatrix?.();
  dirty = true;
}

// ───────────────────────── device loading ─────────────────────────
const loader = new GLTFLoader();
let loadedDevice = null;
let loading = false;
let currentModel = null;
let screenMeshInfo = null;

function disposeObject(o) {
  o.traverse((n) => {
    if (n.isMesh) {
      n.geometry?.dispose();
      const ms = Array.isArray(n.material) ? n.material : [n.material];
      ms.forEach((m) => { if (m !== screenMat) { Object.values(m).forEach((v) => v?.isTexture && v.dispose()); m.dispose(); } });
    }
  });
}

function findScreenMesh(root, cfg) {
  const meshes = [];
  root.traverse((n) => n.isMesh && meshes.push(n));
  let cands = meshes;
  const s = cfg.screen || {};
  if (s.material) return meshes.filter((m) => (m.material.name || '') === s.material);
  else if (s.mesh) cands = meshes.filter((m) => m.name === s.mesh || m.parent?.name === s.mesh);
  else if (s.index != null) cands = [meshes[s.index]].filter(Boolean);
  else return [];
  let best = null, bestArea = -1;
  const box = new THREE.Box3(), size = new THREE.Vector3();
  for (const m of cands) {
    box.setFromObject(m); box.getSize(size);
    const dims = [size.x, size.y, size.z].sort((a, b) => a - b);
    const area = dims[1] * dims[2];
    if (area > bestArea) { bestArea = area; best = m; }
  }
  return best ? [best] : [];
}

function mapScreenUVs(meshes, space) {
  // planar-project the screen vertices (in `space` coordinates: x→u, y→v) onto 0..1 over the union bbox
  const v = new THREE.Vector3();
  const min = new THREE.Vector3(1e9, 1e9, 1e9), max = new THREE.Vector3(-1e9, -1e9, -1e9);
  const spaceInv = new THREE.Matrix4().copy(space.matrixWorld).invert();
  const data = meshes.map((mesh) => {
    const geo = mesh.geometry.clone();
    const pos = geo.attributes.position;
    const m = new THREE.Matrix4().multiplyMatrices(spaceInv, mesh.matrixWorld);
    const pts = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m); pts[i * 2] = v.x; pts[i * 2 + 1] = v.y;
      min.min(v); max.max(v);
    }
    return { mesh, geo, pts };
  });
  const w = max.x - min.x, h = max.y - min.y;
  for (const { mesh, geo, pts } of data) {
    const n = pts.length / 2, uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { uv[i * 2] = (pts[i * 2] - min.x) / w; uv[i * 2 + 1] = (pts[i * 2 + 1] - min.y) / h; }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    mesh.geometry = geo;
    mesh.material = screenMat;
  }
  screenAspect = w / h;
  // orbit around the middle of the screen, not the middle of the whole device (a stand
  // would otherwise push the screen off-centre)
  const c = new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2).applyMatrix4(space.matrixWorld);
  orbitTarget.copy(c);
}

// The fine grain of real anodised aluminium, from public/textures/<name>.jpg (a roughness
// photo). It is laid on by position, from three sides, so it needs no UVs from the model. It
// nudges how matte and how bright the metal is from point to point: once finely, once in
// broad soft patches, which is what makes a reflection shimmer along a surface.
const metalGrains = {};
function metalGrain(mat, opt) {
  const u = { uGrain: { value: null }, uGrainAmt: { value: 0 }, uGrainScale: { value: 1 / (opt.grainScale || 0.1) } };
  const name = opt.grain;
  const use = (t) => { u.uGrain.value = t; u.uGrainAmt.value = opt.grainAmount ?? 1; dirty = true; };
  if (metalGrains[name]?.isTexture) use(metalGrains[name]);
  else {
    hdriPending++;
    new THREE.ImageLoader().loadAsync(`/textures/${name}.jpg`).then((img) => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
      let mean = 0, dev = 0;
      for (let i = 0; i < px.length; i += 4) mean += px[i];
      mean /= px.length / 4;
      for (let i = 0; i < px.length; i += 4) dev += (px[i] - mean) ** 2;
      dev = Math.sqrt(dev / (px.length / 4)) || 1;
      // spread to the same contrast whatever the photo: one deviation = 0.17 around mid-grey
      for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = Math.max(0, Math.min(255, 127.5 + ((px[i] - mean) / dev) * 43));
      g.putImageData(d, 0, 0);
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
      metalGrains[name] = t; use(t);
    }, (e) => console.warn('no texture', name, e)).finally(() => { hdriPending--; });
  }
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrainP; varying vec3 vGrainN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGrainP = (modelMatrix * vec4(transformed, 1.0)).xyz; vGrainN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uGrain; uniform float uGrainAmt; uniform float uGrainScale;
        varying vec3 vGrainP; varying vec3 vGrainN;
        float grainAt(float k) {
          vec3 w = pow(abs(normalize(vGrainN)), vec3(4.0)); w /= w.x + w.y + w.z; vec3 p = vGrainP * k;
          return texture2D(uGrain, p.zy).r * w.x + texture2D(uGrain, p.xz).r * w.y + texture2D(uGrain, p.xy).r * w.z - 0.5;
        }
        // the same picture again, turned and at another size: laid over the first it hides the tiling
        float grainMix(float k) {
          vec3 q = vec3(0.8 * vGrainP.x - 0.6 * vGrainP.y, 0.6 * vGrainP.x + 0.8 * vGrainP.y, vGrainP.z);
          q = vec3(q.x, 0.8 * q.y - 0.6 * q.z, 0.6 * q.y + 0.8 * q.z) * 0.71 + vec3(0.37, 0.11, 0.53) / k;
          vec3 w = pow(abs(normalize(vGrainN)), vec3(4.0)); w /= w.x + w.y + w.z; vec3 p = q * k;
          float b = texture2D(uGrain, p.zy).r * w.x + texture2D(uGrain, p.xz).r * w.y + texture2D(uGrain, p.xy).r * w.z - 0.5;
          return (grainAt(k) + b) * 0.72;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float gr = (grainMix(uGrainScale) * 0.8 + grainMix(uGrainScale * 0.37) * 0.35) * uGrainAmt;
        roughnessFactor = clamp(roughnessFactor + gr * 0.5, 0.05, 1.0);
        diffuseColor.rgb *= 1.0 - gr * 0.45;`);
  };
}

// Apple-style anodised aluminium: silver, fully metallic, softly matte. Replaces the
// model's near-white materials, which read as glowing plastic under the studio light.
function applyAluminium(root, opt) {
  const alu = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(opt.color || '#c4c6ca'), metalness: 1, roughness: opt.roughness ?? 0.36,
    envMapIntensity: opt.env ?? 0.85, clearcoat: 0.15, clearcoatRoughness: 0.5, side: THREE.DoubleSide,
  });
  if (opt.grain) metalGrain(alu, opt);
  root.traverse((n) => {
    if (!n.isMesh || n.material === screenMat) return;
    const mat = n.material;
    if (!mat.color || mat.map) return;
    const hsl = {}; mat.color.getHSL(hsl);
    if (hsl.l > (opt.minLightness ?? 0.6) && hsl.s < 0.15) n.material = alu;
  });
}

async function loadDevice(id) {
  if (loading) return;
  loading = true;
  const cfg = DEVICES[id];
  const gltf = await loader.loadAsync(`/models/${cfg.file}`);
  if (currentModel) { holder.remove(currentModel); disposeObject(currentModel); }
  const orient = new THREE.Group();
  orient.add(gltf.scene);
  orient.rotation.set(...cfg.rotation.map((d) => d * D2R));
  (cfg.hide || []).forEach((re) => gltf.scene.traverse((n) => { if (re.test(n.name) || re.test(n.material?.name || '')) n.visible = false; }));
  holder.add(orient);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(orient);
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const k = 1 / Math.max(size.x, size.y, size.z);
  orient.position.sub(ctr); // center
  const wrap = new THREE.Group(); wrap.add(orient); wrap.scale.setScalar(k);
  holder.add(wrap); holder.remove(orient);
  holder.updateMatrixWorld(true);
  currentModel = wrap;
  window.__gltf = gltf;
  screenMeshInfo = null;
  const sm = findScreenMesh(wrap, cfg);
  if (sm.length) {
    mapScreenUVs(sm, holder);
    screenMeshInfo = sm.map((m) => m.name).join(',');
  }
  if (cfg.aluminium) applyAluminium(wrap, cfg.aluminium);
  for (const fx of cfg.meshFix || []) {
    wrap.traverse((n) => {
      if (!n.isMesh || n.name !== fx.mesh) return;
      if (fx.hide) { n.visible = false; return; }
      const mat = fx.unlit ? new THREE.MeshBasicMaterial({ color: new THREE.Color(fx.unlit) }) : n.material.clone();
      if (fx.color && !fx.unlit) mat.color = new THREE.Color(fx.color);
      if (fx.roughness != null) mat.roughness = fx.roughness;
      if (fx.metalness != null) mat.metalness = fx.metalness;
      if (fx.env != null) mat.envMapIntensity = fx.env;
      if (fx.front) { mat.polygonOffset = true; mat.polygonOffsetFactor = -4; mat.polygonOffsetUnits = -4; n.renderOrder = 2; }
      n.material = mat;
    });
  }
  deviceBase = measureBase(wrap);
  loadedDevice = id;
  loading = false;
  S.camera.distance = S.camera.distance; // keep user distance
  applyScreen();
  dirty = true;
  return sm;
}

// ───────────────────────── stage / studio backdrop / shadows ─────────────────────────
// The stage (plinth or shelf) sits under the device, the studio is a seamless backdrop
// around both. One soft shadow light (it lights nothing, it only casts) drops shadows on
// the top of the stage and on the studio floor and wall.
const stageGroup = new THREE.Group();
scene.add(stageGroup);
const shadowLight = new THREE.DirectionalLight(0xffffff, 0);
shadowLight.shadow.mapSize.set(2048, 2048);
shadowLight.shadow.bias = -0.0004;
Object.assign(shadowLight.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 0.5, far: 40 });
scene.add(shadowLight, shadowLight.target);
// Rim light: a small cool lamp low behind the device. An environment reflects the same in
// every point of a flat surface; a lamp this close does not, so brushed metal gets a sheen
// that runs along it (the stand's foot goes from a glow at the back to dark at the front).
const rimLight = new THREE.PointLight(0xdcecf8, 0, 0, 2);
scene.add(rimLight);
let deviceBase = null; // where the device touches the ground: { y, x, z, w, d }
let stageKey = '';
let wallTex = null, wallAspect = 16 / 9, wallVideo = null, wallMat = null;

function measureBase(root) {
  const meshes = [];
  root.traverse((n) => {
    if (!n.isMesh) return;
    for (let p = n; p; p = p.parent) if (!p.visible) return;
    meshes.push(n);
  });
  const v = new THREE.Vector3();
  let minY = Infinity;
  for (const m of meshes) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); if (v.y < minY) minY = v.y; }
  }
  // the footprint: everything within a hair of the lowest point
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const m of meshes) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      if (v.y > minY + 0.012) continue;
      if (v.x < x0) x0 = v.x; if (v.x > x1) x1 = v.x; if (v.z < z0) z0 = v.z; if (v.z > z1) z1 = v.z;
    }
  }
  return { y: minY, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
}

const mixLin = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), Math.max(0, Math.min(1, t)));
// The backdrop's colours, computed along its profile (v = 0 at the front of the floor, 1 at
// the top of the wall): the floor is lighter, the wall is brightest near the floor and
// falls off upwards, and a wide soft glow sits behind the device. Done in a shader, so the
// gradient has no banding.
function cycMaterial(sd, vFloor, vWall, v0, vUnit, ao = 0) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      cWall: { value: new THREE.Color(sd.color) }, cFloor: { value: mixLin(sd.color, '#ffffff', 0.6) },
      vv: { value: new THREE.Vector4(vFloor, vWall, v0, vUnit) }, glow: { value: sd.glow }, side: { value: sd.lightX ?? 0 }, ao: { value: ao },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // color is the wall at the device's level. Above it the wall falls off into shade, and
    // the light comes from one side (lightX: + from the right, - from the left)
    fragmentShader: `varying vec2 vUv; uniform vec3 cWall, cFloor; uniform vec4 vv; uniform float glow, side, ao;
      void main(){
        float v = vUv.y, h = (v - vv.z) / vv.w;
        // glow > 0: the wall falls into shade upwards. glow < 0: the other way, the wall is
        // lightest at the top (cWall) and a little darker down at the device
        float up = smoothstep(-0.4, 3.0, h);
        vec3 wall = cWall * (glow >= 0.0 ? mix(1.0, 0.58, clamp(up * glow, 0.0, 1.0)) : mix(1.0 + 0.42 * max(glow, -1.0), 1.0, smoothstep(-0.3, 1.6, h)));
        vec3 c = mix(cFloor, wall, smoothstep(vv.x, vv.y, v));
        float x = (vUv.x - 0.5) * 44.0 / 2.2;
        c *= 1.0 + 0.2 * side * x / (1.0 + abs(x));
        // a shelf on the wall: shade gathers in the corner above it and hangs under it
        c *= 1.0 - ao * (h > 0.0 ? 0.34 * exp(-h / 0.07) : 0.3 * exp(h / 0.5));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

function applyStage() {
  const st = S.scene.stage, sd = S.scene.studio, sh = S.scene.shadow;
  const studioOn = sd.on && !S.scene.transparent;
  const rim = S.scene.rim;
  rimLight.intensity = deviceBase ? rim.power : 0;
  if (deviceBase) rimLight.position.set(deviceBase.x + rim.x, deviceBase.y + rim.y, deviceBase.z - deviceBase.d / 2 - rim.z);
  const grain = st.type !== 'none' && st.texture && st.textureAmount > 0 ? loadGrain(st.texture, st.textureAmount) : null;
  const k = JSON.stringify([st, sd, sh, studioOn, loadedDevice, sd.wallImage && wallTex ? wallAspect : 0, !!grain]);
  if (k === stageKey) return;
  stageKey = k;
  for (const o of [...stageGroup.children]) {
    stageGroup.remove(o); o.geometry?.dispose();
    for (const m of [o.material].flat()) if (m && m !== wallMat) { if (m.map && m.map !== wallTex) m.map.dispose(); /* grain clones share the cached picture */ m.dispose(); }
  }
  const on = (st.type !== 'none' || studioOn) && !!deviceBase;
  shadowLight.castShadow = on && sh.strength > 0;
  currentModel?.traverse((n) => { if (n.isMesh) n.castShadow = on; });
  if (!on) return;
  const b = deviceBase, top = b.y;
  const cz = b.z + (st.offsetZ || 0);
  const shadowMat = () => new THREE.ShadowMaterial({ color: 0x000000, opacity: Math.min(1, sh.strength), transparent: true, depthWrite: false });
  let floorY = top, backZ = null;
  if (st.type !== 'none') {
    // Painted, not lit: under a big soft top light the top of a white block is white and its
    // sides fall into a cooler grey. shade = how dark the side facing the camera is; the side
    // towards the key light (left) stays light. Faces: +x, -x, +y, -y, +z, -z.
    const c = new THREE.Color(st.color), sh0 = st.shade ?? 0.62, cool = new THREE.Color(0.9, 0.965, 1);
    // shade is how light the face looks (0.6 = 60% as bright on screen), hence the power
    const lift = grain ? 1 / GRAIN_MEAN ** 2.2 : 1, tile = Math.max(0.05, st.textureScale || 0.5);
    const tone = (k) => (k >= 1 ? c.clone() : c.clone().multiply(cool).multiplyScalar((k / 0.965) ** 2.2));
    // the paint goes into vertex colours, so a rounded edge blends the two faces it joins
    const tones = { px: tone((1 + sh0) / 2), nx: tone(1), py: tone(1), ny: tone(sh0 * 0.7), pz: tone(sh0), nz: tone(sh0) };
    const face = (w, h) => {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(lift, lift, lift), toneMapped: false, vertexColors: true });
      if (grain) {
        m.map = grain.clone(); m.map.repeat.set(w / tile, h / tile); m.map.needsUpdate = true;
        // the same picture twice, the second turned and at another size, so no tile repeats
        m.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
            vec4 gA = texture2D(map, vMapUv);
            vec4 gB = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * vMapUv * 0.71 + vec2(0.37, 0.11));
            float gM = ${(GRAIN_MEAN ** 2.2).toFixed(4)};
            diffuseColor.rgb *= max(vec3(0.0), gM + (gA.rgb - gM + gB.rgb - gM) * 0.72);`);
        };
      }
      return m;
    };
    const { width: W, height: H, depth: D } = st;
    const bevel = Math.min(st.bevel || 0, W / 2, H / 2, D / 2);
    const geo = bevel > 0 ? new RoundedBoxGeometry(W, H, D, 5, bevel) : new THREE.BoxGeometry(W, H, D);
    const pos = geo.attributes.position, nor = geo.attributes.normal, col = new Float32Array(pos.count * 3);
    const low = (1 - Math.min(0.9, st.falloff || 0)) ** 2.2, v = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
      v.setRGB(0, 0, 0);
      for (const [n, a, bq] of [[nx, tones.px, tones.nx], [ny, tones.py, tones.ny], [nz, tones.pz, tones.nz]]) { const t = n > 0 ? a : bq, w = n * n; v.r += t.r * w; v.g += t.g * w; v.b += t.b * w; }
      // the sides darken towards the bottom; the top and the underside stay even
      const down = (1 - ny * ny) * (0.5 - pos.getY(i) / H);
      v.multiplyScalar(1 + (low - 1) * Math.max(0, Math.min(1, down)));
      col[i * 3] = v.r; col[i * 3 + 1] = v.g; col[i * 3 + 2] = v.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const box = new THREE.Mesh(geo, [face(D, H), face(D, H), face(W, D), face(W, D), face(W, H), face(W, H)]);
    box.position.set(b.x, top - st.height / 2, cz);
    box.castShadow = st.type === 'plinth'; // a shelf throws no shadow down the wall: the light is all around
    stageGroup.add(box);
    // the device's shadow on the top surface
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(st.width, st.depth), shadowMat());
    cap.rotation.x = -Math.PI / 2; cap.position.set(b.x, top + 0.0006, cz);
    cap.receiveShadow = true; cap.renderOrder = 2;
    stageGroup.add(cap);
    floorY = st.type === 'shelf' ? top - 3.2 : top - st.height;
    if (st.type === 'shelf') backZ = cz - st.depth / 2;
  }
  if ((sh.contact ?? 0) > 0) {
    // Contact shadow: where the foot touches, almost no light gets in. A tight dark seam
    // around the footprint and a wider, fainter halo, painted on a small plane under it.
    const pad = 0.16, pw = b.w + pad * 2, pd = b.d + pad * 2, px = 512 / pw;
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = Math.max(8, Math.round(pd * px));
    const g = cv.getContext('2d');
    const foot = (grow, blur, a) => {
      g.filter = `blur(${(blur * px).toFixed(1)}px)`; g.fillStyle = `rgba(0,0,0,${a})`;
      g.beginPath(); g.roundRect((pad - grow) * px, (pad - grow) * px, (b.w + grow * 2) * px, (b.d + grow * 2) * px, 0.02 * px); g.fill();
    };
    foot(0.03, 0.055, 0.42); foot(0.004, 0.012, 0.9);
    g.filter = 'none';
    const tex = new THREE.CanvasTexture(cv);
    const seam = new THREE.Mesh(new THREE.PlaneGeometry(pw, pd), new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: Math.min(1, sh.contact), depthWrite: false, toneMapped: false }));
    seam.rotation.x = -Math.PI / 2; seam.position.set(b.x, top + 0.0012, b.z);
    seam.renderOrder = 2;
    stageGroup.add(seam);
  }
  // light from above and a little in front: az turns it around the device, el lifts it
  const az = sh.azimuth * D2R, el = sh.elevation * D2R;
  shadowLight.target.position.set(b.x, (top + floorY) / 2, cz);
  shadowLight.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(16).add(shadowLight.target.position);
  shadowLight.shadow.radius = 2 + 9 * sh.softness;
  shadowLight.shadow.blurSamples = 20;
  shadowLight.shadow.needsUpdate = true;
  if (!studioOn) return;
  // profile of the backdrop in (z, y): floor → quarter-round sweep → wall
  const wallZ = backZ ?? b.z - sd.wall, R = st.type === 'shelf' ? 0.6 : Math.min(0.9, sd.wall * 0.45), FRONT = 18, UP = 18, HALF = 22;
  const pts = [[wallZ + FRONT, floorY], [wallZ + R, floorY]];
  for (let i = 1; i <= 16; i++) { const a = (-90 - (90 * i) / 16) * D2R; pts.push([wallZ + R + Math.cos(a) * R, floorY + R + Math.sin(a) * R]); }
  pts.push([wallZ, floorY + UP]);
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = len[len.length - 1];
  const pos = [], uv = [], idx = [];
  pts.forEach(([z, y], i) => {
    pos.push(b.x - HALF, y, z, b.x + HALF, y, z); uv.push(0, len[i] / total, 1, len[i] / total);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const vOf = (y) => (len[len.length - 2] + (y - floorY - R)) / total; // v of a height on the wall
  const cyc = new THREE.Mesh(geo, cycMaterial(sd, len[1] / total, len[len.length - 2] / total, vOf(top), 1 / total, st.type === 'shelf' ? sh.occlusion ?? 0 : 0));
  cyc.frustumCulled = false;
  stageGroup.add(cyc);
  const cycShadow = new THREE.Mesh(geo.clone(), shadowMat());
  // drawn by another shader than the backdrop itself, so pull it forward a little: at the
  // very same depth the two would flicker
  Object.assign(cycShadow.material, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  cycShadow.receiveShadow = true; cycShadow.renderOrder = 3; cycShadow.frustumCulled = false;
  stageGroup.add(cycShadow);
  if (sd.wallImage && wallTex) {
    // a picture or video on the wall behind the device; shadows still fall on it
    wallMat ??= new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, depthWrite: false });
    wallMat.map = wallTex; wallMat.needsUpdate = true;
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(sd.imageWidth, sd.imageWidth / wallAspect), wallMat);
    pic.position.set(b.x, orbitTarget.y + sd.imageY, wallZ + 0.004);
    pic.renderOrder = 1;
    stageGroup.add(pic);
  }
}
// a picture (image, canvas) or a playing <video> for the studio's back wall
function setWall(source) {
  wallTex?.dispose();
  if (wallVideo && wallVideo !== source) { wallVideo.pause(); wallVideo = null; }
  if (!source) { wallTex = null; S.scene.studio.wallImage = false; return; }
  const isVideo = source instanceof HTMLVideoElement;
  wallTex = isVideo ? new THREE.VideoTexture(source) : new THREE.Texture(source);
  wallTex.colorSpace = THREE.SRGBColorSpace; wallTex.needsUpdate = true;
  wallAspect = isVideo ? source.videoWidth / source.videoHeight : (source.naturalWidth || source.width) / (source.naturalHeight || source.height);
  wallVideo = isVideo ? source : null;
  if (wallMat) { wallMat.map = wallTex; wallMat.needsUpdate = true; }
  S.scene.studio.wallImage = true; S.scene.studio.on = true; S.scene.meshOn = false; S.scene.photoOn = false;
}
function loadWallURL(url, video = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url)) {
  return new Promise((res, rej) => {
    if (video) {
      const v = document.createElement('video');
      Object.assign(v, { muted: true, loop: true, playsInline: true, crossOrigin: 'anonymous', src: url });
      v.onloadeddata = () => { setWall(v); v.play(); applyAll(); res(); };
      v.onerror = () => rej(new Error('cannot load ' + url));
    } else {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { setWall(img); applyAll(); res(); };
      img.onerror = () => rej(new Error('cannot load ' + url));
      img.src = url;
    }
  });
}

// ───────────────────────── apply state → scene ─────────────────────────
let dirty = true;
let aspectNow = ASPECTS[S.aspect];

function drawBackground() {
  const g = bgCanvas.getContext('2d'), W = bgCanvas.width, H = bgCanvas.height;
  if (S.scene.meshOn) {
    // same layers as .mock on the site: a 155deg base gradient and two soft brand glows
    const [g1, g2, b1, b2] = S.scene.mesh;
    const a = 155 * D2R, dx = Math.sin(a) * W / 2, dy = -Math.cos(a) * H / 2;
    const base = g.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy);
    base.addColorStop(0, b1); base.addColorStop(1, b2);
    g.globalAlpha = 1; g.fillStyle = base; g.fillRect(0, 0, W, H);
    const [x1, y1, x2, y2] = S.scene.meshPos;
    for (const [c, cx, cy, rx, ry, op, end] of [[g1, x1, y1, 0.55, 0.65, 0.42, 0.72], [g2, x2, y2, 0.5, 0.6, 0.3, 0.7]]) {
      g.save(); g.translate(cx * W, cy * H); g.scale(rx * W, ry * H);
      const r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      r.addColorStop(0, c); r.addColorStop(end, c + '00');
      g.globalAlpha = op; g.fillStyle = r; g.fillRect(-2, -2, 4, 4); g.restore();
    }
    g.globalAlpha = 1;
  } else {
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, S.scene.bgTop); grd.addColorStop(1, S.scene.bgBottom);
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
  }
  bgTex.needsUpdate = true;
  let bg = bgTex;
  if (S.scene.photoOn && photoTex) {
    // cover the frame, like background-size: cover
    const fa = ASPECTS[S.aspect];
    if (photoAspect > fa) photoTex.repeat.set(fa / photoAspect, 1); else photoTex.repeat.set(1, photoAspect / fa);
    photoTex.offset.set((1 - photoTex.repeat.x) / 2, (1 - photoTex.repeat.y) / 2);
    bg = photoTex;
  }
  scene.background = S.scene.transparent ? null : bg;
}
function setPhoto(img) {
  photoTex?.dispose();
  photoTex = new THREE.Texture(img); photoTex.colorSpace = THREE.SRGBColorSpace; photoTex.needsUpdate = true;
  photoAspect = img.naturalWidth / img.naturalHeight; photoId++;
  S.scene.photoOn = true; S.scene.meshOn = false;
}
function clearPhoto() { photoTex?.dispose(); photoTex = null; S.scene.photoOn = false; photoId++; }

const tmpQ = new THREE.Quaternion();
function applyCamera() {
  const c = S.camera;
  const az = c.azimuth * D2R, el = c.elevation * D2R;
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  camera.position.copy(dir).multiplyScalar(c.distance).add(orbitTarget);
  camera.up.set(0, 1, 0);
  camera.lookAt(orbitTarget);
  camera.rotateZ(c.roll * D2R);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
  const pan = right.multiplyScalar(c.panX).add(up.multiplyScalar(c.panY));
  camera.position.add(pan);
  camera.fov = 2 * Math.atan(12 / c.focal) / D2R; // 36x24mm sensor, vertical
  camera.aspect = aspectNow;
  camera.updateProjectionMatrix();
}

function applyBlur() {
  const b = S.blur, u = blurPass.material.uniforms;
  u.uBandOn.value = b.enabled ? 1 : 0;
  u.uMaxBlur.value = b.maxBlur;
  u.uSamples.value = MAX_SAMPLES; // smooth at full quality, and still fast
  // Smart angle: the sharp band turns with the device (Angle Z)
  if (b.smartAngle) b.angle = Math.max(-45, Math.min(45, S.camera.roll));
  u.uFocusX.value = b.focusX ?? 0.5; u.uFocusY.value = b.focusPos; u.uFocusSize.value = b.focusSize; u.uAngle.value = b.angle * D2R;
  u.uTopS.value = b.topStrength; u.uTopZ.value = b.topSize ?? 0; u.uTopF.value = b.topFalloff; u.uTopC.value = b.topCurve;
  u.uBotS.value = b.bottomStrength; u.uBotZ.value = b.bottomSize ?? 0; u.uBotF.value = b.bottomFalloff; u.uBotC.value = b.bottomCurve;
  u.uDofOn.value = b.dof ? 1 : 0;
  u.uDofFocus.value = Math.max(0.05, S.camera.distance + b.dofFocusOffset);
  u.uDofStrength.value = b.dofStrength;
  u.uExposure.value = S.scene.exposure;
  u.uGrain.value = S.scene.grain;
}

const TONES = { None: THREE.NoToneMapping, ACES: THREE.ACESFilmicToneMapping, AgX: THREE.AgXToneMapping, Neutral: THREE.NeutralToneMapping };
function applyScene() {
  drawBackground();
  buildEnv();
  scene.environmentIntensity = S.scene.envIntensity;
  scene.environmentRotation.y = S.scene.envRotation * D2R;
  scene.backgroundRotation?.set(0, 0, 0);
  key.intensity = S.scene.keyLight;
  renderer.toneMapping = TONES[S.scene.tone] ?? THREE.NoToneMapping;
  applyStage();
}

function layout() {
  const stage = document.getElementById('stage').getBoundingClientRect();
  const pad = 24;
  const aw = stage.width - pad * 2, ah = stage.height - pad * 2;
  aspectNow = ASPECTS[S.aspect];
  let w = aw, h = aw / aspectNow;
  if (h > ah) { h = ah; w = ah * aspectNow; }
  frame.style.width = Math.floor(w) + 'px'; frame.style.height = Math.floor(h) + 'px';
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(Math.floor(w), Math.floor(h), false);
  const bs = renderer.getDrawingBufferSize(new THREE.Vector2());
  blurPass.setSize(bs.x, bs.y);
  dirty = true;
}

function applyAll() {
  if (DEVICES[S.device] && loadedDevice !== S.device && !loading) {
    loadDevice(S.device).then(() => { if (S.device !== loadedDevice) applyAll(); });
  }
  if (aspectNow !== ASPECTS[S.aspect]) layout();
  applyScene(); applyCamera(); applyBlur(); applyScreen();
  dirty = true;
}

// ───────────────────────── render loop / export ─────────────────────────
function renderNow() {
  blurPass.material.uniforms.uTime.value = 0;
  blurPass.render(scene, camera);
}
function tick() {
  if (wallVideo && S.scene.studio.wallImage && S.scene.studio.on) dirty = true; // a playing wall video
  if (dirty && currentModel) { dirty = false; renderNow(); }
  requestAnimationFrame(tick);
}

function exportDataURL(width = S.export.width) {
  const W = Math.round(width), H = Math.round(width / ASPECTS[S.aspect]);
  // supersample: render at ss× and downscale, which removes the stair-stepping on edges
  const max = renderer.capabilities.maxTextureSize;
  const ss = Math.max(1, Math.min(S.export.supersample ?? 2, Math.floor(max / Math.max(W, H))));
  const dpr = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(W * ss, H * ss, false);
  blurPass.setSize(W * ss, H * ss);
  applyCamera();
  renderNow();
  let src = canvas, sw = W * ss, sh = H * ss;
  while (sw / 2 >= W) { // halve step by step so the box filter averages every sample
    const c = document.createElement('canvas'); c.width = Math.max(W, sw / 2); c.height = Math.max(H, sh / 2);
    const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height); src = c; sw = c.width; sh = c.height;
  }
  const url = (src === canvas ? canvas : src).toDataURL('image/png');
  renderer.setPixelRatio(dpr);
  layout();
  return url;
}
// Center: moves Position X/Y so the device's silhouette (its bounding box in the frame)
// sits in the middle. Measured on a small transparent render without blur, a few passes
// because perspective makes one step slightly off.
function silhouetteBox() {
  const W = 320, H = Math.round(W / ASPECTS[S.aspect]);
  const keep = { t: S.scene.transparent, b: S.blur.enabled, d: S.blur.dof };
  S.scene.transparent = true; S.blur.enabled = false; S.blur.dof = false;
  applyScene(); applyBlur();
  const dpr = renderer.getPixelRatio();
  renderer.setPixelRatio(1); renderer.setSize(W, H, false); blurPass.setSize(W, H);
  applyCamera(); renderNow();
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] > 96) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  S.scene.transparent = keep.t; S.blur.enabled = keep.b; S.blur.dof = keep.d;
  renderer.setPixelRatio(dpr); layout(); applyAll();
  return x1 < 0 ? null : { x: (x0 + x1 + 1) / 2 / W - 0.5, y: 0.5 - (y0 + y1 + 1) / 2 / H, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / H };
}
function centerObject() {
  for (let i = 0; i < 4; i++) {
    const b = silhouetteBox();
    if (!b || (Math.abs(b.x) < 0.004 && Math.abs(b.y) < 0.004)) break;
    // half the visible frame at the orbit distance, in world units
    const halfH = S.camera.distance * Math.tan((camera.fov * D2R) / 2), halfW = halfH * camera.aspect;
    S.camera.panX = +(S.camera.panX + b.x * 2 * halfW).toFixed(4);
    S.camera.panY = +(S.camera.panY + b.y * 2 * halfH).toFixed(4);
    applyCamera();
  }
  applyAll();
  return { panX: S.camera.panX, panY: S.camera.panY, box: silhouetteBox() };
}
// Place: puts the device's silhouette at a spot of the frame. x, y = its centre (-0.5..0.5
// from the frame centre, y up), h = its height as a share of the frame height (optional,
// changes Distance). Used to lay out several devices rendered one by one into one picture.
function placeObject({ x = 0, y = 0, h } = {}) {
  for (let i = 0; i < 6; i++) {
    const b = silhouetteBox();
    if (!b) break;
    if (h && b.h < 0.995) S.camera.distance = +(S.camera.distance * (b.h / h)).toFixed(4);
    else if (h) S.camera.distance = +(S.camera.distance * 1.3).toFixed(4); // clipped: back off first
    const halfH = S.camera.distance * Math.tan((camera.fov * D2R) / 2), halfW = halfH * camera.aspect;
    S.camera.panX = +(S.camera.panX + (b.x - x) * 2 * halfW).toFixed(4);
    S.camera.panY = +(S.camera.panY + (b.y - y) * 2 * halfH).toFixed(4);
    applyCamera();
  }
  applyAll();
  return { camera: { ...S.camera }, box: silhouetteBox() };
}
function downloadPNG() {
  const a = document.createElement('a');
  a.href = exportDataURL(); a.download = `mockup-${S.device}-${Date.now()}.png`; a.click();
}

// ───────────────────────── pane ─────────────────────────
// Cases (when the site API is up) sits on top; below it two tabs: Thing (the device and
// the camera on it) and Skybox (what is behind it and reflects in it).
const pane = new Pane({ container: document.getElementById('pane'), title: 'Mockup Studio' });
const tabs = pane.addTab({ pages: [{ title: 'Thing' }, { title: 'Skybox' }] });
const [thing, sky] = tabs.pages;
const deviceText = (v) => `${v.label}  ·  ${v.shot[0]}×${v.shot[1]}  ·  ${v.ratio}`;

const fDev = thing.addFolder({ title: 'Device' });
fDev.addBinding(S, 'device', { label: 'Model', options: Object.fromEntries(Object.entries(DEVICES).map(([k, v]) => [deviceText(v), k])) });
const aspectBinding = fDev.addBinding(S, 'aspect', { label: 'Aspect', options: Object.fromEntries(Object.keys(ASPECTS).map((k) => [k, k])) });
fDev.addBinding(S.anim, 'enabled', { label: 'Animate' });

const fCam = thing.addFolder({ title: 'Camera' });
fCam.addBinding(S.camera, 'elevation', { label: 'Angle X', min: -89, max: 89, step: 0.5 });
fCam.addBinding(S.camera, 'azimuth', { label: 'Angle Y', min: -180, max: 180, step: 0.5 });
fCam.addBinding(S.camera, 'roll', { label: 'Angle Z', min: -90, max: 90, step: 0.5 });
fCam.addBinding(S.camera, 'focal', { label: 'Lens (mm)', min: 12, max: 300, step: 1 });
fCam.addBinding(S.camera, 'distance', { label: 'Distance', min: 0.25, max: 8, step: 0.01 });
fCam.addBinding(S.camera, 'panX', { label: 'Position X', min: -1.5, max: 1.5, step: 0.005 });
fCam.addBinding(S.camera, 'panY', { label: 'Position Y', min: -1.5, max: 1.5, step: 0.005 });
fCam.addButton({ title: 'Center in frame' }).on('click', () => {
  centerObject(); quietRefresh(); hooks.forEach((h) => h({ target: { key: 'panX' } }));
});

const fBlur = thing.addFolder({ title: 'Blur' });
fBlur.addBinding(S.blur, 'enabled', { label: 'Enabled' });
fBlur.addBinding(S.blur, 'maxBlur', { label: 'Strength', min: 0, max: 0.2, step: 0.001 });
fBlur.addBinding(S.blur, 'focusSize', { label: 'Size', min: 0, max: 1.5, step: 0.005 });
fBlur.addBinding(S.blur, 'focusX', { label: 'Position X', min: 0, max: 1, step: 0.005 });
fBlur.addBinding(S.blur, 'focusPos', { label: 'Position Y', min: 0, max: 1, step: 0.005 });
const angleBinding = fBlur.addBinding(S.blur, 'angle', { label: 'Angle', min: -45, max: 45, step: 0.25 });
fBlur.addBinding(S.blur, 'smartAngle', { label: 'Smart angle' });
const fTop = fBlur.addFolder({ title: 'Top' });
fTop.addBinding(S.blur, 'topStrength', { label: 'Strength', min: 0, max: 2, step: 0.01 });
fTop.addBinding(S.blur, 'topSize', { label: 'Size', min: -0.5, max: 1, step: 0.005 });
const fBot = fBlur.addFolder({ title: 'Bottom' });
fBot.addBinding(S.blur, 'bottomStrength', { label: 'Strength', min: 0, max: 2, step: 0.01 });
fBot.addBinding(S.blur, 'bottomSize', { label: 'Size', min: -0.5, max: 1, step: 0.005 });
const fDof = fBlur.addFolder({ title: 'Depth of field (3D)', expanded: false });
fDof.addBinding(S.blur, 'dof', { label: 'Enabled' });
fDof.addBinding(S.blur, 'dofFocusOffset', { label: 'Focus offset', min: -2, max: 2, step: 0.005 });
fDof.addBinding(S.blur, 'dofStrength', { label: 'Strength', min: 0, max: 3, step: 0.01 });

// Stage: what the device stands on. Switching the type loads that type's usual size.
const fStage = thing.addFolder({ title: 'Stage', expanded: false });
const presetUI = { preset: '' };
fStage.addBinding(presetUI, 'preset', { label: 'Preset', options: { '—': '', ...Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [v.label, k])) } }).on('change', (ev) => {
  const p = PRESETS[ev.value]; if (!p || programmatic) return;
  setState({ ...structuredClone(p.state), camera: { ...p.to } });
  hooks.forEach((h) => h({ target: { key: 'preset' } }));
});
fStage.addBinding(S.scene.stage, 'type', { label: 'Type', options: { None: 'none', Plinth: 'plinth', Shelf: 'shelf' } }).on('change', (ev) => {
  if (programmatic) return;
  Object.assign(S.scene.stage, STAGE_DEFAULTS[ev.value] || {}); quietRefresh(); syncPane(); applyAll();
});
const stageDims = [
  fStage.addBinding(S.scene.stage, 'width', { label: 'Width', min: 0.2, max: 20, step: 0.01 }),
  fStage.addBinding(S.scene.stage, 'depth', { label: 'Depth', min: 0.1, max: 4, step: 0.01 }),
  fStage.addBinding(S.scene.stage, 'height', { label: 'Height', min: 0.02, max: 4, step: 0.01 }),
  fStage.addBinding(S.scene.stage, 'offsetZ', { label: 'Shift back/front', min: -1, max: 1, step: 0.005 }),
  fStage.addBinding(S.scene.stage, 'color', { label: 'Colour', view: 'color' }),
  fStage.addBinding(S.scene.stage, 'shade', { label: 'Side shade', min: 0.2, max: 1, step: 0.01 }),
  fStage.addBinding(S.scene.stage, 'bevel', { label: 'Round edges', min: 0, max: 0.08, step: 0.001 }),
  fStage.addBinding(S.scene.stage, 'falloff', { label: 'Darker to bottom', min: 0, max: 0.6, step: 0.01 }),
  fStage.addBinding(S.scene.stage, 'texture', { label: 'Surface', options: { 'Flat paint': '', 'Matte plaster': 'stucco' } }),
  fStage.addBinding(S.scene.stage, 'textureAmount', { label: 'Grain', min: 0, max: 3, step: 0.05 }),
  fStage.addBinding(S.scene.stage, 'textureScale', { label: 'Grain size', min: 0.1, max: 2, step: 0.01 }),
];
const fShadow = fStage.addFolder({ title: 'Shadows' });
fShadow.addBinding(S.scene.shadow, 'strength', { label: 'Strength', min: 0, max: 1, step: 0.01 });
fShadow.addBinding(S.scene.shadow, 'softness', { label: 'Softness', min: 0, max: 3, step: 0.01 });
fShadow.addBinding(S.scene.shadow, 'contact', { label: 'Contact', min: 0, max: 1, step: 0.01 });
fShadow.addBinding(S.scene.shadow, 'occlusion', { label: 'Corner shade', min: 0, max: 1, step: 0.01 });
fShadow.addBinding(S.scene.shadow, 'azimuth', { label: 'Light around', min: -180, max: 180, step: 1 });
fShadow.addBinding(S.scene.shadow, 'elevation', { label: 'Light height', min: 10, max: 89, step: 1 });

const fScr = thing.addFolder({ title: 'Screen', expanded: false });
const loadImageBtn = fScr.addButton({ title: 'Load image…' });
loadImageBtn.on('click', () => fileInput.click());
fScr.addBinding(S.screen, 'align', { label: 'Crop align', options: { Center: 'center', Top: 'top', Bottom: 'bottom' } });
fScr.addBinding(S.screen, 'brightness', { label: 'Brightness', min: 0, max: 1.5, step: 0.01 });
fScr.addBinding(S.screen, 'blur', { label: 'Blur (power-on)', min: 0, max: 1, step: 0.01 });
fScr.addBinding(S.screen, 'fit', { label: 'Fit', options: { Cover: 'cover', Stretch: 'stretch' } });
fScr.addBinding(S.screen, 'rotate', { label: 'Rotate', options: { '0°': 0, '90°': 90, '180°': 180, '270°': 270 } });
fScr.addBinding(S.screen, 'flipX', { label: 'Flip X' });
fScr.addBinding(S.screen, 'flipY', { label: 'Flip Y' });

const fLight = thing.addFolder({ title: 'Light', expanded: false });
fLight.addBinding(S.scene, 'envIntensity', { label: 'Env light', min: 0, max: 4, step: 0.01 });
fLight.addBinding(S.scene, 'keyLight', { label: 'Key light', min: 0, max: 5, step: 0.01 });
fLight.addBinding(S.scene.rim, 'power', { label: 'Rim light', min: 0, max: 6, step: 0.01 });
fLight.addBinding(S.scene.rim, 'x', { label: 'Rim side', min: -1.5, max: 1.5, step: 0.01 });
fLight.addBinding(S.scene.rim, 'y', { label: 'Rim height', min: 0, max: 1.5, step: 0.01 });
fLight.addBinding(S.scene.rim, 'z', { label: 'Rim behind', min: -1, max: 2, step: 0.01 });
fLight.addBinding(S.scene, 'exposure', { label: 'Exposure', min: 0.2, max: 3, step: 0.01 });
fLight.addBinding(S.scene, 'tone', { label: 'Tone map', options: { None: 'None', ACES: 'ACES', AgX: 'AgX', Neutral: 'Neutral' } });
fLight.addBinding(S.scene, 'grain', { label: 'Grain', min: 0, max: 8, step: 0.1 });

const fExp = thing.addFolder({ title: 'Export' });
fExp.addBinding(S.export, 'width', { label: 'Width px', min: 800, max: 6000, step: 100 });
fExp.addButton({ title: 'Download PNG' }).on('click', downloadPNG);
fExp.addButton({ title: 'Save preset (JSON)' }).on('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' }));
  a.download = 'mockup-preset.json'; a.click();
});
fExp.addButton({ title: 'Load preset…' }).on('click', () => presetInput.click());
fExp.addButton({ title: 'Reset all' }).on('click', () => { setState(structuredClone(DEFAULTS)); });

// Skybox, in two parts: the background (what you see behind the device, can be switched off)
// and the lighting (what the device reflects: the background's colours and/or a light gradient
// of points you add, move and remove)
let caseMode = false, caseBgOff = false;
const skyUI = {
  get bg() { return S.scene.studio.on ? 'studio' : S.scene.photoOn && photoTex ? 'photo' : S.scene.meshOn ? 'mesh' : 'plain'; },
  set bg(v) { S.scene.studio.on = v === 'studio'; S.scene.meshOn = v === 'mesh'; S.scene.photoOn = v === 'photo' && !!photoTex; if (v === 'photo' && !photoTex) photoInput.click(); },
  // in case mode the site draws the background in CSS and the render is always transparent:
  // the switch then shows or hides it in the preview
  get show() { return caseMode ? !caseBgOff : !S.scene.transparent; },
  set show(v) { if (caseMode) { caseBgOff = !v; frame.classList.toggle('no-bg', caseBgOff); } else S.scene.transparent = !v; },
  get reflect() { return skyUI.bg === 'photo' ? S.scene.photoReflect : S.scene.meshReflect; },
  set reflect(v) { if (skyUI.bg === 'photo') S.scene.photoReflect = v; else S.scene.meshReflect = v; },
};
const fBg = sky.addFolder({ title: 'Background' });
const showBinding = fBg.addBinding(skyUI, 'show', { label: 'Show' });
const bgBinding = fBg.addBinding(skyUI, 'bg', { label: 'Type', options: { 'Mesh gradient': 'mesh', Photo: 'photo', Gradient: 'plain', 'Studio (seamless backdrop)': 'studio' } });
const meshColors = ['Glow 1', 'Glow 2', 'Base 1', 'Base 2'].map((n, i) => fBg.addBinding(S.scene.mesh, i, { label: n, view: 'color' }));
const meshHint = fBg.addBlade({ view: 'text', label: 'Glows', parse: (v) => v, value: 'drag the dots in the preview', disabled: true });
const photoBtns = [
  fBg.addButton({ title: 'Upload photo…' }).on('click', () => photoInput.click()),
  fBg.addButton({ title: 'Remove photo' }).on('click', () => { clearPhoto(); S.scene.meshOn = true; pane.refresh(); syncPane(); applyAll(); }),
];
const plainColors = [fBg.addBinding(S.scene, 'bgTop', { label: 'Top', view: 'color' }), fBg.addBinding(S.scene, 'bgBottom', { label: 'Bottom', view: 'color' })];

// studio: a seamless backdrop in one colour; a picture or video can hang on its back wall
const studioCtl = [
  fBg.addBinding(S.scene.studio, 'color', { label: 'Colour', view: 'color' }),
  fBg.addBinding(S.scene.studio, 'glow', { label: 'Shade upwards (− = lighter at top)', min: -1, max: 2, step: 0.01 }),
  fBg.addBinding(S.scene.studio, 'lightX', { label: 'Light from side', min: -1, max: 1, step: 0.01 }),
  fBg.addBinding(S.scene.studio, 'wall', { label: 'Wall distance', min: 0.3, max: 8, step: 0.01 }),
  fBg.addButton({ title: 'Wall picture / video…' }).on('click', () => wallInput.click()),
];
const wallCtl = [
  fBg.addBinding(S.scene.studio, 'imageWidth', { label: 'Picture width', min: 1, max: 30, step: 0.05 }),
  fBg.addBinding(S.scene.studio, 'imageY', { label: 'Picture up/down', min: -4, max: 4, step: 0.01 }),
  fBg.addButton({ title: 'Remove wall picture' }).on('click', () => { setWall(null); quietRefresh(); syncPane(); applyAll(); }),
];

const fLit = sky.addFolder({ title: 'Lighting' });
fLit.addBinding(skyUI, 'reflect', { label: 'Background glow', min: 0, max: 8, step: 0.05 });
fLit.addBinding(S.scene, 'hdri', { label: 'Light from', options: { 'Built-in room': '', 'Softbox studio (dark, cool)': 'softbox', 'Photo studio (HDRI)': 'studio' } });
fLit.addBinding(S.scene, 'envRotation', { label: 'Rotate', min: -180, max: 180, step: 1 });
fLit.addBinding(S.scene.light, 'on', { label: 'Light gradient' });
const litStrength = fLit.addBinding(S.scene.light, 'strength', { label: 'Strength', min: 0, max: 4, step: 0.01 });
// the editor: a map around the device (left · front · right · back), click to add a point,
// drag to move, select to recolour; Delete removes the selected one
const litMap = (() => {
  const el = document.createElement('div');
  el.className = 'lit-map';
  el.innerHTML = '<canvas width="300" height="150"></canvas><div class="lit-axis"><span>back</span><span>left</span><span>front</span><span>right</span><span>back</span></div>';
  const cv = el.querySelector('canvas');
  litStrength.element.after(el);
  let sel = 0;
  const lastDown = { i: -1, t: 0 };
  const P = () => S.scene.light.points;
  function draw() {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#131417'; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    for (const p of P()) {
      const r = g.createRadialGradient(p.x * W, p.y * H, 0, p.x * W, p.y * H, p.size * W * 0.5);
      const a = Math.min(1, 0.25 + p.power / 4);
      r.addColorStop(0, p.color); r.addColorStop(1, p.color + '00');
      g.globalAlpha = a; g.fillStyle = r; g.fillRect(0, 0, W, H);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    // keep the dot elements (rebuild only when points are added or removed), so a drag in
    // progress never loses its element
    let dots = [...el.querySelectorAll('.lit-dot')];
    if (dots.length !== P().length) {
      dots.forEach((d) => d.remove());
      dots = P().map((_, i) => {
        const d = document.createElement('div');
        d.className = 'lit-dot';
        d.title = 'Drag to move · double-click to delete';
        d.onpointerdown = (e) => {
          e.stopPropagation(); e.preventDefault();
          const now = performance.now();
          if (lastDown.i === i && now - lastDown.t < 350) { lastDown.i = -1; remove(i); return; }
          lastDown.i = i; lastDown.t = now;
          sel = i; selUI.refresh(); draw();
          const move = (ev) => {
            const r = cv.getBoundingClientRect(), p = P()[i]; if (!p) return;
            p.x = clamp01((ev.clientX - r.left) / r.width); p.y = clamp01((ev.clientY - r.top) / r.height);
            changed();
          };
          const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
          window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
        };
        el.appendChild(d);
        return d;
      });
    }
    P().forEach((p, i) => {
      const d = dots[i];
      d.classList.toggle('on', i === sel);
      d.style.left = p.x * 100 + '%'; d.style.top = p.y * 100 + '%'; d.style.background = p.color;
    });
    el.classList.toggle('off', !S.scene.light.on);
  }
  const clamp01 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  function changed() { draw(); applyAll(); hooks.forEach((h) => h({ target: { key: 'light' } })); }
  function remove(i) { P().splice(i, 1); sel = Math.min(sel, P().length - 1); selUI.refresh(); changed(); }
  cv.addEventListener('pointerdown', (e) => {
    const r = cv.getBoundingClientRect();
    P().push({ x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height), color: '#ffffff', size: 0.25, power: 2 });
    sel = P().length - 1; S.scene.light.on = true; quietRefresh(); selUI.refresh(); changed();
  });
  // the selected point's settings
  const proxy = {};
  for (const k of ['color', 'size', 'power']) Object.defineProperty(proxy, k, { get: () => P()[sel]?.[k] ?? (k === 'color' ? '#ffffff' : 0), set: (v) => { if (P()[sel]) { P()[sel][k] = v; draw(); } } });
  const bColor = fLit.addBinding(proxy, 'color', { label: 'Point colour', view: 'color' });
  const bSize = fLit.addBinding(proxy, 'size', { label: 'Point size', min: 0.05, max: 1, step: 0.01 });
  const bPower = fLit.addBinding(proxy, 'power', { label: 'Point power', min: 0, max: 8, step: 0.05 });
  const bDel = fLit.addButton({ title: 'Delete point' }).on('click', () => P().length && remove(sel));
  const selUI = { refresh() { const none = !P().length; for (const b of [bColor, bSize, bPower, bDel]) b.disabled = none; quietRefresh(); } };
  return { draw, refresh: () => { sel = Math.min(sel, Math.max(0, P().length - 1)); selUI.refresh(); draw(); } };
})();
fLit.addBlade({ view: 'text', label: 'Points', parse: (v) => v, value: 'click the map to add one', disabled: true });

// Glow dots on the preview (Skybox tab, mesh gradient): drag them to move the glows
let skyActive = false;
tabs.on('select', (ev) => { skyActive = ev.index === 1; meshDots.update(); });
const meshDots = (() => {
  const layer = document.createElement('div');
  layer.className = 'mesh-dots';
  const dots = [0, 1].map((i) => {
    const d = document.createElement('div');
    d.className = 'mesh-dot'; d.title = `Glow ${i + 1}: drag to move`;
    d.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      d.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const r = frame.getBoundingClientRect();
        S.scene.meshPos[i * 2] = Math.round(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * 100) / 100;
        S.scene.meshPos[i * 2 + 1] = Math.round(Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)) * 100) / 100;
        update(); applyAll(); hooks.forEach((h) => h({ target: { key: 'meshPos' } }));
      };
      const up = () => { d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up); };
      d.addEventListener('pointermove', move); d.addEventListener('pointerup', up);
    });
    layer.appendChild(d);
    return d;
  });
  frame.appendChild(layer);
  function update() {
    layer.style.display = skyActive && S.scene.meshOn && !(S.scene.photoOn && photoTex) ? '' : 'none';
    dots.forEach((d, i) => {
      d.style.left = S.scene.meshPos[i * 2] * 100 + '%';
      d.style.top = S.scene.meshPos[i * 2 + 1] * 100 + '%';
      d.style.background = S.scene.mesh[i];
    });
  }
  return { update };
})();

// show only what applies right now
function syncPane() {
  angleBinding.disabled = !!S.blur.smartAngle;
  const bg = skyUI.bg;
  for (const c of meshColors) c.hidden = bg !== 'mesh';
  meshHint.hidden = bg !== 'mesh';
  for (const c of photoBtns) c.hidden = bg !== 'photo';
  for (const c of plainColors) c.hidden = bg !== 'plain';
  for (const c of studioCtl) c.hidden = bg !== 'studio';
  for (const c of wallCtl) c.hidden = bg !== 'studio' || !(S.scene.studio.wallImage && wallTex);
  for (const c of stageDims) c.hidden = S.scene.stage.type === 'none';
  litStrength.disabled = !S.scene.light.on;
  litMap.draw();
  meshDots.update();
}

pane.on('change', (ev) => {
  // changes made in code (setState, undo, the timeline) are applied by their caller already;
  // reacting here too made every animation frame refresh the whole pane again (Angle Z twice)
  if (programmatic) return;
  if (ev.target?.key === 'device') { S.camera.distance = DEVICES[S.device].distance; quietRefresh(); }
  if (ev.target?.key === 'smartAngle' || ev.target?.key === 'roll') { applyBlur(); quietRefresh(); }
  syncPane();
  applyAll();
  if (!programmatic) hooks.forEach((h) => h(ev));
});
const hooks = []; // anim.js / cases.js listen to edits made in the pane

// ───────────────────────── undo / redo ─────────────────────────
// Cmd/Ctrl+Z undoes the last edit; a run of small changes to the same setting (arrow keys
// in an input, a slider drag, the mouse on the preview) counts as one edit, closed after
// 700 ms without changes. Cmd/Ctrl+Shift+Z (or Ctrl+Y) redoes.
const H = { past: [], future: [], committed: null, burst: false, timer: 0, key: null, restoring: false };
const snapH = () => structuredClone({ device: S.device, aspect: S.aspect, camera: S.camera, blur: S.blur, scene: S.scene, screen: S.screen });
function endBurst() { if (H.burst) { clearTimeout(H.timer); H.burst = false; H.committed = snapH(); } }
function noteEdit(ev) {
  if (H.restoring) return;
  const key = ev?.target?.key ?? null;
  if (H.burst && key !== H.key) endBurst(); // another setting: a new edit
  if (!H.burst) { if (H.committed) H.past.push(H.committed); if (H.past.length > 200) H.past.shift(); H.future.length = 0; H.burst = true; H.key = key; }
  clearTimeout(H.timer);
  H.timer = setTimeout(endBurst, 700);
}
hooks.push(noteEdit);
function resetHistory() { clearTimeout(H.timer); H.burst = false; H.past.length = 0; H.future.length = 0; H.committed = snapH(); }
function stepHistory(from, to) {
  endBurst();
  const st = from.pop(); if (!st) return;
  to.push(snapH());
  H.restoring = true;
  try { setState(st); } finally { H.restoring = false; }
  H.committed = snapH();
  hooks.forEach((h) => h !== noteEdit && h({ target: { key: 'history' } }));
}
window.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey)) return;
  const k = e.key.toLowerCase();
  const redo = (k === 'z' && e.shiftKey) || k === 'y';
  if (k !== 'z' && k !== 'y') return;
  e.preventDefault(); e.stopPropagation();
  document.activeElement?.blur?.();
  if (redo) stepHistory(H.future, H.past); else stepHistory(H.past, H.future);
}, true);

// ───────────────────────── inputs ─────────────────────────
const fileInput = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
fileInput.onchange = () => fileInput.files[0] && loadFile(fileInput.files[0]);
const presetInput = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json' });
presetInput.onchange = async () => presetInput.files[0] && setState(JSON.parse(await presetInput.files[0].text()));
const photoInput = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
photoInput.onchange = () => {
  const f = photoInput.files[0]; if (!f) return;
  const img = new Image();
  img.onload = () => { setPhoto(img); pane.refresh(); syncPane(); applyAll(); };
  img.src = URL.createObjectURL(f);
  photoInput.value = '';
};
const wallInput = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*,video/*' });
wallInput.onchange = () => {
  const f = wallInput.files[0]; if (!f) return;
  loadWallURL(URL.createObjectURL(f), f.type.startsWith('video/')).then(() => { quietRefresh(); syncPane(); });
  wallInput.value = '';
};
function loadFile(f) {
  const url = URL.createObjectURL(f);
  return loadScreenURL(url).then(() => URL.revokeObjectURL(url));
}
const dropEl = document.getElementById('drop');
window.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('on'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) dropEl.classList.remove('on'); });
window.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('on'); const f = e.dataTransfer.files[0]; f && f.type.startsWith('image/') && loadFile(f); });

// drag = orbit, shift-drag = pan, wheel = distance
let drag = null;
frame.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, pan: e.shiftKey }; frame.setPointerCapture(e.pointerId); });
frame.addEventListener('pointerup', () => (drag = null));
frame.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
  if (drag.pan || e.shiftKey) { S.camera.panX -= dx * 0.002 * S.camera.distance; S.camera.panY += dy * 0.002 * S.camera.distance; }
  else { S.camera.azimuth -= dx * 0.3; S.camera.elevation = Math.max(-89, Math.min(89, S.camera.elevation + dy * 0.3)); }
  quietRefresh(); applyAll(); hooks.forEach((h) => h({ target: { key: 'camera' } }));
});
frame.addEventListener('wheel', (e) => { e.preventDefault(); S.camera.distance = Math.max(0.25, Math.min(8, S.camera.distance * Math.exp(e.deltaY * 0.001))); quietRefresh(); applyAll(); hooks.forEach((h) => h({ target: { key: 'distance' } })); }, { passive: false });
window.addEventListener('resize', layout);

// ───────────────────────── public API (for the AI / scripts) ─────────────────────────
// arrays are filled in place: the pane is bound to the array object itself (mesh colours)
function merge(t, s) {
  for (const k in s) {
    if (Array.isArray(s[k]) && Array.isArray(t[k]) && k !== 'keys') t[k].splice(0, t[k].length, ...s[k]);
    else if (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k])) merge((t[k] ??= {}), s[k]);
    else t[k] = s[k];
  }
  return t;
}
let programmatic = false;
// refresh the pane after a change made in code, without it reporting the change as an edit
function quietRefresh() { const p = programmatic; programmatic = true; try { pane.refresh(); } finally { programmatic = p; } }
function setState(partial) {
  // older saved shots have no smartAngle: smart only if their band already followed the roll
  if (partial?.blur && partial.blur.angle != null && partial.blur.smartAngle == null) {
    partial = structuredClone(partial);
    partial.blur.smartAngle = Math.abs(partial.blur.angle - (partial.camera?.roll ?? S.camera.roll)) < 0.01;
  }
  // a new stage type without sizes gets that type's usual size
  const pst = partial?.scene?.stage;
  if (pst?.type && pst.type !== S.scene.stage.type) partial = { ...partial, scene: { ...partial.scene, stage: { ...STAGE_DEFAULTS[pst.type], ...pst } } };
  merge(S, partial); programmatic = true; try { pane.refresh(); syncPane(); } finally { programmatic = false; } applyAll();
  if (!H.burst && !H.restoring) H.committed = snapH();
  return structuredClone(S);
}

window.mockup = {
  getState: () => structuredClone(S),
  setState,
  loadScreen: loadScreenURL,
  loadScreenData: (dataUrl) => loadScreenURL(dataUrl),
  exportPNG: (width) => exportDataURL(width),
  // like setState but without refreshing the panel: for frame-by-frame rendering (reel.mjs)
  applyFrame: (partial) => { merge(S, partial); applyAll(); },
  // a picture or video (url or data URL) on the studio's back wall; clearWall removes it
  loadWall: (url, video) => loadWallURL(url, video),
  clearWall: () => { setWall(null); quietRefresh(); syncPane(); applyAll(); },
  presets: () => structuredClone(PRESETS),
  // moves camera.panX/panY so the device's silhouette is centred; returns the new pan
  centerObject: () => { const r = centerObject(); quietRefresh(); return r; },
  silhouette: () => silhouetteBox(),
  // { x, y, h }: centre of the device in the frame (-0.5..0.5, y up) and its height share
  placeObject: (o) => { const r = placeObject(o); quietRefresh(); return r; },
  screenAspect: () => screenAspect,
  // resolves once the requested device is loaded (use after setState with a new device)
  settled: async () => { applyAll(); while (loading || loadedDevice !== S.device || hdriPending) await new Promise((r) => setTimeout(r, 30)); applyAll(); },
  devices: () => Object.fromEntries(Object.entries(DEVICES).map(([k, v]) => [k, v.label])),
  ready: null,
  async tryDevice(id, screen, rotation) {
    if (screen) DEVICES[id].screen = screen;
    if (rotation) DEVICES[id].rotation = rotation;
    S.device = id; loadedDevice = null; loading = false;
    await loadDevice(id); pane.refresh(); applyAll();
  },
  inspect() {
    const out = [];
    const box = new THREE.Box3(), size = new THREE.Vector3(), c = new THREE.Vector3();
    currentModel.traverse((n) => {
      if (!n.isMesh) return;
      box.setFromObject(n); box.getSize(size); box.getCenter(c);
      out.push({ name: n.name, mat: n.material?.name, size: size.toArray().map((v) => +v.toFixed(3)), c: c.toArray().map((v) => +v.toFixed(2)), tris: (n.geometry.index?.count ?? n.geometry.attributes.position.count) / 3 });
    });
    return out;
  },
};

// ───────────────────────── boot ─────────────────────────
layout();
setScreenImage(placeholderCanvas(), 'placeholder');
const params = new URLSearchParams(location.search);
if (params.get('state')) { try { merge(S, JSON.parse(atob(params.get('state')))); pane.refresh(); } catch (e) { console.warn('bad state param', e); } }
window.mockup.ready = (async () => {
  applyAll();
  while (loadedDevice !== S.device) await new Promise((r) => setTimeout(r, 50));
  if (params.get('screen')) await loadScreenURL(params.get('screen'));
  applyAll();
})();
tick();
// Cases panel (only when the dev server exposes /api/cases)
syncPane();
litMap.refresh();
resetHistory();
// playback applies frames without touching the pane (60 times a second would stutter);
// the pane is refreshed when the playhead stops
const applyFrame = (st) => { merge(S, st); applyAll(); };
initAnim({ S, pane, stage: document.getElementById('stage'), canvas, setState, applyFrame, hooks, layout, markDirty: () => (dirty = true) });
if (!params.has('render')) window.mockup.ready.then(() => initCases({ pane, sky, S, DEFAULTS, setState, loadScreenURL, frame, settled: window.mockup.settled, hooks, skyBg: fBg, resetHistory, lockCaseMode: () => {
  // the site draws the case background in CSS, the render stays transparent
  loadImageBtn.disabled = true; bgBinding.disabled = true;
  caseMode = true;
} }));
