import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const StorageManager = require('../electron/storageManager.cjs');

const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'combocut-storage-test-'));

function seedMockFiles() {
  const dirs = ['buffer', 'temp', 'previews', 'waveforms', 'Network', 'Session Storage', 'data', 'models', 'watermarks'];
  for (const d of dirs) {
    fs.mkdirSync(path.join(tmpUserData, d), { recursive: true });
  }

  fs.writeFileSync(path.join(tmpUserData, 'buffer', 'live.m3u8'), '#EXTM3U\n');
  for (let i = 0; i <= 16; i++) {
    const name = `seg_${String(i).padStart(6, '0')}.ts`;
    fs.writeFileSync(path.join(tmpUserData, 'buffer', name), `mock-ts-${i}`);
  }
  fs.writeFileSync(path.join(tmpUserData, 'temp', 'scratch.wav'), 'mock-wav');
  fs.writeFileSync(path.join(tmpUserData, 'previews', 'preview.mp4'), 'mock-preview');
  fs.writeFileSync(path.join(tmpUserData, 'waveforms', 'w1.json'), '[]');
  fs.writeFileSync(path.join(tmpUserData, 'Network', 'cache.TMP'), 'tmp1');
  fs.writeFileSync(path.join(tmpUserData, 'Session Storage', '000003.tmp'), 'tmp2');

  // Protected user data
  fs.writeFileSync(path.join(tmpUserData, 'data', 'studio.db'), 'SQLITE_DB_DATA');
  fs.writeFileSync(path.join(tmpUserData, 'models', 'vision_model_quantized.onnx'), 'ONNX_MODEL_DATA');
  fs.writeFileSync(path.join(tmpUserData, 'watermarks', 'logo.png'), 'PNG_LOGO_DATA');
}

try {
  // 1. Verify Quit Teardown
  seedMockFiles();
  StorageManager.cleanupOnQuit(tmpUserData, []);

  assert.equal(fs.readdirSync(path.join(tmpUserData, 'buffer')).length, 0, 'buffer/ must be empty after quit');
  assert.equal(fs.readdirSync(path.join(tmpUserData, 'temp')).length, 0, 'temp/ must be empty after quit');
  assert.equal(fs.readdirSync(path.join(tmpUserData, 'previews')).length, 0, 'previews/ must be empty after quit');
  assert.equal(fs.readdirSync(path.join(tmpUserData, 'waveforms')).length, 0, 'waveforms/ must be empty after quit');

  assert.equal(fs.readFileSync(path.join(tmpUserData, 'data', 'studio.db'), 'utf8'), 'SQLITE_DB_DATA');
  assert.equal(fs.readFileSync(path.join(tmpUserData, 'models', 'vision_model_quantized.onnx'), 'utf8'), 'ONNX_MODEL_DATA');
  assert.equal(fs.readFileSync(path.join(tmpUserData, 'watermarks', 'logo.png'), 'utf8'), 'PNG_LOGO_DATA');

  // 2. Verify Crash-Proof Startup Sweep
  seedMockFiles();
  StorageManager.sweepOnStartup(tmpUserData);

  assert.equal(fs.readdirSync(path.join(tmpUserData, 'buffer')).length, 0, 'buffer/ must be empty after startup sweep');
  assert.equal(fs.readdirSync(path.join(tmpUserData, 'temp')).length, 0, 'temp/ must be empty after startup sweep');
  assert.equal(fs.existsSync(path.join(tmpUserData, 'Network', 'cache.TMP')), false, 'Network/*.TMP must be deleted');
  assert.equal(fs.existsSync(path.join(tmpUserData, 'Session Storage', '000003.tmp')), false, 'Session Storage/*.tmp must be deleted');

  assert.equal(fs.readFileSync(path.join(tmpUserData, 'data', 'studio.db'), 'utf8'), 'SQLITE_DB_DATA');
  assert.equal(fs.readFileSync(path.join(tmpUserData, 'models', 'vision_model_quantized.onnx'), 'utf8'), 'ONNX_MODEL_DATA');
  assert.equal(fs.readFileSync(path.join(tmpUserData, 'watermarks', 'logo.png'), 'utf8'), 'PNG_LOGO_DATA');

  console.log('[verify-storage-lifecycle] PASS: quit + startup cleanup verified (0 files in buffer/temp, protected files intact)');
} finally {
  fs.rmSync(tmpUserData, { recursive: true, force: true });
}
