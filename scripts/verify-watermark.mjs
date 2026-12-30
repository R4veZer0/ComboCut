import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'combocut-wm-test-'));
process.env.COMBOCUT_USER_DATA = tmpUserData;
process.env.COMBOCUT_RESOURCES_PATH = path.resolve('.');

const dbMod = await import(pathToFileURL(path.resolve('server/dist/db/database.js')).href);
const exportMod = await import(pathToFileURL(path.resolve('server/dist/services/clipExportManager.js')).href);
const gpuMod = await import(pathToFileURL(path.resolve('server/dist/services/gpuDetector.js')).href);

try {
  // (a) Verify legacy v0.2.0 brandWatermark handle migration
  const db = dbMod.getDb();
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('brandWatermark', '@LegacyStreamer');
  db.prepare('DELETE FROM settings WHERE key = ?').run('watermarkConfig');

  const migrated = dbMod.getSettings();
  assert.equal(migrated.watermarkConfig.mode, 'text', 'Legacy handle must migrate to mode="text"');
  assert.equal(migrated.watermarkConfig.text, '@LegacyStreamer', 'Legacy handle text must be preserved');

  // (b) Prepare transparent PNG logo in userData/watermarks/ and synthetic source clip
  const wmDir = path.join(tmpUserData, 'watermarks');
  fs.mkdirSync(wmDir, { recursive: true });
  const logoSrc = path.resolve('build-resources/tray-icon.png');
  const logoBuf = fs.readFileSync(logoSrc);
  fs.writeFileSync(path.join(wmDir, 'test-logo.png'), logoBuf);

  dbMod.updateSettings({
    watermarkConfig: {
      ...migrated.watermarkConfig,
      mode: 'logo_text',
      backdrop: 'pill',
      activeLogoPath: 'test-logo.png',
      logoFilename: 'test-logo.png',
    },
  });

  const pinnedDir = path.join(tmpUserData, 'pinned');
  fs.mkdirSync(pinnedDir, { recursive: true });
  const clipPath = path.join(pinnedDir, 'test-src.mp4');
  const ffmpeg = path.resolve('bin/ffmpeg.exe');
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=30',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000',
      '-t',
      '2',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-c:a',
      'aac',
      clipPath,
    ],
    { windowsHide: true },
  );

  const inserted = dbMod.createPinnedClip({
    filePath: clipPath,
    filename: 'test-src.mp4',
    triggerSource: 'hotkey',
    triggerLabel: 'WM Test',
    durationSec: 2,
    cropPreset: null,
  });

  await gpuMod.detectGpuEncoder();
  const exporter = new exportMod.ClipExportManager();
  const compositeDataUrl = `data:image/png;base64,${logoBuf.toString('base64')}`;

  const res9x16 = await exporter.exportClip({
    pinnedClipId: inserted.id,
    layoutMode: 'fullscreen_gameplay',
    gameplayRect: { x: 0, y: 0, width: 1, height: 1 },
    facecamRect: null,
    audioGains: { t1: 1, t2: 1, t3: 1 },
    normalizeLufs: false,
    captionsEnabled: false,
    exportAspect: '9:16',
    watermarkCompositePng: compositeDataUrl,
  });
  assert.ok(fs.existsSync(res9x16.filePath) && fs.statSync(res9x16.filePath).size > 10_000, '9:16 export non-empty');

  const res16x9 = await exporter.exportClip({
    pinnedClipId: inserted.id,
    layoutMode: 'fullscreen_gameplay',
    gameplayRect: { x: 0, y: 0, width: 1, height: 1 },
    facecamRect: null,
    audioGains: { t1: 1, t2: 1, t3: 1 },
    normalizeLufs: false,
    captionsEnabled: false,
    exportAspect: '16:9',
    watermarkCompositePng: compositeDataUrl,
  });
  assert.ok(fs.existsSync(res16x9.filePath) && fs.statSync(res16x9.filePath).size > 10_000, '16:9 export non-empty');

  // (c) Verify userData/temp/ has 0 leftover composite files & watermarks/ keeps logo intact
  const tempDir = path.join(tmpUserData, 'temp');
  const tempFiles = fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : [];
  assert.equal(tempFiles.length, 0, `Expected 0 files in temp/, found: ${tempFiles.join(', ')}`);
  assert.ok(fs.existsSync(path.join(wmDir, 'test-logo.png')), 'Active logo must remain in watermarks/');

  console.log(
    `[verify-watermark] PASS: legacy migration ok, 9:16 (${fs.statSync(res9x16.filePath).size}B) & 16:9 (${fs.statSync(res16x9.filePath).size}B) ok, temp/ empty, watermarks/ intact`,
  );
} finally {
  try {
    dbMod.getDb().close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpUserData, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
