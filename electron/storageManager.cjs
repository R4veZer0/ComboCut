const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_LOGS_BYTES = 20 * 1024 * 1024;

function getManagedDirs(userDataDir, customBufferDir) {
  const root = path.resolve(userDataDir);
  return {
    root,
    buffer: customBufferDir ? path.resolve(customBufferDir) : path.join(root, 'buffer'),
    defaultBuffer: path.join(root, 'buffer'),
    temp: path.join(root, 'temp'),
    previews: path.join(root, 'previews'),
    waveforms: path.join(root, 'waveforms'),
    logs: path.join(root, 'logs'),
    network: path.join(root, 'Network'),
    sessionStorage: path.join(root, 'Session Storage'),
    models: path.join(root, 'models'),
    watermarks: path.join(root, 'watermarks'),
    data: path.join(root, 'data'),
  };
}

function emptyDirSync(dirPath) {
  let deleted = 0;
  if (!dirPath || !fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
    return deleted;
  }
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      try {
        fs.rmSync(full, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        deleted++;
      } catch {
        // Best-effort if another handle is still closing
      }
    }
  } catch {
    // ignore
  }
  return deleted;
}

function clearTransientCaches(userDataDir, customBufferDir) {
  const dirs = getManagedDirs(userDataDir, customBufferDir);
  const targets = new Set([dirs.defaultBuffer, dirs.buffer, dirs.temp, dirs.previews, dirs.waveforms]);
  let deleted = 0;
  for (const dir of targets) {
    deleted += emptyDirSync(dir);
  }
  return deleted;
}

function cleanChromiumTmpFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return 0;
  let removed = 0;
  try {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (entry.name.toLowerCase().endsWith('.tmp')) {
        try {
          fs.rmSync(path.join(dirPath, entry.name), { force: true, maxRetries: 3, retryDelay: 100 });
          removed++;
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
  return removed;
}

function pruneLogsSync(userDataDir) {
  const dirs = getManagedDirs(userDataDir);
  fs.mkdirSync(dirs.logs, { recursive: true });
  const now = Date.now();
  const files = [];

  try {
    for (const entry of fs.readdirSync(dirs.logs, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const full = path.join(dirs.logs, entry.name);
      try {
        const stat = fs.statSync(full);
        if (now - stat.mtimeMs > SEVEN_DAYS_MS) {
          fs.rmSync(full, { force: true });
        } else {
          files.push({ full, size: stat.size, mtimeMs: stat.mtimeMs });
        }
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }

  // Cap total logs <= 20 MB by deleting oldest first
  files.sort((a, b) => a.mtimeMs - b.mtimeMs);
  let total = files.reduce((acc, f) => acc + f.size, 0);
  for (const f of files) {
    if (total <= MAX_LOGS_BYTES) break;
    try {
      fs.rmSync(f.full, { force: true });
      total -= f.size;
    } catch {
      // ignore
    }
  }

  // Also cap startup.log at 5 MB
  const startupLog = path.join(dirs.root, 'startup.log');
  if (fs.existsSync(startupLog)) {
    try {
      const st = fs.statSync(startupLog);
      if (st.size > 5 * 1024 * 1024) {
        fs.writeFileSync(startupLog, '', 'utf8');
      }
    } catch {
      // ignore
    }
  }
}

function killProcessTreeSync(pid) {
  if (!pid || !Number.isFinite(pid)) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], {
        windowsHide: true,
        timeout: 5000,
        stdio: 'ignore',
      });
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch {
    // Process may already have exited
  }
}

function sweepOnStartup(userDataDir, customBufferDir) {
  const deletedTransient = clearTransientCaches(userDataDir, customBufferDir);
  const dirs = getManagedDirs(userDataDir, customBufferDir);
  const deletedTmp =
    cleanChromiumTmpFiles(dirs.network) + cleanChromiumTmpFiles(dirs.sessionStorage);
  pruneLogsSync(userDataDir);
  return { deletedTransient, deletedTmp };
}

function cleanupOnQuit(userDataDir, pidsToKill = [], customBufferDir) {
  for (const pid of pidsToKill) {
    killProcessTreeSync(pid);
  }
  return clearTransientCaches(userDataDir, customBufferDir);
}

module.exports = {
  getManagedDirs,
  emptyDirSync,
  clearTransientCaches,
  cleanChromiumTmpFiles,
  pruneLogsSync,
  killProcessTreeSync,
  sweepOnStartup,
  cleanupOnQuit,
};
