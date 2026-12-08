#!/usr/bin/env node
// Showreel renderer: a list of shots (device on a stage, a moving camera, a screen recording
// playing on the screen) rendered frame by frame and joined into one MP4.
//
//   node reel.mjs reel.json                 → the MP4 named in reel.json ("out")
//   node reel.mjs reel.json --stills dir    → only the first and last frame of every shot
//                                             (dir/1-from.png, dir/1-to.png, …), to check framing
//   node reel.mjs reel.json --keep          → keep the rendered frames (the folder is printed)
//
// reel.json (paths are relative to the file, ~ is the home folder):
// {
//   "out": "~/Downloads/reel.mp4", "aspect": "1:1", "width": 1080, "fps": 30,
//   "device": "proxdr",
//   "source": "recording.mov",              // screen recording used by shots without their own
//   "state": { … },                         // partial state for every shot (scene, blur, …)
//   "wall": { "video": "bg.mp4", "in": 0 }, // optional: plays on the studio's back wall
//   "shots": [ {
//     "preset": "hero-low-plinth",          // src/presets.js: stage, studio and camera move
//     "duration": 3.5,                      // seconds
//     "screen": { "in": 3, "out": 6 },      // part of the recording ("video" for another file,
//                                           // "image" for a still); out is optional: without
//                                           // it the recording plays at normal speed
//     "from": { … }, "to": { … },           // camera at the start / end, over the preset's
//     "ease": "out",                        // out (default) | inOut | linear. Never a bounce
//     "powerOn": 1.2,                       // the screen comes on: black → blurred → sharp
//     "state": { … },                       // partial state for this shot only
//     "transition": { "type": "crossfade", "duration": 0.5 }   // to the next shot:
//   } ]                                     // cut (default) | crossfade | white
// }
// A transition overlaps the two shots, so the reel is the sum of the durations minus the
// transitions.
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESETS, STAGE_DEFAULTS } from './src/presets.js';

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith('--'));
const flag = (n) => argv.includes('--' + n);
const opt = (n) => (argv.includes('--' + n) ? argv[argv.indexOf('--' + n) + 1] : null);
if (!file || flag('help')) {
  console.log('usage: node reel.mjs reel.json [--stills dir] [--keep]\npresets: ' + Object.keys(PRESETS).join(', '));
  process.exit(file ? 0 : 1);
}
const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
const here = path.dirname(path.resolve(file));
const abs = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : path.resolve(here, p));
const fps = cfg.fps || 30, width = cfg.width || 1080, aspect = cfg.aspect || '1:1';
const stillsDir = opt('stills') && path.resolve(opt('stills'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mockup-reel-'));
const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const deep = (t, s) => { for (const k in s || {}) t[k] = isObj(s[k]) ? deep(isObj(t[k]) ? t[k] : {}, s[k]) : structuredClone(s[k]); return t; };
// a stage given only by its type gets that type's usual size
const withStage = (st) => (st?.scene?.stage?.type ? deep(structuredClone(st), { scene: { stage: { ...STAGE_DEFAULTS[st.scene.stage.type], ...st.scene.stage } } }) : st);
// plain ease curves: they start or stop gently and never go past the end value
const EASE = { out: (u) => 1 - (1 - u) ** 3, inOut: (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2), linear: (u) => u };
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// ── timeline ──
const shots = cfg.shots.map((s, i) => {
  const preset = s.preset ? PRESETS[s.preset] : null;
  if (s.preset && !preset) throw new Error(`shot ${i + 1}: no preset "${s.preset}" (${Object.keys(PRESETS).join(', ')})`);
  const tr = i < cfg.shots.length - 1 ? s.transition || { type: 'cut' } : { type: 'cut' };
  const trDur = tr.type === 'cut' ? 0 : tr.duration ?? 0.5;
  return { ...s, preset, n: Math.round(s.duration * fps), tr: { type: tr.type, duration: Math.round(trDur * fps) / fps }, dir: path.join(tmp, `shot${i + 1}`) };
});
let at = 0;
for (const s of shots) { s.start = at; at += s.n / fps - s.tr.duration; }
const total = at;

// ── screen frames ──
function extract(video, from, span, n, speed, dir, w = 1920) {
  fs.mkdirSync(dir, { recursive: true });
  ff(['-ss', String(from), '-t', String(span + 0.2), '-i', video, '-vf', `setpts=PTS*${speed},fps=${fps},scale=${w}:-2:flags=lanczos`, '-frames:v', String(n), '-q:v', '2', path.join(dir, '%05d.jpg')]);
  const list = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort().map((f) => path.join(dir, f));
  if (!list.length) throw new Error(`no frames from ${video} at ${from}s`);
  return list;
}
const only = stillsDir ? (list) => [list[0], list[list.length - 1]] : (list) => list;
for (const [i, s] of shots.entries()) {
  const sc = s.screen || {};
  if (sc.image) { s.frames = [abs(sc.image)]; continue; }
  const video = sc.video || cfg.source;
  if (!video) throw new Error(`shot ${i + 1}: no screen video (screen.video or "source")`);
  const from = sc.in ?? 0, span = sc.out != null ? sc.out - from : s.duration;
  s.frames = extract(abs(video), from, span, s.n, s.duration / span, path.join(tmp, `screen${i + 1}`));
  console.log(`shot ${i + 1}: ${s.frames.length} screen frames, ${from}–${(from + span).toFixed(2)} s`);
}
let wallFrames = null;
if (cfg.wall?.video) wallFrames = extract(abs(cfg.wall.video), cfg.wall.in ?? 0, total, Math.round(total * fps), 1, path.join(tmp, 'wall'), cfg.wall.width || 1280);
else if (cfg.wall?.image) wallFrames = [abs(cfg.wall.image)];

// ── render ──
const root = path.dirname(fileURLToPath(import.meta.url));
// configFile: false → no Cases API; fs.strict: false → the page can load the extracted frames
const server = await createServer({ root, configFile: false, logLevel: 'error', server: { port: 0, host: '127.0.0.1', fs: { strict: false } } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(server.resolvedUrls.local[0] + '?render=1');
await page.waitForFunction(() => window.mockup);
await page.evaluate(() => window.mockup.ready);
const base = await page.evaluate(() => window.mockup.getState());
const url = (f) => '/@fs' + f.split(path.sep).map(encodeURIComponent).join('/');
const save = async (out) => {
  const data = await page.evaluate((w) => window.mockup.exportPNG(w), width);
  fs.writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
};
if (stillsDir) fs.mkdirSync(stillsDir, { recursive: true });
const t0 = Date.now();
for (const [i, s] of shots.entries()) {
  fs.mkdirSync(s.dir, { recursive: true });
  // every shot starts from the defaults, so nothing leaks from the shot before
  const st = structuredClone(base);
  // the preset is the starting look; the reel's own state, then the shot's, go over it
  deep(st, s.preset?.state); deep(st, withStage(cfg.state)); deep(st, withStage(s.state));
  Object.assign(st, { device: s.device || cfg.device || st.device, aspect });
  st.anim = { ...base.anim, enabled: false };
  const from = { ...st.camera, ...s.preset?.from, ...s.from }, to = { ...from, ...s.preset?.to, ...s.to };
  st.camera = from;
  if (wallFrames) deep(st, { scene: { studio: { on: true, wallImage: true } } });
  await page.evaluate((x) => window.mockup.setState(x), st);
  await page.evaluate(() => window.mockup.settled());
  const ease = EASE[s.ease || cfg.ease || 'out'] || EASE.out;
  const bright = st.screen.brightness ?? 1, blur = st.screen.blur ?? 0;
  const idx = stillsDir ? [0, s.n - 1] : [...Array(s.n).keys()];
  for (const f of idx) {
    const u = ease(s.n > 1 ? f / (s.n - 1) : 1), t = f / fps;
    const camera = {};
    for (const k of Object.keys(from)) camera[k] = typeof from[k] === 'number' ? from[k] + (to[k] - from[k]) * u : from[k];
    const screen = { brightness: bright, blur };
    if (s.powerOn) {
      // black for a moment, then the light comes up while the picture is still soft, then it sharpens
      const p = clamp01((t - 0.12) / s.powerOn);
      screen.brightness = bright * EASE.out(clamp01(p / 0.55));
      screen.blur = Math.max(blur, 0.9 * (1 - EASE.out(p)));
    }
    const shot = s.frames[Math.min(stillsDir ? (f ? s.frames.length - 1 : 0) : f, s.frames.length - 1)];
    await page.evaluate((u) => window.mockup.loadScreen(u), url(shot));
    if (wallFrames) await page.evaluate((u) => window.mockup.loadWall(u, false), url(wallFrames[Math.min(Math.round(s.start * fps) + f, wallFrames.length - 1)]));
    await page.evaluate((x) => window.mockup.applyFrame(x), { camera, screen });
    await save(stillsDir ? path.join(stillsDir, `${i + 1}-${f ? 'to' : 'from'}.png`) : path.join(s.dir, `${String(f + 1).padStart(5, '0')}.png`));
    if (!stillsDir && ((f + 1) % 30 === 0 || f + 1 === s.n)) console.log(`shot ${i + 1}/${shots.length}: ${f + 1}/${s.n} frames (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
}
await browser.close();
await server.close();

// ── join ──
if (stillsDir) console.log('stills in', stillsDir);
else {
  const out = abs(cfg.out || 'reel.mp4');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const inputs = shots.flatMap((s) => ['-framerate', String(fps), '-i', path.join(s.dir, '%05d.png')]);
  const chain = shots.map((_, i) => `[${i}:v]settb=AVTB,fps=${fps},format=gbrp[v${i}]`);
  let last = 'v0', len = shots[0].n / fps;
  for (let i = 1; i < shots.length; i++) {
    const tr = shots[i - 1].tr, o = `x${i}`;
    if (tr.type === 'cut') chain.push(`[${last}][v${i}]concat=n=2:v=1:a=0[${o}]`);
    else chain.push(`[${last}][v${i}]xfade=transition=${tr.type === 'white' ? 'fadewhite' : 'fade'}:duration=${tr.duration}:offset=${(len - tr.duration).toFixed(4)}[${o}]`);
    len += shots[i].n / fps - tr.duration; last = o;
  }
  chain.push(`[${last}]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[out]`);
  ff([...inputs, '-filter_complex', chain.join(';'), '-map', '[out]', '-r', String(fps), '-c:v', 'libx264', '-preset', 'slow', '-crf', String(cfg.crf ?? 15),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', out]);
  console.log(`saved ${out} (${len.toFixed(2)} s, ${aspect}, ${fps} fps)`);
}
if (flag('keep')) console.log('frames kept in', tmp); else fs.rmSync(tmp, { recursive: true, force: true });
