import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  BINS,
  TEMP_DIR,
  WATERMARKS_DIR,
  WATERMARK_FONTS_DIR,
  WAVEFORMS_DIR,
  resolveExportsDir,
} from '../config/paths.js';
import {
  getClipEdit,
  getPinnedClip,
  getSettings,
  saveClipEdit,
  type ClipAudioTrackEdit,
  type ClipEditState,
} from '../db/database.js';
import { getCachedGpuEncoder } from './gpuDetector.js';
import { setBelowNormalPriority } from '../utils/process.js';

export interface RenderJobStatus {
  jobId: string;
  clipId: number;
  status: 'running' | 'done' | 'error' | 'cancelled';
  progressPct: number;
  filename?: string;
  exportPath?: string;
  downloadUrl?: string;
  error?: string;
}

interface ActiveRenderJob extends RenderJobStatus {
  proc?: ChildProcess;
  tempFiles: string[];
}

const renderJobs = new Map<string, ActiveRenderJob>();

export function probeClipAudioStreams(filePath: string): Promise<ClipAudioTrackEdit[]> {
  return new Promise((resolve) => {
    if (!fs.existsSync(BINS.ffprobe) || !fs.existsSync(filePath)) {
      resolve([{ index: 0, label: 'Master Audio', volume: 1, muted: false }]);
      return;
    }
    execFile(
      BINS.ffprobe,
      ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', filePath],
      { windowsHide: true, timeout: 5000 },
      (_err, stdout) => {
        const lines = (stdout || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (lines.length >= 3) {
          resolve([
            { index: 0, label: 'Game (Track 1)', volume: 1, muted: false },
            { index: 1, label: 'Discord (Track 2)', volume: 1, muted: false },
            { index: 2, label: 'Mic (Track 3)', volume: 1, muted: false },
          ]);
        } else if (lines.length === 2) {
          resolve([
            { index: 0, label: 'Audio Track 1', volume: 1, muted: false },
            { index: 1, label: 'Audio Track 2', volume: 1, muted: false },
          ]);
        } else {
          resolve([{ index: 0, label: 'Master Audio', volume: 1, muted: false }]);
        }
      },
    );
  });
}

export async function getOrGenerateWaveform(clipId: number, filePath: string): Promise<number[]> {
  fs.mkdirSync(WAVEFORMS_DIR, { recursive: true });
  const cachePath = path.join(WAVEFORMS_DIR, `clip-${clipId}.json`);
  if (fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as { bins?: number[] };
      if (Array.isArray(cached.bins) && cached.bins.length > 0) return cached.bins;
    } catch {
      // regenerate
    }
  }

  if (!fs.existsSync(filePath) || !fs.existsSync(BINS.ffmpeg)) {
    return [];
  }

  const pcm = await new Promise<Buffer>((resolve) => {
    const proc = spawn(
      BINS.ffmpeg,
      ['-hide_banner', '-loglevel', 'error', '-i', filePath, '-vn', '-ac', '1', '-ar', '2000', '-f', 's16le', 'pipe:1'],
      { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true },
    );
    setBelowNormalPriority(proc);
    const chunks: Buffer[] = [];
    proc.stdout?.on('data', (c: Buffer) => chunks.push(c));
    proc.on('close', () => resolve(Buffer.concat(chunks)));
    proc.on('error', () => resolve(Buffer.alloc(0)));
  });

  const sampleCount = Math.floor(pcm.length / 2);
  const binCount = 140;
  let bins: number[];
  if (sampleCount < binCount) {
    bins = Array.from({ length: 48 }, () => 0.2);
  } else {
    const step = Math.floor(sampleCount / binCount);
    const rawBins: number[] = [];
    let globalMax = 1;
    for (let b = 0; b < binCount; b++) {
      let peak = 0;
      const start = b * step;
      for (let i = start; i < start + step; i += 2) {
        const v = Math.abs(pcm.readInt16LE(i * 2));
        if (v > peak) peak = v;
      }
      if (peak > globalMax) globalMax = peak;
      rawBins.push(peak);
    }
    bins = rawBins.map((v) => Math.round((v / globalMax) * 1000) / 1000);
  }

  try {
    fs.writeFileSync(cachePath, JSON.stringify({ bins }), 'utf8');
  } catch {
    // ignore cache write error
  }
  return bins;
}

export function getClipRenderJob(jobId: string): RenderJobStatus | null {
  const j = renderJobs.get(jobId);
  if (!j) return null;
  return {
    jobId: j.jobId,
    clipId: j.clipId,
    status: j.status,
    progressPct: j.progressPct,
    filename: j.filename,
    exportPath: j.exportPath,
    downloadUrl: j.downloadUrl,
    error: j.error,
  };
}

export function cancelClipRenderJob(jobId: string): RenderJobStatus | null {
  const job = renderJobs.get(jobId);
  if (!job) return null;
  if (job.status === 'running') {
    job.status = 'cancelled';
    const pid = job.proc?.pid;
    if (pid) {
      if (process.platform === 'win32') {
        try {
          spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], {
            windowsHide: true,
            timeout: 5000,
            stdio: 'ignore',
          });
        } catch {
          // ignore
        }
      } else {
        try {
          job.proc?.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }
  }
  return getClipRenderJob(jobId);
}

export async function startClipRenderJob(
  clipId: number,
  opts?: {
    watermarkCompositePng?: string;
    textOverlayPngs?: Array<{ id: string; pngDataUrl: string; x: number; y: number; startSec: number; endSec: number }>;
  },
): Promise<RenderJobStatus> {
  const clip = getPinnedClip(clipId);
  if (!clip || !fs.existsSync(clip.filePath)) {
    throw new Error('Clip not found');
  }

  const probedTracks = await probeClipAudioStreams(clip.filePath);
  const streamCount = probedTracks.length;
  const edit: ClipEditState =
    getClipEdit(clipId) ??
    saveClipEdit({
      clipId,
      keptSegments: [{ id: 'seg-1', startSec: 0, endSec: Math.max(1, clip.durationSec || 30) }],
      audioTracks: probedTracks,
      textOverlays: [],
      targetAspect: '9:16',
      inSec: 0,
      outSec: Math.max(1, clip.durationSec || 30),
      cuts: [],
      volT1: 1,
      volT2: 1,
      volT3: 1,
      muteT1: false,
      muteT2: false,
      muteT3: false,
      overlayText: '',
      overlayPos: 'bottom',
      overlayFont: 'Inter',
      overlayColor: '#FFFFFF',
    });

  const keptSegments =
    edit.keptSegments.length > 0
      ? [...edit.keptSegments].filter((s) => s.endSec > s.startSec).sort((a, b) => a.startSec - b.startSec)
      : [{ id: 'seg-1', startSec: edit.inSec, endSec: Math.max(edit.inSec + 0.5, edit.outSec) }];

  const totalKeptSec = Math.max(
    0.5,
    keptSegments.reduce((acc, s) => acc + (s.endSec - s.startSec), 0),
  );

  const jobId = `render-${clipId}-${Date.now()}`;
  const exportsDir = resolveExportsDir();
  fs.mkdirSync(exportsDir, { recursive: true });
  fs.mkdirSync(TEMP_DIR, { recursive: true });

  const outName = `edited-${clipId}-${Date.now()}.mp4`;
  const outPath = path.join(exportsDir, outName);

  const job: ActiveRenderJob = {
    jobId,
    clipId,
    status: 'running',
    progressPct: 0,
    filename: outName,
    exportPath: outPath,
    downloadUrl: `/exports/${outName}`,
    tempFiles: [],
  };
  renderJobs.set(jobId, job);

  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-i', clip.filePath];
  const filterParts: string[] = [];
  const concatInputs: string[] = [];

  const tracks = edit.audioTracks.length > 0 ? edit.audioTracks : probedTracks;
  const usedTrackCount = Math.min(streamCount, tracks.length);
  const activeUnmuted = tracks.slice(0, usedTrackCount).filter((t) => !t.muted && t.volume > 0).length;

  keptSegments.forEach((seg, i) => {
    const vLab = `v${i}`;
    const aLab = `a${i}`;
    filterParts.push(`[0:v]trim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},setpts=PTS-STARTPTS[${vLab}]`);

    if (usedTrackCount >= 2) {
      const amixInputs: string[] = [];
      for (let t = 0; t < usedTrackCount; t++) {
        const tr = tracks[t];
        const vol = tr.muted ? 0 : Math.min(2, Math.max(0, tr.volume));
        const tLab = `a${i}_${t}`;
        filterParts.push(
          `[0:a:${t}]atrim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},asetpts=PTS-STARTPTS,volume=${vol.toFixed(2)}[${tLab}]`,
        );
        amixInputs.push(`[${tLab}]`);
      }
      const normGain = activeUnmuted > 1 ? 1 / Math.sqrt(activeUnmuted) : 1;
      filterParts.push(
        `${amixInputs.join('')}amix=inputs=${usedTrackCount}:duration=longest:normalize=0,volume=${normGain.toFixed(3)}[${aLab}]`,
      );
    } else {
      const tr = tracks[0] ?? { volume: edit.volT1, muted: edit.muteT1 };
      const vol = tr.muted ? 0 : Math.min(2, Math.max(0, tr.volume));
      filterParts.push(
        `[0:a:0]atrim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},asetpts=PTS-STARTPTS,volume=${vol.toFixed(2)}[${aLab}]`,
      );
    }
    concatInputs.push(`[${vLab}][${aLab}]`);
  });

  filterParts.push(`${concatInputs.join('')}concat=n=${keptSegments.length}:v=1:a=1[vc][ac]`);

  const is16x9 = edit.targetAspect === '16:9';
  const targetW = is16x9 ? 1920 : 1080;
  const targetH = is16x9 ? 1080 : 1920;
  if (is16x9) {
    filterParts.push(`[vc]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2[vs]`);
  } else {
    filterParts.push(`[vc]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920[vs]`);
  }

  let vCur = 'vs';
  let nextInputIdx = 1;

  // Layer Pass 3 Watermark Studio composite PNG (or headless fallback)
  const wm = getSettings().watermarkConfig;
  const wmVp = is16x9 ? wm.layout16x9 : wm.layout9x16;
  const wmX = Math.max(0, Math.round(targetW * wmVp.x));
  const wmY = Math.max(0, Math.round(targetH * wmVp.y));

  if (wm.mode !== 'off' && opts?.watermarkCompositePng) {
    const b64 = opts.watermarkCompositePng.includes(',')
      ? opts.watermarkCompositePng.split(',')[1]
      : opts.watermarkCompositePng;
    if (b64) {
      const wmPngPath = path.join(TEMP_DIR, `${jobId}-wm.png`);
      fs.writeFileSync(wmPngPath, Buffer.from(b64, 'base64'));
      job.tempFiles.push(wmPngPath);
      args.push('-i', wmPngPath);
      filterParts.push(`[${vCur}][${nextInputIdx}:v]overlay=${wmX}:${wmY}[vwm]`);
      vCur = 'vwm';
      nextInputIdx++;
    }
  } else if (wm.mode !== 'off') {
    const logoFile = wm.activeLogoPath || wm.logoFilename;
    const logoPath = logoFile ? path.join(WATERMARKS_DIR, path.basename(logoFile)) : '';
    if ((wm.mode === 'logo' || wm.mode === 'logo_text') && logoPath && fs.existsSync(logoPath)) {
      args.push('-i', logoPath);
      const logoW = Math.max(36, Math.round(96 * wmVp.scale));
      filterParts.push(`[${nextInputIdx}:v]scale=${logoW}:-1,format=rgba,colorchannelmixer=aa=${wmVp.opacity.toFixed(2)}[wmlogo]`);
      filterParts.push(`[${vCur}][wmlogo]overlay=${wmX}:${wmY}[vwmlogo]`);
      vCur = 'vwmlogo';
      nextInputIdx++;
    }
  }

  // Layer static text overlays (rendered PNGs from UI or headless drawtext fallback)
  if (opts?.textOverlayPngs && opts.textOverlayPngs.length > 0) {
    opts.textOverlayPngs.forEach((ov, idx) => {
      const b64 = ov.pngDataUrl.includes(',') ? ov.pngDataUrl.split(',')[1] : ov.pngDataUrl;
      if (!b64) return;
      const p = path.join(TEMP_DIR, `${jobId}-txt-${idx}.png`);
      fs.writeFileSync(p, Buffer.from(b64, 'base64'));
      job.tempFiles.push(p);
      args.push('-i', p);
      const tx = Math.max(0, Math.round(targetW * ov.x));
      const ty = Math.max(0, Math.round(targetH * ov.y));
      const outLab = `vtxt${idx}`;
      filterParts.push(
        `[${vCur}][${nextInputIdx}:v]overlay=${tx}:${ty}:enable='between(t,${ov.startSec.toFixed(2)},${ov.endSec.toFixed(2)})'[${outLab}]`,
      );
      vCur = outLab;
      nextInputIdx++;
    });
  } else if (edit.textOverlays.length > 0) {
    edit.textOverlays.forEach((ov, idx) => {
      if (!ov.text.trim()) return;
      const txtPath = path.join(TEMP_DIR, `${jobId}-txt-${idx}.txt`);
      fs.writeFileSync(txtPath, ov.text.trim(), 'utf8');
      job.tempFiles.push(txtPath);
      const escTxt = txtPath.replace(/\\/g, '/').replace(/:/g, '\\:');
      const tx = Math.max(0, Math.round(targetW * ov.x));
      const ty = Math.max(0, Math.round(targetH * ov.y));
      const fontFile = wm.activeFontFile ? path.join(WATERMARK_FONTS_DIR, path.basename(wm.activeFontFile)) : '';
      const fontOpt =
        fontFile && fs.existsSync(fontFile)
          ? `:fontfile='${fontFile.replace(/\\/g, '/').replace(/:/g, '\\:')}'`
          : `:font='${ov.fontFamily}'`;
      const outLab = `vtxt${idx}`;
      filterParts.push(
        `[${vCur}]drawtext=textfile='${escTxt}'${fontOpt}:fontsize=${Math.round(ov.fontSize || 36)}:fontcolor=${ov.color}:borderw=2:bordercolor=black:x=${tx}:y=${ty}:enable='between(t,${ov.startSec.toFixed(2)},${ov.endSec.toFixed(2)})'[${outLab}]`,
      );
      vCur = outLab;
    });
  }

  filterParts.push(`[${vCur}]format=yuv420p[vfinal]`);

  const gpu = getCachedGpuEncoder()?.selected ?? 'libx264';
  const buildArgsForEncoder = (enc: string): string[] => [
    ...args,
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    '[vfinal]',
    '-map',
    '[ac]',
    '-c:v',
    enc,
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    outPath,
  ];

  // Run render in background and return job status immediately
  void (async () => {
    const runPass = (enc: string) =>
      new Promise<{ ok: boolean; err: string }>((resolve) => {
        const proc = spawn(BINS.ffmpeg, buildArgsForEncoder(enc), {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });
        setBelowNormalPriority(proc);
        job.proc = proc;
        let stderr = '';
        proc.stdout?.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf8');
          const m = text.match(/out_time_us=(\d+)/g);
          if (m && m.length > 0) {
            const last = m[m.length - 1];
            const us = Number.parseInt(last.split('=')[1] ?? '0', 10);
            const curSec = us / 1_000_000;
            job.progressPct = Math.min(99, Math.max(job.progressPct, Math.round((curSec / totalKeptSec) * 100)));
          }
        });
        proc.stderr?.on('data', (c: Buffer) => {
          stderr += c.toString('utf8');
        });
        proc.on('close', (code) => {
          resolve({ ok: code === 0 && fs.existsSync(outPath), err: stderr.trim() });
        });
        proc.on('error', (e) => resolve({ ok: false, err: e.message }));
      });

    try {
      let res = await runPass(gpu);
      if (!res.ok && job.status === 'running' && gpu !== 'libx264') {
        res = await runPass('libx264');
      }
      if (job.status === 'cancelled') {
        if (fs.existsSync(outPath)) fs.rmSync(outPath, { force: true });
      } else if (res.ok) {
        job.status = 'done';
        job.progressPct = 100;
      } else {
        job.status = 'error';
        job.error = res.err || 'FFmpeg render failed';
      }
    } finally {
      for (const f of job.tempFiles) {
        try {
          if (fs.existsSync(f)) fs.rmSync(f, { force: true });
        } catch {
          // ignore
        }
      }
    }
  })();

  return getClipRenderJob(jobId)!;
}
