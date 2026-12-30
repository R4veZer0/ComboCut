import fs from 'node:fs';
import path from 'node:path';
import {
  RUNTIME_DIR,
  WATERMARKS_DIR,
  resolveBufferDir,
  resolvePinnedDir,
} from '../config/paths.js';
import {
  getSettings,
  listAiHighlights,
  listAllNonDismissedClips,
  updateAiHighlightStatus,
  updatePinnedClipStatus,
} from '../db/database.js';

export interface StorageBreakdown {
  appCacheBytes: number;
  aiModelsBytes: number;
  pendingQueueBytes: number;
  bufferDir: string;
  pendingQueueCount: number;
}

function dirSizeSync(dirPath: string): number {
  if (!dirPath || !fs.existsSync(dirPath)) return 0;
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, entry.name);
      try {
        if (entry.isDirectory()) {
          total += dirSizeSync(full);
        } else if (entry.isFile()) {
          total += fs.statSync(full).size;
        }
      } catch {
        // ignore concurrent deletion
      }
    }
  } catch {
    // ignore
  }
  return total;
}

export function emptyDirSync(dirPath: string): number {
  let deleted = 0;
  if (!dirPath) return 0;
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
    return 0;
  }
  try {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, entry.name);
      try {
        fs.rmSync(full, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        deleted++;
      } catch {
        // ignore locked handle
      }
    }
  } catch {
    // ignore
  }
  return deleted;
}

export function clearActiveBufferAndTemp(): { deletedFiles: number } {
  const settings = getSettings();
  const bufferDir = resolveBufferDir(settings.ramDiskEnabled ? settings.ramDiskPath : null);
  let deletedFiles = 0;
  for (const dir of [
    bufferDir,
    path.join(RUNTIME_DIR, 'buffer'),
    path.join(RUNTIME_DIR, 'temp'),
    path.join(RUNTIME_DIR, 'previews'),
    path.join(RUNTIME_DIR, 'waveforms'),
  ]) {
    deletedFiles += emptyDirSync(dir);
  }
  deletedFiles += cleanupOrphanedStaging();
  return { deletedFiles };
}

/**
 * Deletes orphaned .mp4/.wav files inside the internal pinned/staging directory
 * that have no matching non-dismissed record in studio.db.
 * Also auto-expires unreviewed pending AI clips > 7 days old when enabled.
 */
export function cleanupOrphanedStaging(): number {
  const settings = getSettings();
  const pinnedDir = resolvePinnedDir();
  if (!fs.existsSync(pinnedDir)) return 0;

  let removed = 0;
  if (settings.autoExpireUnreviewed7d) {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const item of listAiHighlights()) {
      if (item.status !== 'pending') continue;
      const createdMs = Date.parse(item.createdAt.replace(' ', 'T') + (item.createdAt.includes('Z') ? '' : 'Z'));
      if (Number.isFinite(createdMs) && createdMs < sevenDaysAgo) {
        updateAiHighlightStatus(item.id, 'dismissed');
        if (item.pinnedClipId) {
          updatePinnedClipStatus(item.pinnedClipId, 'dismissed');
        }
      }
    }
  }

  const activeFiles = new Set(
    listAllNonDismissedClips().map((c) => path.basename(c.filePath).toLowerCase()),
  );

  try {
    for (const entry of fs.readdirSync(pinnedDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (!lower.endsWith('.mp4') && !lower.endsWith('.wav') && !lower.endsWith('.tmp')) continue;
      const base = path.basename(entry.name).toLowerCase();
      const srtBase = base.replace(/\.srt$/i, '.mp4');
      if (lower.endsWith('.tmp') || (!activeFiles.has(base) && !activeFiles.has(srtBase))) {
        try {
          fs.rmSync(path.join(pinnedDir, entry.name), { force: true, maxRetries: 3, retryDelay: 100 });
          removed++;
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }

  // Ensure watermarks dir exists and is never touched
  fs.mkdirSync(WATERMARKS_DIR, { recursive: true });
  return removed;
}

export function deletePendingUnreviewedOnExit(): number {
  const settings = getSettings();
  if (!settings.autoDeleteUnreviewedOnExit) return 0;
  let removed = 0;
  for (const item of listAiHighlights()) {
    if (item.status !== 'pending') continue;
    updateAiHighlightStatus(item.id, 'dismissed');
    if (item.pinnedClipId) {
      updatePinnedClipStatus(item.pinnedClipId, 'dismissed');
    }
    if (item.clipFilename) {
      const full = path.join(resolvePinnedDir(), path.basename(item.clipFilename));
      if (fs.existsSync(full)) {
        try {
          fs.rmSync(full, { force: true, maxRetries: 3, retryDelay: 100 });
          removed++;
        } catch {
          // ignore
        }
      }
    }
  }
  return removed;
}

export function getStorageBreakdown(): StorageBreakdown {
  const settings = getSettings();
  const bufferDir = resolveBufferDir(settings.ramDiskEnabled ? settings.ramDiskPath : null);

  const appCacheBytes =
    dirSizeSync(bufferDir) +
    dirSizeSync(path.join(RUNTIME_DIR, 'temp')) +
    dirSizeSync(path.join(RUNTIME_DIR, 'previews')) +
    dirSizeSync(path.join(RUNTIME_DIR, 'waveforms'));

  const aiModelsBytes = dirSizeSync(path.join(RUNTIME_DIR, 'models'));

  const pendingHighlights = listAiHighlights().filter((i) => i.status === 'pending');
  let pendingQueueBytes = 0;
  const pinnedDir = resolvePinnedDir();
  for (const h of pendingHighlights) {
    if (!h.clipFilename) continue;
    const p = path.join(pinnedDir, path.basename(h.clipFilename));
    if (fs.existsSync(p)) {
      try {
        pendingQueueBytes += fs.statSync(p).size;
      } catch {
        // ignore
      }
    }
  }

  return {
    appCacheBytes,
    aiModelsBytes,
    pendingQueueBytes,
    bufferDir,
    pendingQueueCount: pendingHighlights.length,
  };
}
