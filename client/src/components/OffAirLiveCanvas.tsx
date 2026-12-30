import { useEffect, useRef, useState } from 'react';
import type { DesktopCaptureSource, OffAirFacecamConfig, OffAirMode } from '../types';

interface OffAirLiveCanvasProps {
  active: boolean;
  releaseForRecording: boolean;
  offAirMode: OffAirMode;
  dshowVideoDevice: string;
  selectedWebcam: string;
  facecamConfig: OffAirFacecamConfig;
  selectedDesktopSourceId?: string;
  onDesktopSourcesLoaded?: (sources: DesktopCaptureSource[]) => void;
}

export function OffAirLiveCanvas({
  active,
  releaseForRecording,
  offAirMode,
  dshowVideoDevice,
  selectedWebcam,
  facecamConfig,
  selectedDesktopSourceId,
  onDesktopSourcesLoaded,
}: OffAirLiveCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const mainStreamRef = useRef<MediaStream | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [desktopSourceName, setDesktopSourceName] = useState<string>('Primary Display');

  // Acquire primary screen/window or capture card stream
  useEffect(() => {
    if (!active || releaseForRecording) {
      if (mainStreamRef.current) {
        mainStreamRef.current.getTracks().forEach((t) => t.stop());
        mainStreamRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setPreviewError(null);

    const startMain = async () => {
      try {
        let stream: MediaStream | null = null;
        if (offAirMode === 'ddagrab' && window.combocutDesktop?.getCaptureSources) {
          const sources = await window.combocutDesktop.getCaptureSources();
          onDesktopSourcesLoaded?.(sources);
          const picked =
            sources.find((s) => s.id === selectedDesktopSourceId) ??
            sources.find((s) => s.id.startsWith('screen:')) ??
            sources[0];
          if (picked && !cancelled) {
            setDesktopSourceName(picked.name);
            stream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: {
                mandatory: {
                  chromeMediaSource: 'desktop',
                  chromeMediaSourceId: picked.id,
                  maxFrameRate: 60,
                },
              } as unknown as MediaTrackConstraints,
            });
          }
        } else if (offAirMode === 'dshow' && dshowVideoDevice) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const match = devices.find(
            (d) => d.kind === 'videoinput' && d.label.toLowerCase().includes(dshowVideoDevice.toLowerCase()),
          );
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: match
              ? { deviceId: { exact: match.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } }
              : { width: { ideal: 1280 }, height: { ideal: 720 } },
          });
          setDesktopSourceName(dshowVideoDevice);
        }

        if (cancelled) {
          stream?.getTracks().forEach((t) => t.stop());
          return;
        }
        if (mainStreamRef.current) {
          mainStreamRef.current.getTracks().forEach((t) => t.stop());
        }
        mainStreamRef.current = stream;
        if (mainVideoRef.current && stream) {
          mainVideoRef.current.srcObject = stream;
          await mainVideoRef.current.play().catch(() => {});
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewError(err instanceof Error ? err.message : 'Preview source unavailable');
        }
      }
    };

    void startMain();

    return () => {
      cancelled = true;
      if (mainStreamRef.current) {
        mainStreamRef.current.getTracks().forEach((t) => t.stop());
        mainStreamRef.current = null;
      }
    };
  }, [active, releaseForRecording, offAirMode, dshowVideoDevice, selectedDesktopSourceId]);

  // Single-owner webcam preview stream (automatically released before FFmpeg recording starts)
  useEffect(() => {
    if (!active || releaseForRecording || !selectedWebcam || selectedWebcam === dshowVideoDevice) {
      if (camStreamRef.current) {
        camStreamRef.current.getTracks().forEach((t) => t.stop());
        camStreamRef.current = null;
      }
      if (camVideoRef.current) {
        camVideoRef.current.srcObject = null;
      }
      return;
    }

    let cancelled = false;
    const startCam = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const match = devices.find(
          (d) =>
            d.kind === 'videoinput' &&
            (d.label.toLowerCase() === selectedWebcam.toLowerCase() ||
              d.label.toLowerCase().includes(selectedWebcam.toLowerCase())),
        );
        if (!match) return;

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            deviceId: { exact: match.deviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (camStreamRef.current) {
          camStreamRef.current.getTracks().forEach((t) => t.stop());
        }
        camStreamRef.current = stream;
        if (camVideoRef.current) {
          camVideoRef.current.srcObject = stream;
          await camVideoRef.current.play().catch(() => {});
        }
      } catch {
        // Non-fatal: camera may be claimed or unavailable
      }
    };

    void startCam();

    return () => {
      cancelled = true;
      if (camStreamRef.current) {
        camStreamRef.current.getTracks().forEach((t) => t.stop());
        camStreamRef.current = null;
      }
    };
  }, [active, releaseForRecording, selectedWebcam, dshowVideoDevice]);

  // 60 FPS HTML5 <canvas> compositor loop
  useEffect(() => {
    if (!active || releaseForRecording) return;
    let rafId = 0;

    const renderFrame = () => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        const W = canvas.width;
        const H = canvas.height;
        ctx.fillStyle = '#0B0D14';
        ctx.fillRect(0, 0, W, H);

        const mainV = mainVideoRef.current;
        if (mainV && mainV.readyState >= 2 && mainV.videoWidth > 0) {
          ctx.drawImage(mainV, 0, 0, W, H);
        } else {
          // Cyber-waveform standby backdrop while source initializes
          ctx.strokeStyle = 'rgba(0, 229, 255, 0.14)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, H / 2);
          ctx.lineTo(W, H / 2);
          ctx.stroke();
        }

        const camV = camVideoRef.current;
        if (camV && camV.readyState >= 2 && camV.videoWidth > 0 && selectedWebcam) {
          const camW = Math.round((W * facecamConfig.widthPct) / 100);
          const aspect = camV.videoHeight / camV.videoWidth || 9 / 16;
          const camH = facecamConfig.shape === 'circle' ? camW : Math.round(camW * aspect);
          const cx = Math.max(0, Math.min(W - camW, Math.round(W * facecamConfig.x)));
          const cy = Math.max(0, Math.min(H - camH, Math.round(H * facecamConfig.y)));

          ctx.save();
          ctx.beginPath();
          if (facecamConfig.shape === 'circle') {
            ctx.arc(cx + camW / 2, cy + camH / 2, camW / 2, 0, Math.PI * 2);
          } else if (facecamConfig.shape === 'rounded') {
            const rad = 16;
            ctx.roundRect(cx, cy, camW, camH, rad);
          } else {
            ctx.rect(cx, cy, camW, camH);
          }
          ctx.clip();

          const z = Math.max(1, facecamConfig.zoom || 1);
          const srcW = camV.videoWidth / z;
          const srcH =
            facecamConfig.shape === 'circle'
              ? Math.min(camV.videoWidth, camV.videoHeight) / z
              : camV.videoHeight / z;
          const srcX = (camV.videoWidth - srcW) / 2;
          const srcY = (camV.videoHeight - srcH) / 2;

          if (facecamConfig.mirror) {
            ctx.translate(cx + camW, cy);
            ctx.scale(-1, 1);
            ctx.drawImage(camV, srcX, srcY, srcW, srcH, 0, 0, camW, camH);
          } else {
            ctx.drawImage(camV, srcX, srcY, srcW, srcH, cx, cy, camW, camH);
          }
          ctx.restore();

          if (facecamConfig.border) {
            ctx.save();
            ctx.strokeStyle = 'rgba(0, 229, 255, 0.85)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            if (facecamConfig.shape === 'circle') {
              ctx.arc(cx + camW / 2, cy + camH / 2, camW / 2, 0, Math.PI * 2);
            } else if (facecamConfig.shape === 'rounded') {
              ctx.roundRect(cx, cy, camW, camH, 16);
            } else {
              ctx.rect(cx, cy, camW, camH);
            }
            ctx.stroke();
            ctx.restore();
          }
        }
      }
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [active, releaseForRecording, selectedWebcam, facecamConfig]);

  if (!active || releaseForRecording) return null;

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg bg-[#0B0D14]">
      <video ref={mainVideoRef} muted playsInline className="hidden" />
      <video ref={camVideoRef} muted playsInline className="hidden" />
      <canvas ref={canvasRef} width={1280} height={720} className="h-full w-full object-contain" />
      <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-2 rounded border border-[var(--border-bezel)] bg-[#0B0D14]/85 px-2 py-0.5 text-[10px] text-cyan-300">
        <span className="h-1.5 w-1.5 rounded-full bg-[#00E5FF]" />
        Live Canvas Preview · {desktopSourceName}
        {selectedWebcam ? ` + ${selectedWebcam}` : ''}
      </div>
      {previewError && (
        <div className="pointer-events-none absolute top-2 left-2 rounded border border-amber-500/40 bg-amber-950/80 px-2 py-0.5 text-[10px] text-amber-200">
          {previewError}
        </div>
      )}
    </div>
  );
}
