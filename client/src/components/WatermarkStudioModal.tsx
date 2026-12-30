import { useState } from 'react';
import { Copy, Shield, Stamp, Trash2, Type, Upload, X } from 'lucide-react';
import type {
  WatermarkAnchor,
  WatermarkBackdrop,
  WatermarkConfig,
  WatermarkFont,
  WatermarkLayout,
  WatermarkMode,
} from '../types';

const CREATOR_FONTS: WatermarkFont[] = [
  'Inter',
  'Montserrat',
  'Bebas Neue',
  'JetBrains Mono',
  'Space Grotesk',
  'Impact',
  'Consolas',
  'Arial Black',
];

interface WatermarkStudioModalProps {
  open: boolean;
  config: WatermarkConfig;
  safeZoneGuides: boolean;
  onSafeZoneGuidesChange: (v: boolean) => void;
  onChange: (next: WatermarkConfig) => void;
  onUploadLogo: (file: File) => Promise<void>;
  onRemoveLogo: () => Promise<void>;
  onUploadFont: (file: File) => Promise<void>;
  onRemoveFont: () => Promise<void>;
  onClose: () => void;
}

export function WatermarkStudioModal({
  open,
  config,
  safeZoneGuides,
  onSafeZoneGuidesChange,
  onChange,
  onUploadLogo,
  onRemoveLogo,
  onUploadFont,
  onRemoveFont,
  onClose,
}: WatermarkStudioModalProps) {
  const [activeTab, setActiveTab] = useState<'16:9' | '9:16'>('9:16');
  const [dragOver, setDragOver] = useState(false);

  if (!open) return null;

  const vpKey = activeTab === '16:9' ? 'layout16x9' : 'layout9x16';
  const vp = config[vpKey];
  const logoFile = config.activeLogoPath || config.logoFilename;

  const updateViewport = (patch: Partial<typeof vp>) => {
    const nextVp = { ...vp, ...patch };
    onChange({
      ...config,
      [vpKey]: nextVp,
      scale: activeTab === '9:16' ? nextVp.scale : config.scale,
      opacity: activeTab === '9:16' ? nextVp.opacity : config.opacity,
      pos16x9: activeTab === '16:9' ? { x: nextVp.x, y: nextVp.y } : config.pos16x9,
      pos9x16: activeTab === '9:16' ? { x: nextVp.x, y: nextVp.y } : config.pos9x16,
    });
  };

  const applyCornerPreset = (anchor: WatermarkAnchor) => {
    const map: Record<WatermarkAnchor, { x: number; y: number }> = {
      tl: { x: 0.04, y: 0.05 },
      tr: { x: 0.72, y: 0.05 },
      bl: { x: 0.04, y: 0.85 },
      br: { x: 0.72, y: 0.85 },
    };
    updateViewport({ anchor, ...map[anchor] });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--border-bezel)] bg-[var(--bg-panel)] text-xs shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-bezel)] px-5 py-3">
          <div className="flex items-center gap-2">
            <Stamp className="h-4 w-4 text-[#00E5FF]" />
            <h2 className="text-sm font-bold text-zinc-100">Custom Watermark Studio</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Mode Segmented Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-200">Watermark Mode</span>
              {config.mode === 'logo_text' && (
                <div className="flex items-center gap-2">
                  {(['horizontal', 'stacked'] as WatermarkLayout[]).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => onChange({ ...config, layout: l })}
                      className={`rounded border px-2 py-0.5 text-[10px] capitalize ${
                        config.layout === l
                          ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                          : 'border-[var(--border-bezel)] bg-[var(--bg-base)] text-zinc-400'
                      }`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-4 gap-1.5 rounded-lg border border-[var(--border-bezel)] bg-[var(--bg-base)] p-1">
              {(
                [
                  { id: 'off', label: 'Off' },
                  { id: 'text', label: 'Text' },
                  { id: 'logo', label: 'Logo' },
                  { id: 'logo_text', label: 'Logo + Text' },
                ] as Array<{ id: WatermarkMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChange({ ...config, mode: m.id })}
                  className={`rounded-md py-1.5 text-[11px] font-semibold transition ${
                    config.mode === m.id
                      ? 'bg-gradient-to-r from-[#00E5FF] to-[#A855F7] text-[#0B0D14]'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {config.mode === 'logo_text' && (
              <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span>Logo / Text Gap ({config.logoTextGap}px)</span>
                <input
                  type="range"
                  min={0}
                  max={28}
                  value={config.logoTextGap}
                  onChange={(e) => onChange({ ...config, logoTextGap: Number(e.target.value) })}
                  className="w-40 accent-[#00E5FF]"
                />
              </label>
            )}
          </div>

          {/* Logo Uploader (Checkerboard Preview) */}
          {(config.mode === 'logo' || config.mode === 'logo_text') && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void onUploadLogo(f);
              }}
              className={`flex items-center justify-between gap-3 rounded-lg border border-dashed p-3 ${
                dragOver
                  ? 'border-[#00E5FF] bg-[#00E5FF]/10'
                  : 'border-[var(--border-bezel)] bg-[var(--bg-base)]'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-[var(--border-bezel)]"
                  style={{
                    backgroundImage:
                      'linear-gradient(45deg, #1b2030 25%, transparent 25%), linear-gradient(-45deg, #1b2030 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b2030 75%), linear-gradient(-45deg, transparent 75%, #1b2030 75%)',
                    backgroundSize: '12px 12px',
                    backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px',
                  }}
                >
                  {logoFile ? (
                    <img src={`/api/watermark/file/${logoFile}`} alt="Watermark Logo" className="max-h-10 max-w-10 object-contain" />
                  ) : (
                    <Upload className="h-4 w-4 text-zinc-500" />
                  )}
                </div>
                <div>
                  <div className="font-semibold text-zinc-200">
                    {logoFile ? 'Active Creator Logo' : 'Drop Transparent .PNG or .WebP'}
                  </div>
                  <div className="text-[10px] text-zinc-500">Stored in %APPDATA%\ComboCut\watermarks\ (max 5 MB)</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="cursor-pointer rounded border border-[var(--border-bezel)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-zinc-200 hover:brightness-110">
                  {logoFile ? 'Replace' : 'Browse'}
                  <input
                    type="file"
                    accept="image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void onUploadLogo(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                {logoFile && (
                  <button
                    type="button"
                    onClick={() => void onRemoveLogo()}
                    className="rounded border border-rose-500/40 bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                    title="Remove Logo"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Brand Text & Font Controls */}
          {(config.mode === 'text' || config.mode === 'logo_text') && (
            <div className="space-y-2.5 rounded-lg border border-[var(--border-bezel)] bg-[var(--bg-base)] p-3">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                <Type className="h-3.5 w-3.5 text-[#A855F7]" />
                Brand Text &amp; Typography
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={config.text}
                  onChange={(e) => onChange({ ...config, text: e.target.value })}
                  placeholder="@YourHandle"
                  className="rounded border border-[var(--border-bezel)] bg-[var(--bg-panel)] px-2 py-1 text-xs text-zinc-100 sm:col-span-2"
                />
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-zinc-400">Color</span>
                  <input
                    type="color"
                    value={config.textColor}
                    onChange={(e) => onChange({ ...config, textColor: e.target.value })}
                    className="h-7 flex-1 cursor-pointer rounded border border-[var(--border-bezel)] bg-[var(--bg-panel)]"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={config.fontFamily}
                  onChange={(e) => onChange({ ...config, fontFamily: e.target.value as WatermarkFont })}
                  className="flex-1 rounded border border-[var(--border-bezel)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] text-zinc-200"
                >
                  {CREATOR_FONTS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <label className="cursor-pointer rounded border border-[var(--border-bezel)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-cyan-200 hover:brightness-110">
                  {config.activeFontFile ? 'Replace .TTF/.OTF' : 'Upload Font (.ttf/.otf)'}
                  <input
                    type="file"
                    accept=".ttf,.otf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void onUploadFont(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                {config.activeFontFile && (
                  <button
                    type="button"
                    onClick={() => void onRemoveFont()}
                    className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[10px] text-rose-300"
                  >
                    Clear Custom Font
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Backdrop Controls */}
          <div className="space-y-2 rounded-lg border border-[var(--border-bezel)] bg-[var(--bg-base)] p-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-200">Backdrop Style</span>
              <div className="flex gap-1">
                {(
                  [
                    { id: 'none', label: 'None' },
                    { id: 'shadow', label: 'Drop Shadow' },
                    { id: 'pill', label: 'Rounded Pill' },
                  ] as Array<{ id: WatermarkBackdrop; label: string }>
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onChange({ ...config, backdrop: b.id })}
                    className={`rounded border px-2 py-0.5 text-[10px] ${
                      config.backdrop === b.id
                        ? 'border-[#A855F7] bg-[#A855F7]/20 text-purple-200'
                        : 'border-[var(--border-bezel)] bg-[var(--bg-panel)] text-zinc-400'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
            {config.backdrop !== 'none' && (
              <div className="grid grid-cols-2 gap-2 text-[10px] text-zinc-400">
                <label className="flex items-center justify-between gap-2">
                  <span>Color</span>
                  <input
                    type="color"
                    value={config.backdropColor}
                    onChange={(e) => onChange({ ...config, backdropColor: e.target.value })}
                    className="h-6 w-14 cursor-pointer rounded border border-[var(--border-bezel)] bg-[var(--bg-panel)]"
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span>Alpha {Math.round(config.backdropOpacity * 100)}%</span>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={config.backdropOpacity}
                    onChange={(e) => onChange({ ...config, backdropOpacity: Number(e.target.value) })}
                    className="w-24 accent-[#A855F7]"
                  />
                </label>
                {config.backdrop === 'pill' && (
                  <>
                    <label className="flex items-center justify-between gap-2">
                      <span>Padding {config.pillPadding}px</span>
                      <input
                        type="range"
                        min={2}
                        max={28}
                        value={config.pillPadding}
                        onChange={(e) => onChange({ ...config, pillPadding: Number(e.target.value) })}
                        className="w-24 accent-[#00E5FF]"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2">
                      <span>Radius {config.pillRadius}px</span>
                      <input
                        type="range"
                        min={0}
                        max={32}
                        value={config.pillRadius}
                        onChange={(e) => onChange({ ...config, pillRadius: Number(e.target.value) })}
                        className="w-24 accent-[#00E5FF]"
                      />
                    </label>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Independent 16:9 vs 9:16 Placement */}
          <div className="space-y-2.5 rounded-lg border border-[var(--border-bezel)] bg-[var(--bg-base)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1 rounded border border-[var(--border-bezel)] bg-[var(--bg-panel)] p-0.5">
                {(['16:9', '9:16'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                      activeTab === tab ? 'bg-[#00E5FF] text-[#0B0D14]' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tab === '16:9' ? '16:9 Landscape' : '9:16 Vertical'}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...config,
                      layout9x16: { ...config.layout16x9 },
                      pos9x16: { x: config.layout16x9.x, y: config.layout16x9.y },
                    })
                  }
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-bezel)] bg-[var(--bg-elevated)] px-2 py-1 text-[10px] text-cyan-200 hover:brightness-110"
                >
                  <Copy className="h-3 w-3" />
                  Copy 16:9 {'->'} 9:16
                </button>
                <button
                  type="button"
                  onClick={() => onSafeZoneGuidesChange(!safeZoneGuides)}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${
                    safeZoneGuides
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                      : 'border-[var(--border-bezel)] bg-[var(--bg-panel)] text-zinc-400'
                  }`}
                >
                  <Shield className="h-3 w-3" />
                  Safe-Zone Guides
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <span className="text-[10px] text-zinc-400">Corner:</span>
                {(['tl', 'tr', 'bl', 'br'] as WatermarkAnchor[]).map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => applyCornerPreset(a)}
                    className={`rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      vp.anchor === a
                        ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                        : 'border-[var(--border-bezel)] bg-[var(--bg-panel)] text-zinc-400'
                    }`}
                  >
                    {a}
                  </button>
                ))}
              </div>
              <span className="font-mono text-[10px] text-zinc-500">
                X: {Math.round(vp.x * 100)}% · Y: {Math.round(vp.y * 100)}% (or drag directly in viewports)
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-[10px] text-zinc-400">
              <label className="flex items-center justify-between gap-2">
                <span>Scale ({vp.scale.toFixed(1)}x)</span>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={vp.scale}
                  onChange={(e) => updateViewport({ scale: Number(e.target.value) })}
                  className="w-28 accent-[#00E5FF]"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span>Opacity ({Math.round(vp.opacity * 100)}%)</span>
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={vp.opacity}
                  onChange={(e) => updateViewport({ opacity: Number(e.target.value) })}
                  className="w-28 accent-[#A855F7]"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-[var(--border-bezel)] px-5 py-3">
          <button type="button" onClick={onClose} className="cc-btn-primary rounded-md px-4 py-1.5 text-xs">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
