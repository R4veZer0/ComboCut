import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Scissors,
  Trash2,
  Type,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ClipEditSegment,
  ClipEditState,
  ClipTextOverlay,
  PinnedClip,
  RenderJobStatus,
  WatermarkBackdrop,
  WatermarkConfig,
  WatermarkFont,
} from '../types';
import { renderWatermarkBadgePngDataUrl } from '../utils/watermarkRenderer';

const BUNDLED_FONTS: WatermarkFont[] = [
  'Inter',
  'Montserrat',
  'Bebas Neue',
  'JetBrains Mono',
  'Space Grotesk',
  'Impact',
  'Consolas',
  'Arial Black',
];

interface ClipEditorDrawerProps {
  clip: PinnedClip | null;
  watermarkConfig?: WatermarkConfig;
  onClose: () => void;
}

function renderTextOverlayPng(ov: ClipTextOverlay): string | null {
  if (!ov.text.trim()) return null;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const fsPx = Math.max(18, Math.round(ov.fontSize || 36));
  const fontSpec = `700 ${fsPx}px "${ov.fontFamily || 'Inter'}", sans-serif`;
  ctx.font = fontSpec;
  const tw = Math.ceil(ctx.measureText(ov.text.trim()).width);
  const th = Math.ceil(fsPx * 1.25);
  const pad = ov.backdrop === 'pill' ? 14 : 6;
  c.width = tw + pad * 2 + 8;
  c.height = th + pad * 2 + 8;
  const ctx2 = c.getContext('2d');
  if (!ctx2) return null;
  ctx2.font = fontSpec;
  ctx2.textAlign = 'center';
  ctx2.textBaseline = 'middle';
  if (ov.backdrop === 'pill') {
    ctx2.fillStyle = ov.backdropColor || '#000000';
    ctx2.globalAlpha = ov.backdropOpacity ?? 0.65;
    ctx2.beginPath();
    ctx2.roundRect(4, 4, c.width - 8, c.height - 8, 10);
    ctx2.fill();
    ctx2.globalAlpha = 1;
  } else if (ov.backdrop === 'shadow') {
    ctx2.shadowColor = 'rgba(0,0,0,0.85)';
    ctx2.shadowBlur = 6;
    ctx2.shadowOffsetX = 2;
    ctx2.shadowOffsetY = 2;
  }
  ctx2.fillStyle = ov.color || '#FFFFFF';
  ctx2.fillText(ov.text.trim(), c.width / 2, c.height / 2);
  return c.toDataURL('image/png');
}

export function ClipEditorDrawer({ clip, watermarkConfig, onClose }: ClipEditorDrawerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);

  const [edit, setEdit] = useState<ClipEditState | null>(null);
  const [undoStack, setUndoStack] = useState<ClipEditState[]>([]);
  const [redoStack, setRedoStack] = useState<ClipEditState[]>([]);
  const [selectedSegId, setSelectedSegId] = useState<string | null>(null);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(30);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [dragMode, setDragMode] = useState<'in' | 'out' | 'overlay' | null>(null);

  const [saving, setSaving] = useState(false);
  const [renderJob, setRenderJob] = useState<RenderJobStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!clip) return;
    setRenderJob(null);
    setError(null);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedOverlayId(null);

    void fetch(`/api/clips/${clip.id}/edit`)
      .then((r) => r.json())
      .then((data: ClipEditState) => {
        setEdit(data);
        setSelectedSegId(data.keptSegments?.[0]?.id ?? null);
        setDuration(Math.max(1, clip.durationSec || data.outSec || 30));
      })
      .catch(() => {});

    void fetch(`/api/clips/${clip.id}/waveform`)
      .then((r) => r.json())
      .then((data: { bins?: number[] }) => setWaveform(data.bins ?? []))
      .catch(() => {});
  }, [clip?.id]);

  // Poll active render job progress
  useEffect(() => {
    if (!renderJob || renderJob.status !== 'running') return;
    const timer = setInterval(() => {
      void fetch(`/api/clips/render-jobs/${renderJob.jobId}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((next: RenderJobStatus | null) => {
          if (next) setRenderJob(next);
        })
        .catch(() => {});
    }, 500);
    return () => clearInterval(timer);
  }, [renderJob?.jobId, renderJob?.status]);

  const commitEdit = useCallback(
    (updater: (prev: ClipEditState) => ClipEditState) => {
      setEdit((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        setUndoStack((u) => [...u.slice(-24), prev]);
        setRedoStack([]);
        return next;
      });
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0 || !edit) return u;
      const prev = u[u.length - 1];
      setRedoStack((r) => [...r, edit]);
      setEdit(prev);
      return u.slice(0, -1);
    });
  }, [edit]);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0 || !edit) return r;
      const next = r[r.length - 1];
      setUndoStack((u) => [...u, edit]);
      setEdit(next);
      return r.slice(0, -1);
    });
  }, [edit]);

  const totalKeptSec = useMemo(() => {
    if (!edit) return 0;
    return edit.keptSegments.reduce((acc, s) => acc + Math.max(0, s.endSec - s.startSec), 0);
  }, [edit]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  }, []);

  const seekTo = useCallback(
    (t: number) => {
      const clamped = Math.max(0, Math.min(duration, t));
      setCurrentTime(clamped);
      if (videoRef.current) videoRef.current.currentTime = clamped;
    },
    [duration],
  );

  const handleSplitAtPlayhead = useCallback(() => {
    if (!edit) return;
    const targetIdx = edit.keptSegments.findIndex(
      (s) => currentTime > s.startSec + 0.25 && currentTime < s.endSec - 0.25,
    );
    if (targetIdx < 0) return;
    const seg = edit.keptSegments[targetIdx];
    const left: ClipEditSegment = { id: `${seg.id}-a-${Date.now()}`, startSec: seg.startSec, endSec: Number(currentTime.toFixed(2)) };
    const right: ClipEditSegment = { id: `${seg.id}-b-${Date.now()}`, startSec: Number(currentTime.toFixed(2)), endSec: seg.endSec };
    commitEdit((prev) => {
      const nextSegs = [...prev.keptSegments];
      nextSegs.splice(targetIdx, 1, left, right);
      return { ...prev, keptSegments: nextSegs };
    });
    setSelectedSegId(right.id);
  }, [edit, currentTime, commitEdit]);

  const handleDeleteSelectedSegment = useCallback(() => {
    if (!edit || !selectedSegId || edit.keptSegments.length <= 1) return;
    const remaining = edit.keptSegments.filter((s) => s.id !== selectedSegId);
    if (remaining.length === 0) return;
    commitEdit((prev) => ({ ...prev, keptSegments: remaining }));
    setSelectedSegId(remaining[0].id);
  }, [edit, selectedSegId, commitEdit]);

  // Keyboard shortcuts: Space, ArrowLeft/Right, S, Delete/Backspace, Ctrl+Z, Ctrl+Y
  useEffect(() => {
    if (!clip) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekTo(currentTime - 1 / 30);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekTo(currentTime + 1 / 30);
      } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelectedSegment();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clip, togglePlay, seekTo, currentTime, handleSplitAtPlayhead, handleDeleteSelectedSegment, handleUndo, handleRedo]);

  if (!clip || !edit) return null;

  const handleTimeUpdateGapSkip = (t: number) => {
    setCurrentTime(t);
    const segs = [...edit.keptSegments].sort((a, b) => a.startSec - b.startSec);
    if (segs.length === 0) return;
    const inKept = segs.some((s) => t >= s.startSec - 0.05 && t <= s.endSec + 0.05);
    if (!inKept && videoRef.current) {
      const nextSeg = segs.find((s) => s.startSec > t);
      if (nextSeg) {
        videoRef.current.currentTime = nextSeg.startSec;
        setCurrentTime(nextSeg.startSec);
      } else {
        videoRef.current.pause();
        setPlaying(false);
      }
    }
  };

  const handleResetEdits = () => {
    commitEdit((prev) => ({
      ...prev,
      keptSegments: [{ id: 'seg-1', startSec: 0, endSec: duration }],
      audioTracks: prev.audioTracks.map((t) => ({ ...t, volume: 1, muted: false })),
      textOverlays: [],
      inSec: 0,
      outSec: duration,
      cuts: [],
    }));
    setSelectedSegId('seg-1');
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/clips/${clip.id}/edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(edit),
      });
      if (!res.ok) throw new Error('Save failed');
      const saved = (await res.json()) as ClipEditState;
      setEdit(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleExportEditedClip = async () => {
    setError(null);
    try {
      await handleSave();
      let watermarkCompositePng: string | undefined;
      if (watermarkConfig && watermarkConfig.mode !== 'off') {
        let logoImg: HTMLImageElement | null = null;
        const logoFile = watermarkConfig.activeLogoPath || watermarkConfig.logoFilename;
        if (logoFile && (watermarkConfig.mode === 'logo' || watermarkConfig.mode === 'logo_text')) {
          logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = `/api/watermark/file/${logoFile}`;
          });
        }
        watermarkCompositePng =
          renderWatermarkBadgePngDataUrl(watermarkConfig, edit.targetAspect, logoImg) ?? undefined;
      }

      const textOverlayPngs = edit.textOverlays
        .map((ov) => {
          const pngDataUrl = renderTextOverlayPng(ov);
          return pngDataUrl
            ? { id: ov.id, pngDataUrl, x: ov.x, y: ov.y, startSec: ov.startSec, endSec: ov.endSec }
            : null;
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);

      const res = await fetch(`/api/clips/${clip.id}/render-edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ watermarkCompositePng, textOverlayPngs }),
      });
      const job = (await res.json()) as RenderJobStatus & { error?: string };
      if (!res.ok) throw new Error(job.error || 'Failed to start render');
      setRenderJob(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Render failed');
    }
  };

  const selectedOverlay = edit.textOverlays.find((o) => o.id === selectedOverlayId) ?? null;
  const activeWmVp =
    watermarkConfig && watermarkConfig.mode !== 'off'
      ? edit.targetAspect === '16:9'
        ? watermarkConfig.layout16x9
        : watermarkConfig.layout9x16
      : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3">
      <div className="flex h-[94vh] w-[94vw] max-w-[1440px] flex-col overflow-hidden rounded-xl border border-[#2A3145] bg-[#121621] text-xs shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A3145] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Scissors className="h-4 w-4 text-[#00E5FF]" />
            <span className="font-bold text-zinc-100">Clip Editor (Phase 1) — {clip.filename}</span>
            <div className="ml-2 flex rounded border border-[#2A3145] bg-[#0B0D14] p-0.5">
              {(['16:9', '9:16'] as const).map((aspect) => (
                <button
                  key={aspect}
                  type="button"
                  onClick={() => commitEdit((p) => ({ ...p, targetAspect: aspect }))}
                  className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                    edit.targetAspect === aspect ? 'bg-[#00E5FF] text-[#0B0D14]' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {aspect}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="rounded border border-[#2A3145] bg-[#1B2030] p-1 text-zinc-300 disabled:opacity-40"
              title="Undo (Ctrl+Z)"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="rounded border border-[#2A3145] bg-[#1B2030] p-1 text-zinc-300 disabled:opacity-40"
              title="Redo (Ctrl+Y)"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetEdits}
              className="inline-flex items-center gap-1 rounded border border-[#2A3145] bg-[#1B2030] px-2 py-1 text-[11px] text-zinc-300 hover:brightness-110"
              title="Reset Edits"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
            <button type="button" onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid flex-1 gap-4 overflow-y-auto p-4 md:grid-cols-3">
          {/* Left: Live Preview + Waveform Timeline */}
          <div className="flex min-h-0 flex-col gap-3 md:col-span-2">
            <div className="flex min-h-0 flex-1 items-center justify-center rounded-lg border border-[#2A3145] bg-[#0B0D14] p-2">
              <div
                ref={previewBoxRef}
                onPointerMove={(e) => {
                  if (dragMode !== 'overlay' || !selectedOverlayId || !previewBoxRef.current) return;
                  const r = previewBoxRef.current.getBoundingClientRect();
                  const nx = Math.max(0.05, Math.min(0.85, (e.clientX - r.left) / r.width));
                  const ny = Math.max(0.05, Math.min(0.9, (e.clientY - r.top) / r.height));
                  setEdit((prev) =>
                    prev
                      ? {
                          ...prev,
                          textOverlays: prev.textOverlays.map((o) =>
                            o.id === selectedOverlayId ? { ...o, x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) } : o,
                          ),
                        }
                      : prev,
                  );
                }}
                onPointerUp={() => setDragMode(null)}
                onPointerLeave={() => setDragMode(null)}
                className={`relative overflow-hidden rounded border border-[#2A3145] bg-black select-none ${
                  edit.targetAspect === '9:16'
                    ? 'aspect-[9/16] h-full max-h-[54vh] w-auto'
                    : 'aspect-video max-h-[54vh] w-full'
                }`}
              >
                <video
                  ref={videoRef}
                  src={`/pinned/${clip.filename}`}
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration || clip.durationSec || 30;
                    setDuration(d);
                  }}
                  onTimeUpdate={(e) => handleTimeUpdateGapSkip(e.currentTarget.currentTime)}
                  onEnded={() => setPlaying(false)}
                  className={`h-full w-full ${edit.targetAspect === '9:16' ? 'object-cover' : 'object-contain'}`}
                />

                {/* Live Pass 3 Watermark Badge Preview */}
                {watermarkConfig && activeWmVp && (
                  <div
                    style={{
                      left: `${activeWmVp.x * 100}%`,
                      top: `${activeWmVp.y * 100}%`,
                      opacity: activeWmVp.opacity,
                      color: watermarkConfig.textColor,
                      fontFamily: watermarkConfig.fontFamily,
                    }}
                    className="pointer-events-none absolute flex items-center gap-1 text-[11px] font-bold drop-shadow"
                  >
                    {(watermarkConfig.mode === 'logo' || watermarkConfig.mode === 'logo_text') &&
                      (watermarkConfig.activeLogoPath || watermarkConfig.logoFilename) && (
                        <img
                          src={`/api/watermark/file/${watermarkConfig.activeLogoPath || watermarkConfig.logoFilename}`}
                          alt=""
                          className="h-4 w-auto object-contain"
                        />
                      )}
                    {(watermarkConfig.mode === 'text' || watermarkConfig.mode === 'logo_text') && (
                      <span>{watermarkConfig.text}</span>
                    )}
                  </div>
                )}

                {/* Draggable Static Text Overlays */}
                {edit.textOverlays
                  .filter((o) => currentTime >= o.startSec && currentTime <= o.endSec)
                  .map((ov) => (
                    <div
                      key={ov.id}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedOverlayId(ov.id);
                        setDragMode('overlay');
                      }}
                      style={{
                        left: `${ov.x * 100}%`,
                        top: `${ov.y * 100}%`,
                        color: ov.color,
                        fontFamily: ov.fontFamily,
                        fontSize: `${Math.max(12, Math.round(ov.fontSize * 0.45))}px`,
                        backgroundColor: ov.backdrop === 'pill' ? ov.backdropColor : 'transparent',
                        padding: ov.backdrop === 'pill' ? '2px 6px' : '0px',
                        borderRadius: ov.backdrop === 'pill' ? '6px' : '0px',
                      }}
                      className={`absolute cursor-move font-bold drop-shadow ${
                        selectedOverlayId === ov.id ? 'ring-1 ring-[#00E5FF]' : ''
                      }`}
                    >
                      {ov.text}
                    </div>
                  ))}
              </div>
            </div>

            {/* Waveform & Kept Segments Timeline */}
            <div className="space-y-2 rounded-lg border border-[#2A3145] bg-[#0B0D14] p-2.5">
              <div className="flex items-center justify-between text-[10px] text-zinc-400">
                <span className="font-mono">
                  Playhead: <strong className="text-[#00E5FF]">{currentTime.toFixed(2)}s</strong> · Kept:{' '}
                  <strong className="text-[#10B981]">{totalKeptSec.toFixed(2)}s</strong> / {duration.toFixed(2)}s
                </span>
                <label className="flex items-center gap-1.5">
                  <span>Zoom {timelineZoom}x</span>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    step={0.5}
                    value={timelineZoom}
                    onChange={(e) => setTimelineZoom(Number(e.target.value))}
                    className="w-20 accent-[#00E5FF]"
                  />
                </label>
              </div>

              <div className="overflow-x-auto pb-1">
                <div
                  ref={timelineRef}
                  onPointerMove={(e) => {
                    if (!dragMode || dragMode === 'overlay' || !timelineRef.current) return;
                    const rect = timelineRef.current.getBoundingClientRect();
                    const t = Math.max(0, Math.min(duration, ((e.clientX - rect.left) / rect.width) * duration));
                    const segs = [...edit.keptSegments];
                    if (dragMode === 'in' && segs.length > 0) {
                      segs[0] = { ...segs[0], startSec: Number(Math.min(t, segs[0].endSec - 0.3).toFixed(2)) };
                      setEdit({ ...edit, keptSegments: segs });
                    } else if (dragMode === 'out' && segs.length > 0) {
                      const last = segs.length - 1;
                      segs[last] = { ...segs[last], endSec: Number(Math.max(t, segs[last].startSec + 0.3).toFixed(2)) };
                      setEdit({ ...edit, keptSegments: segs });
                    }
                  }}
                  onPointerUp={() => setDragMode(null)}
                  className="relative h-14 rounded bg-[#121621]"
                  style={{ width: `${timelineZoom * 100}%`, minWidth: '100%' }}
                >
                  {/* Waveform */}
                  <div className="flex h-full items-center gap-[1px] px-1 opacity-75">
                    {(waveform.length > 0 ? waveform : Array.from({ length: 64 }, () => 0.25)).map((amp, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-sm bg-gradient-to-t from-[#00E5FF]/60 to-[#A855F7]/60"
                        style={{ height: `${Math.max(10, Math.round(amp * 90))}%` }}
                      />
                    ))}
                  </div>

                  {/* Kept Segments */}
                  {edit.keptSegments.map((seg, idx) => (
                    <div
                      key={seg.id}
                      onClick={() => setSelectedSegId(seg.id)}
                      style={{
                        left: `${(seg.startSec / Math.max(1, duration)) * 100}%`,
                        width: `${((seg.endSec - seg.startSec) / Math.max(1, duration)) * 100}%`,
                      }}
                      className={`absolute inset-y-0 cursor-pointer border-x ${
                        selectedSegId === seg.id
                          ? 'border-[#00E5FF] bg-[#00E5FF]/15'
                          : 'border-[#10B981]/60 bg-[#10B981]/10'
                      }`}
                      title={`Segment ${idx + 1}: ${seg.startSec.toFixed(1)}s - ${seg.endSec.toFixed(1)}s`}
                    >
                      {idx === 0 && (
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDragMode('in');
                          }}
                          className="absolute inset-y-0 left-0 w-2 cursor-ew-resize bg-[#10B981]"
                          title="Drag In Trim"
                        />
                      )}
                      {idx === edit.keptSegments.length - 1 && (
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDragMode('out');
                          }}
                          className="absolute inset-y-0 right-0 w-2 cursor-ew-resize bg-[#F59E0B]"
                          title="Drag Out Trim"
                        />
                      )}
                    </div>
                  ))}

                  {/* Playhead */}
                  <div
                    className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow"
                    style={{ left: `${(currentTime / Math.max(1, duration)) * 100}%` }}
                  />
                </div>
              </div>

              <input
                type="range"
                min={0}
                max={duration}
                step={0.033}
                value={currentTime}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="w-full accent-[#00E5FF]"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="inline-flex items-center gap-1 rounded border border-[#2A3145] bg-[#1B2030] px-2 py-1 text-zinc-200 hover:brightness-110"
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {playing ? 'Pause' : 'Play'}
                  </button>
                  <button
                    type="button"
                    onClick={() => seekTo(currentTime - 1 / 30)}
                    className="rounded border border-[#2A3145] bg-[#1B2030] px-1.5 py-1 font-mono text-[10px] text-zinc-300"
                    title="Step -1 frame (Left Arrow)"
                  >
                    <ChevronLeft className="inline h-3 w-3" />
                    1f
                  </button>
                  <button
                    type="button"
                    onClick={() => seekTo(currentTime + 1 / 30)}
                    className="rounded border border-[#2A3145] bg-[#1B2030] px-1.5 py-1 font-mono text-[10px] text-zinc-300"
                    title="Step +1 frame (Right Arrow)"
                  >
                    1f
                    <ChevronRight className="inline h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleSplitAtPlayhead}
                    className="inline-flex items-center gap-1 rounded border border-[#00E5FF]/40 bg-[#00E5FF]/15 px-2 py-1 text-[11px] text-[#00E5FF]"
                    title="Split at Playhead (S)"
                  >
                    <Scissors className="h-3 w-3" />
                    Split (S)
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteSelectedSegment}
                    disabled={!selectedSegId || edit.keptSegments.length <= 1}
                    className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[11px] text-rose-300 disabled:opacity-40"
                    title="Delete Selected Segment (Del)"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete Seg
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Per-Track Audio Mixer, Static Text Overlays & Export */}
          <div className="space-y-3">
            {/* Probed Audio Mixer */}
            <div className="space-y-2 rounded-lg border border-[#2A3145] bg-[#0B0D14] p-3">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                <Volume2 className="h-3.5 w-3.5 text-[#00E5FF]" />
                Audio Mixer ({edit.audioTracks.length}-Track)
              </div>
              {edit.audioTracks.map((tr) => (
                <div key={tr.index} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-zinc-300">
                    <span>{tr.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-zinc-400">
                        {tr.muted ? 'MUTE' : `${Math.round(tr.volume * 100)}%`}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          commitEdit((p) => ({
                            ...p,
                            audioTracks: p.audioTracks.map((x) =>
                              x.index === tr.index ? { ...x, muted: !x.muted } : x,
                            ),
                          }))
                        }
                        className="rounded p-0.5 text-zinc-400 hover:text-white"
                      >
                        {tr.muted ? <VolumeX className="h-3.5 w-3.5 text-rose-400" /> : <Volume2 className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    disabled={tr.muted}
                    value={tr.volume}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setEdit((p) =>
                        p
                          ? {
                              ...p,
                              audioTracks: p.audioTracks.map((x) =>
                                x.index === tr.index ? { ...x, volume: val } : x,
                              ),
                            }
                          : p,
                      );
                    }}
                    className="w-full accent-[#A855F7]"
                  />
                </div>
              ))}
            </div>

            {/* Static Text Overlays */}
            <div className="space-y-2 rounded-lg border border-[#2A3145] bg-[#0B0D14] p-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                  <Type className="h-3.5 w-3.5 text-[#A855F7]" />
                  Static Text Overlays ({edit.textOverlays.length})
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const id = `txt-${Date.now()}`;
                    const item: ClipTextOverlay = {
                      id,
                      text: 'CLIP MOMENT',
                      startSec: Math.max(0, Number(currentTime.toFixed(1))),
                      endSec: Math.min(duration, Number((currentTime + 4).toFixed(1))),
                      x: 0.25,
                      y: 0.78,
                      fontFamily: 'Inter',
                      fontSize: 42,
                      color: '#FFFFFF',
                      backdrop: 'shadow',
                      backdropColor: '#000000',
                      backdropOpacity: 0.65,
                    };
                    commitEdit((p) => ({ ...p, textOverlays: [...p.textOverlays, item] }));
                    setSelectedOverlayId(id);
                  }}
                  className="inline-flex items-center gap-0.5 rounded border border-[#2A3145] bg-[#1B2030] px-1.5 py-0.5 text-[10px] text-[#00E5FF]"
                >
                  <Plus className="h-3 w-3" />
                  Add Text
                </button>
              </div>

              {selectedOverlay && (
                <div className="space-y-1.5 rounded border border-[#2A3145] bg-[#121621] p-2">
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={selectedOverlay.text}
                      onChange={(e) =>
                        setEdit((p) =>
                          p
                            ? {
                                ...p,
                                textOverlays: p.textOverlays.map((o) =>
                                  o.id === selectedOverlay.id ? { ...o, text: e.target.value } : o,
                                ),
                              }
                            : p,
                        )
                      }
                      className="flex-1 rounded border border-[#2A3145] bg-[#0B0D14] px-1.5 py-1 text-[11px] text-zinc-100"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        commitEdit((p) => ({
                          ...p,
                          textOverlays: p.textOverlays.filter((o) => o.id !== selectedOverlay.id),
                        }));
                        setSelectedOverlayId(null);
                      }}
                      className="rounded p-1 text-rose-400 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <select
                      value={selectedOverlay.fontFamily}
                      onChange={(e) =>
                        setEdit((p) =>
                          p
                            ? {
                                ...p,
                                textOverlays: p.textOverlays.map((o) =>
                                  o.id === selectedOverlay.id
                                    ? { ...o, fontFamily: e.target.value as WatermarkFont }
                                    : o,
                                ),
                              }
                            : p,
                        )
                      }
                      className="rounded border border-[#2A3145] bg-[#0B0D14] px-1 py-0.5 text-[10px] text-zinc-200"
                    >
                      {BUNDLED_FONTS.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                    <select
                      value={selectedOverlay.backdrop}
                      onChange={(e) =>
                        setEdit((p) =>
                          p
                            ? {
                                ...p,
                                textOverlays: p.textOverlays.map((o) =>
                                  o.id === selectedOverlay.id
                                    ? { ...o, backdrop: e.target.value as WatermarkBackdrop }
                                    : o,
                                ),
                              }
                            : p,
                        )
                      }
                      className="rounded border border-[#2A3145] bg-[#0B0D14] px-1 py-0.5 text-[10px] text-zinc-200"
                    >
                      <option value="shadow">Shadow</option>
                      <option value="pill">Pill</option>
                      <option value="none">None</option>
                    </select>
                    <input
                      type="color"
                      value={selectedOverlay.color}
                      onChange={(e) =>
                        setEdit((p) =>
                          p
                            ? {
                                ...p,
                                textOverlays: p.textOverlays.map((o) =>
                                  o.id === selectedOverlay.id ? { ...o, color: e.target.value } : o,
                                ),
                              }
                            : p,
                        )
                      }
                      className="h-6 w-full cursor-pointer rounded border border-[#2A3145] bg-[#0B0D14]"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-[10px] text-zinc-400">
                    <label>
                      Start
                      <input
                        type="number"
                        step={0.5}
                        min={0}
                        max={duration}
                        value={selectedOverlay.startSec}
                        onChange={(e) =>
                          setEdit((p) =>
                            p
                              ? {
                                  ...p,
                                  textOverlays: p.textOverlays.map((o) =>
                                    o.id === selectedOverlay.id ? { ...o, startSec: Number(e.target.value) } : o,
                                  ),
                                }
                              : p,
                          )
                        }
                        className="w-full rounded border border-[#2A3145] bg-[#0B0D14] px-1 py-0.5 text-zinc-200"
                      />
                    </label>
                    <label>
                      End
                      <input
                        type="number"
                        step={0.5}
                        min={0}
                        max={duration}
                        value={selectedOverlay.endSec}
                        onChange={(e) =>
                          setEdit((p) =>
                            p
                              ? {
                                  ...p,
                                  textOverlays: p.textOverlays.map((o) =>
                                    o.id === selectedOverlay.id ? { ...o, endSec: Number(e.target.value) } : o,
                                  ),
                                }
                              : p,
                          )
                        }
                        className="w-full rounded border border-[#2A3145] bg-[#0B0D14] px-1 py-0.5 text-zinc-200"
                      />
                    </label>
                    <label>
                      Size
                      <input
                        type="number"
                        min={18}
                        max={96}
                        value={selectedOverlay.fontSize}
                        onChange={(e) =>
                          setEdit((p) =>
                            p
                              ? {
                                  ...p,
                                  textOverlays: p.textOverlays.map((o) =>
                                    o.id === selectedOverlay.id ? { ...o, fontSize: Number(e.target.value) } : o,
                                  ),
                                }
                              : p,
                          )
                        }
                        className="w-full rounded border border-[#2A3145] bg-[#0B0D14] px-1 py-0.5 text-zinc-200"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Save & Async Export */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#2A3145] bg-[#1B2030] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:brightness-110"
              >
                <Save className="h-3.5 w-3.5 text-[#10B981]" />
                {saving ? 'Saving...' : 'Save Edit Recipe'}
              </button>

              {renderJob?.status === 'running' ? (
                <div className="space-y-1.5 rounded-lg border border-[#2A3145] bg-[#0B0D14] p-2">
                  <div className="flex items-center justify-between text-[11px] text-cyan-300">
                    <span>Rendering {edit.targetAspect} MP4...</span>
                    <span className="font-mono font-bold">{renderJob.progressPct}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full bg-gradient-to-r from-[#00E5FF] to-[#A855F7] transition-all"
                      style={{ width: `${renderJob.progressPct}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void fetch(`/api/clips/render-jobs/${renderJob.jobId}/cancel`, { method: 'POST' })}
                    className="w-full rounded border border-rose-500/40 bg-rose-500/15 py-1 text-[11px] text-rose-200"
                  >
                    Cancel Export
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleExportEditedClip()}
                  className="cc-btn-primary flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Edited Clip ({edit.targetAspect})
                </button>
              )}

              {(error || renderJob?.status === 'error') && (
                <div className="rounded bg-rose-500/15 px-2 py-1 text-[11px] text-rose-300">
                  {error || renderJob?.error}
                </div>
              )}

              {renderJob?.status === 'done' && renderJob.downloadUrl && (
                <a
                  href={renderJob.downloadUrl}
                  download={renderJob.filename}
                  className="block rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1.5 text-center text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25"
                >
                  Download {renderJob.filename}
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
