import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const StorageManager = require('../electron/storageManager.cjs');

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'combocut-editor-test-'));
process.env.COMBOCUT_USER_DATA = tmpUserData;
process.env.COMBOCUT_RESOURCES_PATH = path.resolve('.');

const dbMod = await import(pathToFileURL(path.resolve('server/dist/db/database.js')).href);
const editorMod = await import(pathToFileURL(path.resolve('server/dist/services/clipEditorService.js')).href);
const gpuMod = await import(pathToFileURL(path.resolve('server/dist/services/gpuDetector.js')).href);

const ffmpeg = path.resolve('bin/ffmpeg.exe');
const ffprobe = path.resolve('bin/ffprobe.exe');

function probeDuration(filePath) {
  const out = execFileSync(
    ffprobe,
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    { encoding: 'utf8', windowsHide: true },
  );
  return Number.parseFloat(out.trim());
}

async function waitForJob(jobId) {
  for (let i = 0; i < 60; i++) {
    const j = editorMod.getClipRenderJob(jobId);
    if (j && j.status !== 'running') return j;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for render job ${jobId}`);
}

try {
  await gpuMod.detectGpuEncoder();
  const pinnedDir = path.join(tmpUserData, 'pinned');
  const wmDir = path.join(tmpUserData, 'watermarks');
  fs.mkdirSync(pinnedDir, { recursive: true });
  fs.mkdirSync(wmDir, { recursive: true });

  const logoBuf = fs.readFileSync(path.resolve('build-resources/tray-icon.png'));
  fs.writeFileSync(path.join(wmDir, 'editor-logo.png'), logoBuf);
  const wmCompositePng = `data:image/png;base64,${logoBuf.toString('base64')}`;

  dbMod.updateSettings({
    watermarkConfig: {
      ...dbMod.getSettings().watermarkConfig,
      mode: 'logo_text',
      activeLogoPath: 'editor-logo.png',
      logoFilename: 'editor-logo.png',
    },
  });

  // (a) Create synthetic 6s 1-track and 3-track .mp4 fixtures
  const fix1Path = path.join(pinnedDir, 'fix-1track.mp4');
  const fix3Path = path.join(pinnedDir, 'fix-3track.mp4');

  execFileSync(
    ffmpeg,
    [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-t', '6', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', fix1Path,
    ],
    { windowsHide: true },
  );

  execFileSync(
    ffmpeg,
    [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000',
      '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000',
      '-map', '0:v', '-map', '1:a', '-map', '2:a', '-map', '3:a',
      '-t', '6', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', fix3Path,
    ],
    { windowsHide: true },
  );

  const streams1 = await editorMod.probeClipAudioStreams(fix1Path);
  const streams3 = await editorMod.probeClipAudioStreams(fix3Path);
  assert.equal(streams1.length, 1, '1-track fixture should probe 1 stream');
  assert.equal(streams3.length, 3, '3-track fixture should probe 3 streams');

  const clip3 = dbMod.createPinnedClip({
    filePath: fix3Path,
    filename: 'fix-3track.mp4',
    triggerSource: 'hotkey',
    triggerLabel: 'Editor 3-Track Test',
    durationSec: 6,
    cropPreset: null,
  });

  await editorMod.getOrGenerateWaveform(clip3.id, fix3Path);
  assert.ok(fs.existsSync(path.join(tmpUserData, 'waveforms', `clip-${clip3.id}.json`)), 'Waveform cached');

  // (b) Save non-destructive edit recipe: 1..2.5s + 4..5.5s = 3.0s kept
  const baseRecipe = {
    clipId: clip3.id,
    keptSegments: [
      { id: 's1', startSec: 1.0, endSec: 2.5 },
      { id: 's2', startSec: 4.0, endSec: 5.5 },
    ],
    audioTracks: [
      { index: 0, label: 'Game (Track 1)', volume: 0.8, muted: false },
      { index: 1, label: 'Discord (Track 2)', volume: 1.2, muted: true },
      { index: 2, label: 'Mic (Track 3)', volume: 1.4, muted: false },
    ],
    textOverlays: [
      {
        id: 't1',
        text: 'NICE CLUTCH',
        startSec: 0.2,
        endSec: 2.5,
        x: 0.2,
        y: 0.8,
        fontFamily: 'Inter',
        fontSize: 40,
        color: '#FFFFFF',
        backdrop: 'pill',
        backdropColor: '#000000',
        backdropOpacity: 0.6,
      },
    ],
    targetAspect: '9:16',
    inSec: 1.0,
    outSec: 5.5,
    cuts: [{ startSec: 2.5, endSec: 4.0 }],
    volT1: 0.8,
    volT2: 1.2,
    volT3: 1.4,
    muteT1: false,
    muteT2: true,
    muteT3: false,
    overlayText: '',
    overlayPos: 'bottom',
    overlayFont: 'Inter',
    overlayColor: '#FFFFFF',
  };

  // (c) Export 9:16 and 16:9
  dbMod.saveClipEdit({ ...baseRecipe, targetAspect: '9:16' });
  const job9 = await waitForJob((await editorMod.startClipRenderJob(clip3.id, { watermarkCompositePng: wmCompositePng })).jobId);
  assert.equal(job9.status, 'done', `9:16 export failed: ${job9.error}`);
  const dur9 = probeDuration(job9.exportPath);
  assert.ok(Math.abs(dur9 - 3.0) <= 0.5, `Expected ~3.0s 9:16 export, got ${dur9}s`);

  dbMod.saveClipEdit({ ...baseRecipe, targetAspect: '16:9' });
  const job16 = await waitForJob((await editorMod.startClipRenderJob(clip3.id, { watermarkCompositePng: wmCompositePng })).jobId);
  assert.equal(job16.status, 'done', `16:9 export failed: ${job16.error}`);
  const dur16 = probeDuration(job16.exportPath);
  assert.ok(Math.abs(dur16 - 3.0) <= 0.5, `Expected ~3.0s 16:9 export, got ${dur16}s`);

  // Original fixture remains unmodified (6.0s)
  const origDur = probeDuration(fix3Path);
  assert.ok(Math.abs(origDur - 6.0) <= 0.3, `Original fixture modified: ${origDur}s`);

  // (d) StorageManager clears temp/ & waveforms/ cleanly
  StorageManager.cleanupOnQuit(tmpUserData, []);
  assert.equal(fs.readdirSync(path.join(tmpUserData, 'temp')).length, 0, 'temp/ must be empty');
  assert.equal(fs.readdirSync(path.join(tmpUserData, 'waveforms')).length, 0, 'waveforms/ must be empty');

  console.log(
    `[verify-clip-editor] PASS: 1-track & 3-track probed, 9:16 (${dur9.toFixed(2)}s) & 16:9 (${dur16.toFixed(2)}s) ok, original (${origDur.toFixed(2)}s) intact, temp/ & waveforms/ empty`,
  );
} finally {
  try {
    dbMod.getDb().close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpUserData, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
