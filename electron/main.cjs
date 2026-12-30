const { app, BrowserWindow, globalShortcut, dialog, ipcMain, shell, Tray, Menu, nativeImage, net, desktopCapturer } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const StorageManager = require('./storageManager.cjs');
const { initUpdaterService, RELEASE_URL } = require('./updaterService.cjs');

const API_URL = 'http://127.0.0.1:3001/api/status';
const PIN_URL = 'http://127.0.0.1:3001/api/clips/pin';
const APP_URL = 'http://127.0.0.1:3001';

let backendProc = null;
let mainWindow = null;
let tray = null;
let isQuitting = false;
let isQuittingCleanupDone = false;
let updaterService = null;
let lastUpdateStatus = {
  state: 'idle',
  currentVersion: app.getVersion(),
  availableVersion: null,
  releaseNotes: null,
  percent: 0,
  bytesPerSecond: 0,
  transferred: 0,
  total: 0,
  error: null,
  message: '',
  releaseUrl: RELEASE_URL,
};
let startupLogPath = '';
let stderrTail = '';

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

function appendStartupLog(line) {
  if (!startupLogPath) return;
  try {
    fs.appendFileSync(startupLogPath, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
  } catch {
    // ignore log write failures
  }
}

function sendUpdateStatus(status) {
  lastUpdateStatus = status;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update-status', status);
  }
}

function isSilentUpdaterError(err) {
  const msg = err instanceof Error ? err.message : String(err || '');
  const statusCode = err && typeof err === 'object' ? err.statusCode : undefined;
  const code = err && typeof err === 'object' ? String(err.code || '') : '';
  return (
    statusCode === 404 ||
    /\b404\b|cannot find latest\.yml|no published versions/i.test(msg) ||
    /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|net::ERR_/i.test(
      `${code} ${msg}`
    )
  );
}

function performSyncQuitCleanup() {
  if (isQuittingCleanupDone) return;
  isQuitting = true;
  if (updaterService) updaterService.dispose();
  if (tray) {
    tray.destroy();
    tray = null;
  }
  globalShortcut.unregisterAll();
  const pids = backendProc && backendProc.pid ? [backendProc.pid] : [];
  killBackendTree();
  StorageManager.cleanupOnQuit(app.getPath('userData'), pids);
  isQuittingCleanupDone = true;
}

function setupAutoUpdater() {
  updaterService = initUpdaterService({
    autoUpdater,
    appVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    onStatus: (nextStatus) => sendUpdateStatus(nextStatus),
    onBeforeQuitForUpdate: () => {
      performSyncQuitCleanup();
    },
  });
  lastUpdateStatus = updaterService.getUpdateStatus();

  ipcMain.handle('desktop:getCaptureSources', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
    });
    return sources.map((s) => ({
      id: s.id,
      name: s.name,
      displayId: s.display_id || '',
      thumbnailDataUrl: s.thumbnail.toDataURL(),
    }));
  });

  ipcMain.handle('updater:check', async () => {
    return updaterService.checkForUpdates();
  });

  ipcMain.handle('updater:download', async () => {
    return updaterService.downloadUpdate();
  });

  ipcMain.handle('updater:install', () => {
    updaterService.quitAndInstall();
  });

  ipcMain.handle('updater:status', () => {
    return updaterService.getUpdateStatus();
  });

  ipcMain.handle('updater:setPrefs', (_event, prefs) => {
    return updaterService.setUpdatePrefs(prefs || {});
  });

  ipcMain.handle('shell:openExternal', async (_event, targetUrl) => {
    if (typeof targetUrl === 'string' && /^https?:\/\//i.test(targetUrl)) {
      await shell.openExternal(targetUrl);
      return true;
    }
    return false;
  });

  ipcMain.handle('dialog:selectDirectory', async (_event, defaultPath) => {
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Select DVR Buffer & Exports Folder',
      defaultPath: typeof defaultPath === 'string' && defaultPath.length > 0 ? defaultPath : undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle('shell:openFolder', async (_event, targetPath) => {
    if (typeof targetPath !== 'string' || targetPath.trim().length === 0) return '';
    return shell.openPath(targetPath);
  });

  ipcMain.handle('submit-feedback', async (_event, payload) => {
    const formResponseUrl =
      'https://docs.google.com/forms/d/e/1FAIpQLScvFtxFP5VNPmXfpCD2TVraARn2lu01ZGckajkMXcRupW2edw/formResponse';
    const fallbackUrl = 'https://forms.gle/AgcZhtAgxkM3UJxG7';

    const params = new URLSearchParams();
    params.set('entry.1002976204', String(payload?.category || 'Bug Report / Crash'));
    params.set('entry.55595861', String(payload?.details || ''));
    params.set('entry.94588325', String(payload?.handle || 'Anonymous'));
    params.set('entry.210789531', String(payload?.diagnostics || ''));

    try {
      const response = await net.fetch(formResponseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: params.toString(),
      });
      if (response.status === 200) {
        return { ok: true, status: response.status };
      }
      await shell.openExternal(fallbackUrl);
      return {
        ok: false,
        status: response.status,
        fallbackOpened: true,
        error: `Google Forms returned HTTP ${response.status}. Opened form in browser.`,
      };
    } catch (err) {
      await shell.openExternal(fallbackUrl);
      return {
        ok: false,
        fallbackOpened: true,
        error: err instanceof Error ? err.message : 'Network error reaching Google Forms',
      };
    }
  });

  if (app.isPackaged) {
    void autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }
}

function startBackend() {
  const isPackaged = app.isPackaged;
  const userDataDir = app.getPath('userData');
  const videosDir = app.getPath('videos');
  const resourcesDir = isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');

  fs.mkdirSync(userDataDir, { recursive: true });
  startupLogPath = path.join(userDataDir, 'startup.log');
  fs.writeFileSync(startupLogPath, `[${new Date().toISOString()}] === ComboCut Desktop Startup ===\n`, 'utf8');

  const unpackedRoot = isPackaged
    ? path.join(resourcesDir, 'app.asar.unpacked')
    : path.resolve(__dirname, '..');

  const serverEntry = path.join(unpackedRoot, 'server', 'dist', 'index.js');
  const clientDist = path.join(unpackedRoot, 'client', 'dist');

  appendStartupLog(`isPackaged=${isPackaged}`);
  appendStartupLog(`serverEntry=${serverEntry} (exists=${fs.existsSync(serverEntry)})`);
  appendStartupLog(`clientDist=${clientDist} (exists=${fs.existsSync(clientDist)})`);
  appendStartupLog(`COMBOCUT_USER_DATA=${userDataDir}`);
  appendStartupLog(`COMBOCUT_RESOURCES_PATH=${resourcesDir}`);
  appendStartupLog(`COMBOCUT_VIDEOS_DIR=${videosDir}`);

  stderrTail = '';
  backendProc = spawn(process.execPath, [serverEntry], {
    cwd: userDataDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: '3001',
      COMBOCUT_SERVE_CLIENT: 'true',
      COMBOCUT_RESOURCES_PATH: resourcesDir,
      COMBOCUT_USER_DATA: userDataDir,
      COMBOCUT_VIDEOS_DIR: videosDir,
      COMBOCUT_CLIENT_DIR: clientDist,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  backendProc.stdout.on('data', (d) => {
    const text = d.toString('utf8');
    process.stdout.write(`[Backend] ${text}`);
    appendStartupLog(`[stdout] ${text.trimEnd()}`);
  });

  backendProc.stderr.on('data', (d) => {
    const text = d.toString('utf8');
    process.stderr.write(`[Backend ERR] ${text}`);
    stderrTail = (stderrTail + text).slice(-2000);
    appendStartupLog(`[stderr] ${text.trimEnd()}`);
  });

  backendProc.on('exit', (code, signal) => {
    appendStartupLog(`[exit] code=${code} signal=${signal}`);
  });
}

function waitForBackend(timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    let settled = false;

    const fail = (reason) => {
      if (settled) return;
      settled = true;
      const details = stderrTail.trim()
        ? `${reason}\n\nBackend stderr:\n${stderrTail.trim()}\n\nLog: ${startupLogPath}`
        : `${reason}\n\nLog: ${startupLogPath}`;
      reject(new Error(details));
    };

    if (backendProc) {
      backendProc.once('exit', (code, signal) => {
        if (!settled) {
          fail(`Backend exited prematurely (code=${code}, signal=${signal})`);
        }
      });
    }

    const probe = () => {
      if (settled) return;
      const req = http.get(API_URL, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          settled = true;
          resolve();
        } else if (Date.now() - start > timeoutMs) {
          fail(`Backend returned status ${res.statusCode}`);
        } else {
          setTimeout(probe, 300);
        }
      });
      req.on('error', () => {
        if (settled) return;
        if (Date.now() - start > timeoutMs) {
          fail('Backend startup timed out');
        } else {
          setTimeout(probe, 300);
        }
      });
    };
    probe();
  });
}

function triggerGlobalPin() {
  const payload = JSON.stringify({
    triggerSource: 'hotkey',
    triggerLabel: 'Global Hotkey Pin',
    durationSec: 60,
  });
  const req = http.request(
    PIN_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      },
    },
    (res) => res.resume(),
  );
  req.on('error', (err) => console.warn('[Hotkey] Pin failed:', err.message));
  req.write(payload);
  req.end();
}

function killBackendTree() {
  if (backendProc && backendProc.pid) {
    StorageManager.killProcessTreeSync(backendProc.pid);
    backendProc = null;
  }

  if (process.platform === 'win32') {
    for (const img of ['mediamtx.exe', 'ffmpeg.exe', 'whisper-cli.exe', 'wasapi-capture.exe']) {
      try {
        spawnSync('taskkill', ['/F', '/T', '/IM', img], {
          stdio: 'ignore',
          windowsHide: true,
          timeout: 5000,
        });
      } catch {
        // ignore if not running
      }
    }
  }
}

function createTrayIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const border = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      const dot = x >= 5 && x <= 10 && y >= 5 && y <= 10;
      if (border) {
        buf[idx] = 99;
        buf[idx + 1] = 102;
        buf[idx + 2] = 241;
        buf[idx + 3] = 255;
      } else if (dot) {
        buf[idx] = 244;
        buf[idx + 1] = 63;
        buf[idx + 2] = 94;
        buf[idx + 3] = 255;
      } else {
        buf[idx] = 24;
        buf[idx + 1] = 24;
        buf[idx + 2] = 27;
        buf[idx + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBuffer(buf, { width: size, height: size });
}

function showMainWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  if (tray) return;
  const trayPath = path.join(__dirname, '..', 'build-resources', 'tray-icon.png');
  const trayImg = fs.existsSync(trayPath) ? nativeImage.createFromPath(trayPath) : createTrayIcon();
  tray = new Tray(trayImg.isEmpty() ? createTrayIcon() : trayImg);
  tray.setToolTip(`ComboCut Control Room (v${app.getVersion()})`);
  const menu = Menu.buildFromTemplate([
    { label: 'Show ComboCut', click: () => showMainWindow() },
    {
      label: 'Minimize to Tray',
      click: () => {
        if (mainWindow) mainWindow.hide();
      },
    },
    { type: 'separator' },
    { label: 'Mark Highlight (F9)', click: () => triggerGlobalPin() },
    { type: 'separator' },
    {
      label: 'Quit ComboCut',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => showMainWindow());
}

function createWindow() {
  const winIconPath = path.join(__dirname, '..', 'build-resources', 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1180,
    minHeight: 740,
    icon: fs.existsSync(winIconPath) ? winIconPath : undefined,
    backgroundColor: '#0B0D14',
    title: `ComboCut Control Room (v${app.getVersion()})`,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  mainWindow.loadURL(APP_URL);
  mainWindow.webContents.on('did-finish-load', () => {
    if (lastUpdateStatus.state !== 'idle') {
      mainWindow.webContents.send('update-status', lastUpdateStatus);
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // Crash-proof startup sweep BEFORE spawning backend/FFmpeg
  try {
    StorageManager.sweepOnStartup(app.getPath('userData'));
  } catch (err) {
    console.warn('[Storage] Startup sweep warning:', err);
  }

  startBackend();
  try {
    await waitForBackend();
  } catch (err) {
    dialog.showErrorBox('ComboCut Startup Error', err.message);
    killBackendTree();
    app.quit();
    return;
  }

  for (const accel of ['CommandOrControl+Shift+H', 'F9']) {
    try {
      globalShortcut.register(accel, triggerGlobalPin);
    } catch {
      // ignore if key is claimed by another app
    }
  }

  setupAutoUpdater();
  createTray();
  createWindow();

  // Sync persisted auto-update preferences from backend and schedule 8s startup check if enabled
  try {
    const res = await net.fetch('http://127.0.0.1:3001/api/settings');
    if (res.ok) {
      const settings = await res.json();
      updaterService.setUpdatePrefs({
        autoCheckUpdates: settings.autoCheckUpdates !== false,
        autoDownloadUpdates: settings.autoDownloadUpdates !== false,
      });
    }
  } catch {
    // default prefs remain active
  }
  updaterService.scheduleStartupAndPeriodicChecks();
});

app.on('before-quit', (event) => {
  if (isQuittingCleanupDone) return;
  event.preventDefault();

  const safetyTimer = setTimeout(() => {
    isQuittingCleanupDone = true;
    app.exit(0);
  }, 6000);

  try {
    performSyncQuitCleanup();
  } finally {
    clearTimeout(safetyTimer);
    isQuittingCleanupDone = true;
    app.quit();
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
