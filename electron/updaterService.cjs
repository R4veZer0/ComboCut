const RELEASE_URL = 'https://github.com/R4veZer0/ComboCut/releases';

function stripHtml(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatReleaseNotes(notes) {
  if (!notes) return null;
  let text = '';
  if (typeof notes === 'string') {
    text = stripHtml(notes);
  } else if (Array.isArray(notes)) {
    text = notes
      .map((entry) => {
        if (!entry) return '';
        if (typeof entry === 'string') return stripHtml(entry);
        const header = entry.version ? `v${entry.version}: ` : '';
        return `${header}${stripHtml(entry.note || '')}`.trim();
      })
      .filter(Boolean)
      .join('\n');
  }
  if (!text) return null;
  return text.length > 600 ? `${text.slice(0, 597)}...` : text;
}

function formatUpdaterError(err) {
  const msg = String(err?.message || err || 'Unknown update error');
  if (/ERR_INTERNET_DISCONNECTED|ENOTFOUND|EAI_AGAIN|ENETUNREACH/i.test(msg)) {
    return 'Offline or unable to reach GitHub Releases.';
  }
  if (/403|rate limit/i.test(msg)) {
    return 'GitHub API rate limit reached. Try again later or open Releases.';
  }
  if (/404|Cannot find latest\.yml|No published versions/i.test(msg)) {
    return 'No published update manifest (latest.yml) found on GitHub Releases yet.';
  }
  if (/ETIMEDOUT|timeout/i.test(msg)) {
    return 'Connection to GitHub timed out.';
  }
  return msg.length > 180 ? `${msg.slice(0, 177)}...` : msg;
}

function initUpdaterService({
  autoUpdater,
  appVersion,
  isPackaged,
  initialPrefs = {},
  onStatus,
  onBeforeQuitForUpdate,
}) {
  let prefs = {
    autoCheckUpdates: initialPrefs.autoCheckUpdates !== false,
    autoDownloadUpdates: initialPrefs.autoDownloadUpdates !== false,
  };

  let isInstallingUpdate = false;
  let startupTimer = null;
  let periodicTimer = null;

  let status = {
    state: 'idle',
    currentVersion: appVersion || '0.3.0',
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

  const emit = (patch) => {
    status = { ...status, ...patch, releaseUrl: RELEASE_URL };
    if (typeof onStatus === 'function') {
      onStatus({ ...status });
    }
    return { ...status };
  };

  if (autoUpdater) {
    autoUpdater.allowPrerelease = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.autoDownload = prefs.autoDownloadUpdates;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      emit({
        state: 'checking',
        error: null,
        message: 'Checking GitHub Releases...',
      });
    });

    autoUpdater.on('update-available', (info) => {
      const version = info?.version || null;
      const notes = formatReleaseNotes(info?.releaseNotes);
      emit({
        state: 'available',
        availableVersion: version,
        releaseNotes: notes,
        percent: 0,
        bytesPerSecond: 0,
        transferred: 0,
        total: 0,
        error: null,
        message: version ? `Update v${version} available` : 'Update available',
      });
    });

    autoUpdater.on('update-not-available', () => {
      emit({
        state: 'up-to-date',
        availableVersion: null,
        releaseNotes: null,
        percent: 0,
        bytesPerSecond: 0,
        transferred: 0,
        total: 0,
        error: null,
        message: `Up to date (v${status.currentVersion})`,
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      const percent = Math.max(0, Math.min(100, Math.round(Number(progress?.percent || 0))));
      emit({
        state: 'downloading',
        percent,
        bytesPerSecond: Number(progress?.bytesPerSecond || 0),
        transferred: Number(progress?.transferred || 0),
        total: Number(progress?.total || 0),
        error: null,
        message: `Downloading update (${percent}%)...`,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      const version = info?.version || status.availableVersion;
      const notes = formatReleaseNotes(info?.releaseNotes) || status.releaseNotes;
      emit({
        state: 'downloaded',
        availableVersion: version,
        releaseNotes: notes,
        percent: 100,
        bytesPerSecond: 0,
        error: null,
        message: version ? `v${version} ready to install` : 'Update ready to install',
      });
    });

    autoUpdater.on('before-quit-for-update', () => {
      isInstallingUpdate = true;
      if (typeof onBeforeQuitForUpdate === 'function') {
        onBeforeQuitForUpdate();
      }
    });

    autoUpdater.on('error', (err) => {
      const formatted = formatUpdaterError(err);
      emit({
        state: 'error',
        error: formatted,
        message: formatted,
      });
    });
  }

  async function checkForUpdates() {
    if (!isPackaged) {
      return emit({
        state: 'up-to-date',
        availableVersion: null,
        error: null,
        message: 'Dev build — update checks active in installed releases',
      });
    }
    if (!autoUpdater) {
      return emit({
        state: 'error',
        error: 'Auto-updater module not available.',
        message: 'Auto-updater module not available.',
      });
    }
    try {
      emit({
        state: 'checking',
        error: null,
        message: 'Checking GitHub Releases...',
      });
      await autoUpdater.checkForUpdates();
      return getUpdateStatus();
    } catch (err) {
      const formatted = formatUpdaterError(err);
      return emit({
        state: 'error',
        error: formatted,
        message: formatted,
      });
    }
  }

  async function downloadUpdate() {
    if (!isPackaged) {
      return emit({
        state: 'up-to-date',
        error: null,
        message: 'Dev build — update downloads active in installed releases',
      });
    }
    if (!autoUpdater) {
      return emit({
        state: 'error',
        error: 'Auto-updater module not available.',
        message: 'Auto-updater module not available.',
      });
    }
    try {
      emit({
        state: 'downloading',
        percent: 0,
        error: null,
        message: 'Starting download...',
      });
      await autoUpdater.downloadUpdate();
      return getUpdateStatus();
    } catch (err) {
      const formatted = formatUpdaterError(err);
      return emit({
        state: 'error',
        error: formatted,
        message: formatted,
      });
    }
  }

  function quitAndInstall() {
    isInstallingUpdate = true;
    if (typeof onBeforeQuitForUpdate === 'function') {
      onBeforeQuitForUpdate();
    }
    if (autoUpdater && typeof autoUpdater.quitAndInstall === 'function') {
      autoUpdater.quitAndInstall(false, true);
    }
    return true;
  }

  function setUpdatePrefs(nextPrefs = {}) {
    if (typeof nextPrefs.autoCheckUpdates === 'boolean') {
      prefs.autoCheckUpdates = nextPrefs.autoCheckUpdates;
    }
    if (typeof nextPrefs.autoDownloadUpdates === 'boolean') {
      prefs.autoDownloadUpdates = nextPrefs.autoDownloadUpdates;
      if (autoUpdater) {
        autoUpdater.autoDownload = prefs.autoDownloadUpdates;
      }
    }
    if (periodicTimer) {
      clearInterval(periodicTimer);
      periodicTimer = null;
    }
    if (isPackaged && prefs.autoCheckUpdates) {
      periodicTimer = setInterval(() => {
        if (status.state !== 'downloading' && status.state !== 'downloaded') {
          checkForUpdates();
        }
      }, 6 * 60 * 60 * 1000);
      if (typeof periodicTimer.unref === 'function') periodicTimer.unref();
    }
    return { ...prefs };
  }

  function scheduleStartupAndPeriodicChecks() {
    if (!isPackaged || !prefs.autoCheckUpdates) return;
    if (startupTimer) clearTimeout(startupTimer);
    startupTimer = setTimeout(() => {
      checkForUpdates();
    }, 8000);
    if (typeof startupTimer.unref === 'function') startupTimer.unref();
    setUpdatePrefs(prefs);
  }

  function getUpdateStatus() {
    return { ...status };
  }

  function getIsInstallingUpdate() {
    return isInstallingUpdate;
  }

  function dispose() {
    if (startupTimer) {
      clearTimeout(startupTimer);
      startupTimer = null;
    }
    if (periodicTimer) {
      clearInterval(periodicTimer);
      periodicTimer = null;
    }
  }

  return {
    checkForUpdates,
    downloadUpdate,
    quitAndInstall,
    getUpdateStatus,
    setUpdatePrefs,
    getIsInstallingUpdate,
    scheduleStartupAndPeriodicChecks,
    dispose,
  };
}

module.exports = {
  RELEASE_URL,
  initUpdaterService,
  formatReleaseNotes,
  formatUpdaterError,
};
