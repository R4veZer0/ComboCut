import type { WatermarkConfig } from '../types';

export function measureWatermarkBadge(
  ctx: CanvasRenderingContext2D,
  wm: WatermarkConfig,
  scaleFactor: number,
  logoImg: HTMLImageElement | null,
  customFontName?: string,
): {
  width: number;
  height: number;
  logoW: number;
  logoH: number;
  textW: number;
  fontSize: number;
  pad: number;
  gap: number;
  hasLogo: boolean;
  hasText: boolean;
  fontSpec: string;
} {
  const showLogo = (wm.mode === 'logo' || wm.mode === 'logo_text') && Boolean(logoImg && logoImg.complete && logoImg.naturalWidth > 0);
  const showText = (wm.mode === 'text' || wm.mode === 'logo_text') && wm.text.trim().length > 0;

  const fontSize = Math.max(10, Math.round(28 * scaleFactor));
  const family = customFontName || wm.fontFamily || 'Inter';
  const fontSpec = `700 ${fontSize}px "${family}", sans-serif`;
  ctx.font = fontSpec;

  const textW = showText ? Math.ceil(ctx.measureText(wm.text.trim()).width) : 0;
  const textH = showText ? Math.ceil(fontSize * 1.15) : 0;

  const logoH = showLogo ? Math.max(16, Math.round(36 * scaleFactor)) : 0;
  const logoW =
    showLogo && logoImg && logoImg.naturalHeight > 0
      ? Math.round((logoH * logoImg.naturalWidth) / logoImg.naturalHeight)
      : 0;

  const gap = showLogo && showText ? Math.round((wm.logoTextGap ?? 8) * scaleFactor) : 0;
  const pad = wm.backdrop === 'pill' ? Math.round((wm.pillPadding ?? 10) * scaleFactor) : 0;

  let contentW = 0;
  let contentH = 0;
  if (wm.layout === 'stacked' && showLogo && showText) {
    contentW = Math.max(logoW, textW);
    contentH = logoH + gap + textH;
  } else {
    contentW = logoW + gap + textW;
    contentH = Math.max(logoH, textH);
  }

  return {
    width: Math.max(1, contentW + pad * 2),
    height: Math.max(1, contentH + pad * 2),
    logoW,
    logoH,
    textW,
    fontSize,
    pad,
    gap,
    hasLogo: showLogo,
    hasText: showText,
    fontSpec,
  };
}

function drawBadgeContents(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  wm: WatermarkConfig,
  scaleFactor: number,
  logoImg: HTMLImageElement | null,
  m: ReturnType<typeof measureWatermarkBadge>,
): void {
  if (!m.hasLogo && !m.hasText) return;

  ctx.save();
  if (wm.backdrop === 'pill') {
    const r = Math.min(m.height / 2, Math.round((wm.pillRadius ?? 12) * scaleFactor));
    ctx.fillStyle = hexToRgba(wm.backdropColor || '#000000', wm.backdropOpacity ?? 0.55);
    ctx.beginPath();
    ctx.roundRect(bx, by, m.width, m.height, r);
    ctx.fill();
  } else if (wm.backdrop === 'shadow') {
    ctx.shadowColor = hexToRgba(wm.backdropColor || '#000000', Math.max(0.4, wm.backdropOpacity ?? 0.75));
    ctx.shadowBlur = Math.max(2, Math.round(6 * scaleFactor));
    ctx.shadowOffsetX = Math.max(1, Math.round(2 * scaleFactor));
    ctx.shadowOffsetY = Math.max(1, Math.round(2 * scaleFactor));
  }

  const innerX = bx + m.pad;
  const innerY = by + m.pad;
  const innerW = m.width - m.pad * 2;
  const innerH = m.height - m.pad * 2;

  if (m.hasLogo && logoImg) {
    const lx = wm.layout === 'stacked' ? innerX + (innerW - m.logoW) / 2 : innerX;
    const ly = wm.layout === 'stacked' ? innerY : innerY + (innerH - m.logoH) / 2;
    ctx.drawImage(logoImg, lx, ly, m.logoW, m.logoH);
  }

  if (m.hasText) {
    ctx.font = m.fontSpec;
    ctx.fillStyle = wm.textColor || '#FFFFFF';
    ctx.textBaseline = 'middle';
    if (wm.layout === 'stacked') {
      ctx.textAlign = 'center';
      const tx = innerX + innerW / 2;
      const ty = innerY + (m.hasLogo ? m.logoH + m.gap : 0) + (innerH - (m.hasLogo ? m.logoH + m.gap : 0)) / 2;
      ctx.fillText(wm.text.trim(), tx, ty);
    } else {
      ctx.textAlign = 'left';
      const tx = innerX + (m.hasLogo ? m.logoW + m.gap : 0);
      const ty = innerY + innerH / 2;
      ctx.fillText(wm.text.trim(), tx, ty);
    }
  }
  ctx.restore();
}

export function drawWatermarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  variant: '16:9' | '9:16',
  wm: WatermarkConfig,
  logoImg: HTMLImageElement | null,
  customFontName?: string,
): { x: number; y: number; width: number; height: number } | null {
  if (wm.mode === 'off') return null;
  const vp = variant === '16:9' ? wm.layout16x9 : wm.layout9x16;
  const baseScale = (canvasW / (variant === '16:9' ? 1920 : 1080)) * (vp.scale || 1);
  const m = measureWatermarkBadge(ctx, wm, baseScale, logoImg, customFontName);
  if (!m.hasLogo && !m.hasText) return null;

  const x = Math.max(0, Math.min(canvasW - m.width, Math.round(canvasW * vp.x)));
  const y = Math.max(0, Math.min(canvasH - m.height, Math.round(canvasH * vp.y)));

  ctx.save();
  ctx.globalAlpha = Math.max(0.1, Math.min(1, vp.opacity ?? 0.9));
  drawBadgeContents(ctx, x, y, wm, baseScale, logoImg, m);
  ctx.restore();

  return { x, y, width: m.width, height: m.height };
}

/**
 * Renders a crisp transparent PNG badge at target export resolution (1920w or 1080w)
 * for single-pass FFmpeg filter_complex overlay parity.
 */
export function renderWatermarkBadgePngDataUrl(
  wm: WatermarkConfig,
  variant: '16:9' | '9:16',
  logoImg: HTMLImageElement | null,
  customFontName?: string,
): string | null {
  if (wm.mode === 'off') return null;
  const vp = variant === '16:9' ? wm.layout16x9 : wm.layout9x16;
  const scaleFactor = vp.scale || 1;
  const probe = document.createElement('canvas');
  const pCtx = probe.getContext('2d');
  if (!pCtx) return null;

  const m = measureWatermarkBadge(pCtx, wm, scaleFactor, logoImg, customFontName);
  if (!m.hasLogo && !m.hasText) return null;

  const margin = 8;
  probe.width = Math.ceil(m.width + margin * 2);
  probe.height = Math.ceil(m.height + margin * 2);
  const ctx = probe.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, probe.width, probe.height);
  ctx.globalAlpha = Math.max(0.1, Math.min(1, vp.opacity ?? 0.9));
  drawBadgeContents(ctx, margin, margin, wm, scaleFactor, logoImg, m);
  return probe.toDataURL('image/png');
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2) || '00', 16) || 0;
  const g = Number.parseInt(clean.slice(2, 4) || '00', 16) || 0;
  const b = Number.parseInt(clean.slice(4, 6) || '00', 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}
