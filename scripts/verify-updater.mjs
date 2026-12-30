import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { initUpdaterService, RELEASE_URL } = require('../electron/updaterService.cjs');

class MockAutoUpdater extends EventEmitter {
  constructor() {
    super();
    this.autoDownload = false;
    this.autoInstallOnAppQuit = false;
    this.allowPrerelease = false;
    this.allowDowngrade = true;
    this.checkCalls = 0;
    this.downloadCalls = 0;
    this.quitAndInstallCalls = [];
  }

  async checkForUpdates() {
    this.checkCalls += 1;
    this.emit('checking-for-update');
  }

  async downloadUpdate() {
    this.downloadCalls += 1;
  }

  quitAndInstall(isSilent, isForceRunAfter) {
    this.quitAndInstallCalls.push({ isSilent, isForceRunAfter });
  }
}

// 1. Dev-mode guard check
{
  const mock = new MockAutoUpdater();
  const svc = initUpdaterService({
    autoUpdater: mock,
    appVersion: '0.3.0',
    isPackaged: false,
  });
  assert.equal(mock.allowPrerelease, true, 'allowPrerelease must be true');
  assert.equal(mock.allowDowngrade, false, 'allowDowngrade must be false');
  assert.equal(mock.autoInstallOnAppQuit, true, 'autoInstallOnAppQuit must be true');
  const devStatus = await svc.checkForUpdates();
  assert.equal(mock.checkCalls, 0, 'dev build must not call autoUpdater.checkForUpdates');
  assert.equal(devStatus.state, 'up-to-date');
  assert.match(devStatus.message, /Dev build/);
  svc.dispose();
}

// 2. Packaged state transitions + StorageManager quit handoff
{
  const mock = new MockAutoUpdater();
  const seenStates = [];
  let cleanupCalled = 0;

  const svc = initUpdaterService({
    autoUpdater: mock,
    appVersion: '0.3.0',
    isPackaged: true,
    initialPrefs: { autoCheckUpdates: true, autoDownloadUpdates: false },
    onStatus: (s) => seenStates.push(s.state),
    onBeforeQuitForUpdate: () => {
      cleanupCalled += 1;
    },
  });

  assert.equal(mock.autoDownload, false);
  svc.setUpdatePrefs({ autoDownloadUpdates: true });
  assert.equal(mock.autoDownload, true);

  await svc.checkForUpdates();
  assert.equal(mock.checkCalls, 1);
  assert.equal(svc.getUpdateStatus().state, 'checking');

  mock.emit('update-not-available', { version: '0.3.0' });
  assert.equal(svc.getUpdateStatus().state, 'up-to-date');

  mock.emit('update-available', {
    version: '0.3.1-beta.1',
    releaseNotes: '<p>Fixed OBS audio sync</p>',
  });
  assert.equal(svc.getUpdateStatus().state, 'available');
  assert.equal(svc.getUpdateStatus().availableVersion, '0.3.1-beta.1');
  assert.equal(svc.getUpdateStatus().releaseNotes, 'Fixed OBS audio sync');

  mock.emit('download-progress', {
    percent: 42.4,
    bytesPerSecond: 2_500_000,
    transferred: 42_000_000,
    total: 100_000_000,
  });
  assert.equal(svc.getUpdateStatus().state, 'downloading');
  assert.equal(svc.getUpdateStatus().percent, 42);

  mock.emit('update-downloaded', { version: '0.3.1-beta.1' });
  assert.equal(svc.getUpdateStatus().state, 'downloaded');
  assert.equal(svc.getUpdateStatus().percent, 100);

  svc.quitAndInstall();
  assert.equal(svc.getIsInstallingUpdate(), true);
  assert.equal(cleanupCalled, 1, 'StorageManager quit handoff must run before quitAndInstall');
  assert.deepEqual(mock.quitAndInstallCalls, [{ isSilent: false, isForceRunAfter: true }]);

  mock.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'));
  const errStatus = svc.getUpdateStatus();
  assert.equal(errStatus.state, 'error');
  assert.equal(errStatus.releaseUrl, RELEASE_URL);
  assert.match(errStatus.error, /Offline/);

  assert.ok(seenStates.includes('checking'));
  assert.ok(seenStates.includes('up-to-date'));
  assert.ok(seenStates.includes('available'));
  assert.ok(seenStates.includes('downloading'));
  assert.ok(seenStates.includes('downloaded'));
  assert.ok(seenStates.includes('error'));
  svc.dispose();
}

console.log('[verify-updater] State transitions & StorageManager handoff: PASS');

// 3. Optional release/ artifact & latest.yml verification
const requireRelease = process.argv.includes('--require-release');
const releaseDir = path.resolve(process.cwd(), 'release');
const latestYmlPath = path.join(releaseDir, 'latest.yml');
const setupExePath = path.join(releaseDir, 'ComboCut-Setup.exe');

if (requireRelease || (fs.existsSync(latestYmlPath) && fs.existsSync(setupExePath))) {
  assert.ok(fs.existsSync(latestYmlPath), 'release/latest.yml is missing');
  assert.ok(fs.existsSync(setupExePath), 'release/ComboCut-Setup.exe is missing');

  const yml = fs.readFileSync(latestYmlPath, 'utf8');
  assert.match(yml, /^path:\s*ComboCut-Setup\.exe\s*$/m, 'latest.yml path must be ComboCut-Setup.exe');
  assert.match(yml, /url:\s*ComboCut-Setup\.exe\s*$/m, 'latest.yml url must be ComboCut-Setup.exe');

  const sha512Match = yml.match(/^sha512:\s*([A-Za-z0-9+/=]+)\s*$/m);
  assert.ok(sha512Match, 'latest.yml missing sha512 field');

  const fileHash = crypto.createHash('sha512').update(fs.readFileSync(setupExePath)).digest('base64');
  assert.equal(sha512Match[1], fileHash, 'latest.yml sha512 does not match ComboCut-Setup.exe');

  const exeFiles = fs.readdirSync(releaseDir).filter((f) => f.toLowerCase().endsWith('.exe'));
  assert.deepEqual(exeFiles, ['ComboCut-Setup.exe'], `Unexpected EXE files in release/: ${exeFiles.join(', ')}`);

  const sha256Path = path.join(releaseDir, 'SHA256SUMS.txt');
  assert.ok(fs.existsSync(sha256Path), 'release/SHA256SUMS.txt is missing');
  const sha256Txt = fs.readFileSync(sha256Path, 'utf8');
  assert.match(sha256Txt, /ComboCut-Setup\.exe/, 'SHA256SUMS.txt must list ComboCut-Setup.exe');

  console.log('[verify-updater] release/latest.yml, single ComboCut-Setup.exe & SHA-512 match: PASS');
}
