import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { BINS, ensureRuntimeDirs, resolveBufferDir } from '../config/paths.js';
import { getSettings, type OffAirMode } from '../db/database.js';
import { getCachedGpuEncoder } from './gpuDetector.js';
import { AUDIO_PIPE_PATHS, type WasapiAudioManager } from './wasapiAudioManager.js';
import { forceKillProcessTree, gracefulStopFfmpeg, setBelowNormalPriority } from '../utils/process.js';
import { clearActiveBufferAndTemp } from './storageManager.js';

export type OffAirState = 'idle' | 'starting' | 'running' | 'stopping';

export interface DshowDeviceList {
  video: string[];
  audio: string[];
}

interface DshowVideoOption {
  kind: 'vcodec' | 'pixel_format';
  format: string;
  width: number;
  height: number;
  maxFps: number;
}

export interface OffAirStatus {
  state: OffAirState;
  running: boolean;
  pid: number | null;
  mode: OffAirMode;
  encoder: string;
  audioTracks: number;
  bufferDir: string;
  playlistUrl: string;
  dshowVideoDevice: string;
  webcamDevice: string;
  lastAutoReleaseReason: string | null;
  lastAutoReleaseAt: string | null;
  error?: string;
}

export class OffAirCaptureManager extends EventEmitter {
  private child: ChildProcess | null = null;
  private state: OffAirState = 'idle';
  private stopPromise: Promise<OffAirStatus> | null = null;
  private activeMode: OffAirMode = 'ddagrab';
  private activeEncoder = 'libx264';
  private activeAudioTracks = 0;
  private activeDshowVideo = '';
  private activeWebcam = '';
  private lastAutoReleaseReason: string | null = null;
  private lastAutoReleaseAt: string | null = null;
  private lastError: string | undefined;
  private readonly dshowOptionsCache = new Map<string, DshowVideoOption[]>();

  constructor(private readonly wasapiAudio: WasapiAudioManager) {
    super();
  }

  listDshowDevices(): Promise<DshowDeviceList> {
    return new Promise((resolve, reject) => {
      if (!fs.existsSync(BINS.ffmpeg)) {
        reject(new Error('ffmpeg.exe not found in /bin'));
        return;
      }

      execFile(
        BINS.ffmpeg,
        ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'],
        { windowsHide: true, timeout: 8000 },
        (_err, _stdout, stderr) => {
          const video: string[] = [];
          const audio: string[] = [];
          const lines = (stderr || '').split(/\r?\n/);

          for (const line of lines) {
            const match = line.match(/\]\s+"([^"]+)"\s+\((video|audio)\)/i);
            if (!match) continue;
            const name = match[1];
            const kind = match[2].toLowerCase();
            if (kind === 'video' && !video.includes(name)) video.push(name);
            if (kind === 'audio' && !audio.includes(name)) audio.push(name);
          }

          resolve({ video, audio });
        },
      );
    });
  }

  probeDshowOptions(deviceName: string): Promise<DshowVideoOption[]> {
    const cached = this.dshowOptionsCache.get(deviceName);
    if (cached) return Promise.resolve(cached);

    return new Promise((resolve) => {
      if (!fs.existsSync(BINS.ffmpeg) || !deviceName) {
        resolve([]);
        return;
      }
      execFile(
        BINS.ffmpeg,
        ['-hide_banner', '-list_options', 'true', '-f', 'dshow', '-i', `video=${deviceName}`],
        { windowsHide: true, timeout: 6000 },
        (_err, _stdout, stderr) => {
          const opts: DshowVideoOption[] = [];
          const lines = (stderr || '').split(/\r?\n/);
          for (const line of lines) {
            const codecM = line.match(/(vcodec|pixel_format)=([^\s]+).*?max\s+s=(\d+)x(\d+)\s+fps=([\d.]+)/i);
            if (!codecM) continue;
            opts.push({
              kind: codecM[1].toLowerCase() === 'vcodec' ? 'vcodec' : 'pixel_format',
              format: codecM[2].toLowerCase(),
              width: Number.parseInt(codecM[3], 10),
              height: Number.parseInt(codecM[4], 10),
              maxFps: Math.floor(Number.parseFloat(codecM[5])),
            });
          }
          this.dshowOptionsCache.set(deviceName, opts);
          resolve(opts);
        },
      );
    });
  }

  private async pickBestDshowInputArgs(
    deviceName: string,
    preferMjpeg: boolean,
    tier: 0 | 1 | 2 = 0,
  ): Promise<string[]> {
    if (tier >= 2) {
      // Tier 2: fallback to the device's default native pin
      return [];
    }
    const opts = await this.probeDshowOptions(deviceName);
    if (opts.length === 0) {
      return [];
    }

    if (tier === 1) {
      // Tier 1: fallback to the device's first reported supported format
      const first = opts[0];
      const fps = Math.min(preferMjpeg ? 30 : 60, Math.max(15, first.maxFps || 30));
      return [
        first.kind === 'vcodec' ? '-vcodec' : '-pixel_format',
        first.format,
        '-video_size',
        `${first.width}x${first.height}`,
        '-framerate',
        String(fps),
      ];
    }

    const scoreOpt = (o: DshowVideoOption): number => {
      let s = 0;
      if (preferMjpeg) {
        if (o.format === 'mjpeg') s += 100;
        else if (o.format === 'nv12' || o.format === 'yuyv422') s += 40;
      } else {
        if (o.format === 'nv12' || o.format === 'yuyv422') s += 100;
        else if (o.format === 'mjpeg') s += 60;
      }
      if (o.width === 1280 && o.height === 720) s += 30;
      else if (o.width === 1920 && o.height === 1080) s += preferMjpeg ? 20 : 35;
      if (o.maxFps >= 30) s += 20;
      return s;
    };

    const best = [...opts].sort((a, b) => scoreOpt(b) - scoreOpt(a))[0];
    if (!best) return [];

    const fps = Math.min(preferMjpeg ? 30 : 60, Math.max(15, best.maxFps || 30));
    const args: string[] = [];
    if (best.kind === 'vcodec') {
      args.push('-vcodec', best.format);
    } else {
      args.push('-pixel_format', best.format);
    }
    args.push('-video_size', `${best.width}x${best.height}`, '-framerate', String(fps));
    return args;
  }

  async start(
    overrides?: {
      mode?: OffAirMode;
      dshowVideoDevice?: string;
      dshowAudioDevice?: string;
      webcamDevice?: string;
    },
    opts?: { useGdigrabFallback?: boolean; dshowTier?: 0 | 1 | 2; skipHwDownload?: boolean },
  ): Promise<OffAirStatus> {
    const useGdigrabFallback = opts?.useGdigrabFallback ?? false;
    const dshowTier = opts?.dshowTier ?? 0;
    if (this.state !== 'idle' || this.child) {
      return this.getStatus();
    }

    if (!fs.existsSync(BINS.ffmpeg)) {
      this.lastError = 'ffmpeg.exe not found in /bin';
      this.emit('status', this.getStatus());
      return this.getStatus();
    }

    this.state = 'starting';
    this.emit('status', this.getStatus());

    const settings = getSettings();
    const mode = overrides?.mode ?? settings.offAirMode;
    const dshowVideo = (overrides?.dshowVideoDevice ?? settings.dshowVideoDevice).trim();
    const dshowAudio = (overrides?.dshowAudioDevice ?? settings.dshowAudioDevice).trim();
    const webcam = (overrides?.webcamDevice ?? settings.webcamDevice).trim();

    if (mode === 'dshow' && !dshowVideo) {
      this.lastError = 'dshowVideoDevice is required for DirectShow capture mode';
      this.state = 'idle';
      this.emit('status', this.getStatus());
      return this.getStatus();
    }

    // Start 3-track WASAPI helper if binary is available
    let useWasapiPipes = false;
    if (fs.existsSync(BINS.wasapiCapture)) {
      const audioStatus = this.wasapiAudio.start();
      useWasapiPipes = audioStatus.running;
    }

    const ramDiskActive = settings.ramDiskEnabled && settings.ramDiskPath.trim().length > 0;
    const bufferDir = resolveBufferDir(ramDiskActive ? settings.ramDiskPath : null);
    ensureRuntimeDirs(bufferDir);

    const hlsListSize = Math.min(180, Math.max(15, settings.bufferMinutes * 30));
    const playlistPath = path.join(bufferDir, 'live.m3u8');
    const segmentPattern = path.join(bufferDir, 'seg_%06d.ts');

    const gpu = getCachedGpuEncoder();
    const encoder = gpu?.selected ?? 'libx264';

    const args: string[] = ['-hide_banner', '-loglevel', 'warning', '-fflags', 'nobuffer', '-flags', 'low_delay'];

    // Input 0: Video (ddagrab with gdigrab fallback, or dshow capture card)
    const effectiveDdagrab = mode === 'ddagrab' && !useGdigrabFallback;
    if (mode === 'ddagrab') {
      if (effectiveDdagrab) {
        args.push('-f', 'lavfi', '-i', 'ddagrab=framerate=30:draw_mouse=1');
      } else {
        args.push('-f', 'gdigrab', '-framerate', '30', '-draw_mouse', '1', '-i', 'desktop');
      }
    } else {
      const cardArgs = await this.pickBestDshowInputArgs(dshowVideo, false, dshowTier);
      args.push('-f', 'dshow', '-rtbufsize', '256M', ...cardArgs);
      const dshowInput = dshowAudio ? `video=${dshowVideo}:audio=${dshowAudio}` : `video=${dshowVideo}`;
      args.push('-i', dshowInput);
    }

    // Optional USB webcam input: probe supported DirectShow formats (-vcodec mjpeg 1280x720@30 preferred)
    const hasWebcam = webcam.length > 0 && webcam !== dshowVideo;
    if (hasWebcam) {
      const camArgs = await this.pickBestDshowInputArgs(webcam, true, dshowTier);
      args.push('-f', 'dshow', '-rtbufsize', '100M', ...camArgs, '-i', `video=${webcam}`);
    }

    // Audio inputs: 3 discrete WASAPI named pipes (48kHz stereo s16le)
    const audioInputStartIdx = hasWebcam ? 2 : 1;
    if (useWasapiPipes) {
      for (const pipePath of [AUDIO_PIPE_PATHS.t1, AUDIO_PIPE_PATHS.t2, AUDIO_PIPE_PATHS.t3]) {
        args.push('-f', 's16le', '-ar', '48000', '-ac', '2', '-i', pipePath);
      }
      this.activeAudioTracks = 3;
    } else {
      args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
      this.activeAudioTracks = 1;
    }

    // Video filter / mapping (normalize fps=30,setpts=PTS-STARTPTS for fast sync + Facecam framing)
    const fc = settings.offAirFacecam;
    if (hasWebcam) {
      const camFilters: string[] = ['fps=30', 'setpts=PTS-STARTPTS'];
      if (fc.zoom > 1.01) {
        const z = fc.zoom.toFixed(2);
        camFilters.push(`crop=iw/${z}:ih/${z}:(iw-iw/${z})/2:(ih-ih/${z})/2`);
      }
      if (fc.mirror) {
        camFilters.push('hflip');
      }
      if (fc.shape === 'circle') {
        // Center-square crop for circle mask, then scale to target widthPct of 1920
        const px = Math.max(160, Math.round((1920 * fc.widthPct) / 100));
        camFilters.push(`crop='min(iw,ih)':'min(iw,ih)':(iw-min(iw,ih))/2:(ih-min(iw,ih))/2`);
        camFilters.push(`scale=${px}:${px}`);
        camFilters.push('format=yuva420p');
        camFilters.push(
          `geq=lum='p(X,Y)':cb='p(X,Y)':cr='p(X,Y)':a='if(lte(pow(X-W/2,2)+pow(Y-H/2,2),pow(W/2-2,2)),255,0)'`,
        );
      } else {
        const px = Math.max(160, Math.round((1920 * fc.widthPct) / 100));
        camFilters.push(`scale=${px}:-2`);
        if (fc.shape === 'rounded') {
          camFilters.push('format=yuva420p');
          camFilters.push(
            `geq=lum='p(X,Y)':cb='p(X,Y)':cr='p(X,Y)':a='if(gt(abs(X-W/2),W/2-20)*gt(abs(Y-H/2),H/2-20)*gt(pow(abs(X-W/2)-(W/2-20),2)+pow(abs(Y-H/2)-(H/2-20),2),400),0,255)'`,
          );
        }
      }
      if (fc.border && fc.shape === 'rectangle') {
        camFilters.push('drawbox=x=0:y=0:w=iw:h=ih:color=white@0.75:t=4');
      }
      const mainChain =
        effectiveDdagrab
          ? '[0:v]hwdownload,format=bgra,fps=30,setpts=PTS-STARTPTS[main_v]'
          : '[0:v]fps=30,setpts=PTS-STARTPTS[main_v]';
      const overlayX = `max(0,min(W-w,W*${fc.x.toFixed(3)}))`;
      const overlayY = `max(0,min(H-h,H*${fc.y.toFixed(3)}))`;
      args.push(
        '-filter_complex',
        `${mainChain};[1:v]${camFilters.join(',')}[cam];[main_v][cam]overlay=${overlayX}:${overlayY},format=yuv420p[vout]`,
        '-map', '[vout]',
      );
    } else if (effectiveDdagrab) {
      args.push('-vf', 'hwdownload,format=bgra,fps=30,setpts=PTS-STARTPTS,format=yuv420p', '-map', '0:v');
    } else {
      args.push('-vf', 'fps=30,setpts=PTS-STARTPTS,format=yuv420p', '-map', '0:v');
    }

    // Map discrete audio tracks into MPEG-TS HLS (applying per-track ms sync offsets when configured)
    if (useWasapiPipes) {
      const offsets = [settings.t1OffsetMs, settings.t2OffsetMs, settings.t3OffsetMs];
      for (let t = 0; t < 3; t++) {
        const idx = audioInputStartIdx + t;
        const ms = Math.round(offsets[t] || 0);
        if (ms > 0) {
          args.push('-filter:a:' + t, `adelay=${ms}|${ms}`);
        }
        args.push('-map', `${idx}:a`);
      }
    } else {
      args.push('-map', `${audioInputStartIdx}:a`);
    }

    // GPU / CPU encoder settings (2s GOP = 60 frames @ 30fps)
    args.push('-c:v', encoder);
    if (encoder === 'h264_nvenc') {
      args.push('-preset', 'p4', '-tune', 'll', '-rc', 'cbr', '-b:v', '8000k');
    } else if (encoder === 'h264_amf') {
      args.push('-quality', 'speed', '-rc', 'cbr', '-b:v', '8000k');
    } else if (encoder === 'h264_qsv') {
      args.push('-preset', 'veryfast', '-b:v', '8000k');
    } else {
      args.push('-preset', 'veryfast', '-tune', 'zerolatency', '-b:v', '6000k');
    }

    args.push(
      '-g', '60',
      '-keyint_min', '60',
      '-c:a', 'aac',
      '-b:a', '160k',
      '-ar', '48000',
      '-ac', '2',
      '-f', 'hls',
      '-hls_time', '2',
      '-hls_list_size', String(hlsListSize),
      '-hls_delete_threshold', '4',
      '-hls_flags', 'delete_segments+omit_endlist+independent_segments+temp_file',
      '-hls_segment_filename', segmentPattern,
      playlistPath,
    );

    this.activeMode = mode;
    this.activeEncoder = encoder;
    this.activeDshowVideo = dshowVideo;
    this.activeWebcam = webcam;
    this.lastError = undefined;

    const startedAt = Date.now();
    const proc = spawn(BINS.ffmpeg, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    setBelowNormalPriority(proc);
    this.child = proc;
    this.state = 'running';

    // Always drain stdout and stderr pipes so child buffers never deadlock
    proc.stdout?.resume();
    proc.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString().trim();
      if (msg) {
        this.lastError = msg;
        console.warn(`[OffAir:${mode}] ${msg}`);
      }
    });

    proc.on('error', (err) => {
      this.lastError = err.message;
      if (this.child === proc) {
        this.child = null;
        this.state = 'idle';
        this.emit('status', this.getStatus());
      }
    });

    proc.on('exit', (code) => {
      const wasStopping = this.state === 'stopping';
      if (this.child === proc) {
        this.child = null;
      }
      if (!wasStopping) {
        this.state = 'idle';
      }
      console.log(`[OffAir:${mode}] Stopped (code=${code})`);
      if (!wasStopping && code !== 0 && Date.now() - startedAt < 5000) {
        if ((hasWebcam || mode === 'dshow') && dshowTier < 2) {
          const nextTier = (dshowTier + 1) as 1 | 2;
          console.warn(`[OffAir] DirectShow tier ${dshowTier} failed (${this.lastError ?? code}); retrying tier ${nextTier}...`);
          void this.start(overrides, { useGdigrabFallback, dshowTier: nextTier });
          return;
        }
        if (effectiveDdagrab) {
          console.warn('[OffAir] ddagrab exited early; retrying with gdigrab fallback...');
          void this.start(overrides, { useGdigrabFallback: true, dshowTier });
          return;
        }
      }
      this.emit('status', this.getStatus());
    });

    console.log(
      `[OffAir] Started ${mode} capture (encoder=${encoder}, audioTracks=${this.activeAudioTracks}) -> ${playlistPath}`,
    );
    this.emit('status', this.getStatus());
    return this.getStatus();
  }

  async stop(): Promise<OffAirStatus> {
    if (this.stopPromise) {
      return this.stopPromise;
    }

    if (!this.child && this.state === 'idle') {
      await this.wasapiAudio.stop();
      return this.getStatus();
    }

    this.state = 'stopping';
    this.emit('status', this.getStatus());

    this.stopPromise = (async () => {
      const proc = this.child;
      const pid = proc?.pid ?? null;
      this.child = null;

      try {
        if (proc) {
          if (pid && process.platform === 'win32') {
            try {
              spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], {
                windowsHide: true,
                timeout: 5000,
                stdio: 'ignore',
              });
            } catch {
              await forceKillProcessTree(pid);
            }
          } else if (pid) {
            await forceKillProcessTree(pid);
          } else {
            await gracefulStopFfmpeg(proc, 400);
          }
        }
        await this.wasapiAudio.stop();
        clearActiveBufferAndTemp();
      } finally {
        this.state = 'idle';
        this.stopPromise = null;
        this.emit('status', this.getStatus());
      }
      return this.getStatus();
    })();

    return this.stopPromise;
  }

  /**
   * Immediately releases any active Off-Air capture handle (critical for dshow capture cards)
   * when OBS WebSocket connects or /live/program goes online.
   */
  async releaseForOnAir(reason: string): Promise<void> {
    if (!this.child) return;
    this.lastAutoReleaseReason = reason;
    this.lastAutoReleaseAt = new Date().toISOString();
    console.log(`[OffAir] Auto-releasing ${this.activeMode} capture handle: ${reason}`);
    await this.stop();
    this.emit('autoReleased', { reason, at: this.lastAutoReleaseAt });
  }

  getStatus(): OffAirStatus {
    const settings = getSettings();
    const ramDiskActive = settings.ramDiskEnabled && settings.ramDiskPath.trim().length > 0;
    const bufferDir = resolveBufferDir(ramDiskActive ? settings.ramDiskPath : null);
    return {
      state: this.state,
      running: this.state === 'running' && Boolean(this.child && this.child.exitCode === null),
      pid: this.child?.pid ?? null,
      mode: this.activeMode,
      encoder: this.activeEncoder,
      audioTracks: this.activeAudioTracks,
      bufferDir,
      playlistUrl: '/buffer/live.m3u8',
      dshowVideoDevice: this.activeDshowVideo,
      webcamDevice: this.activeWebcam,
      lastAutoReleaseReason: this.lastAutoReleaseReason,
      lastAutoReleaseAt: this.lastAutoReleaseAt,
      error: this.lastError,
    };
  }
}
