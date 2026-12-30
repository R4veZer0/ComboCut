# ComboCut (v0.3.0 Public Beta)

An open-source (MIT License), **100% local, zero-cost** Windows 10/11 live broadcast router, rolling DVR clipper, AI highlight assistant, and short-form clip editor — a free local alternative to Grabyo and Medal.

- **100% Local & $0 Forever:** No cloud servers, no subscriptions, no forced branding, no telemetry.
- **2018+ GPU Accelerated:** Auto-detects `h264_nvenc` (NVIDIA RTX 20+), `h264_amf` (AMD RX 5000+), and `h264_qsv` (Intel), with `libx264` CPU fallback, plus Windows DirectML (`onnxruntime-node`) visual AI and Whisper GPU/CPU transcription.
- **3-Track Audio Without Virtual Cables:** Separates **Game/System**, **Discord/Party Chat**, and **Microphone** using native Windows WASAPI Shared Mode.

---

## Features at a Glance

- **On-Air Live Broadcast Router & Multi-Destination Restreaming:** Always boots into On-Air Live Standby (`rtmp://127.0.0.1:1935/live/program`) and relays simultaneously to **Twitch**, **YouTube Live**, **Kick**, and custom RTMPS endpoints (with optional `1080p60` GPU downscale for Twitch when streaming `1440p`/`4K`).
- **Rebuilt Off-Air Capture Engine & Facecam Studio (Zero-OBS):** Instant `<100ms` 60 FPS canvas preview via Electron `desktopCapturer` + `getUserMedia`, zero-restart source hot-swapping, cached DirectShow capability probing (fixing USB webcam MJPEG capture alongside capture cards), and interactive Facecam Studio (drag/resize, corner presets, zoom crop, horizontal mirror, and Rectangle/Rounded/Circle shapes).
- **Hardware-Aware AI Highlight Funnel & Dynamic Clipping:**
  - **4 AI Modes:** `Audio + Visual`, `Audio Only`, `Visual Only`, and `Off (Manual Only)` with live VRAM/GPU footprint readouts.
  - **Event-Gated DirectML + HUD Visual AI & Vocal-Bandpass Audio:** Scores 2s DVR chunks cleanly, slices dynamic 15s–180s narrative/action arcs, generates 25+ moment taxonomy tags and 1-sentence summaries, and supports in-app **Queue Preview** with `-5s`/`+5s` quick trim nudges.
- **Custom Watermark Studio:** Upload transparent `.png`/`.webp` creator logos, choose bundled or custom `.ttf`/`.otf` fonts, configure Drop Shadow or Rounded Pill backdrops, and set independent `16:9` and `9:16` safe-zone positions with exact preview-to-export parity.
- **Clip Editor (Phase 1 Foundation):** Frame-accurate timeline scrubber with audio waveform, In/Out trim handles, Split & Delete gap-closing, 3-track audio volume/mute mixer, static text overlays, and non-destructive GPU `.mp4` export.
- **Responsive Dual-Viewport Stage & Zero-Bloat StorageManager:** Dynamic `16:9` + `9:16` preview scaling for any window size, plus automatic startup/quit buffer cleanup so temporary `.ts` segments and render caches never accumulate on disk.
- **Single-EXE In-Place Auto-Updater:** Checks GitHub Releases & Pre-Releases (`R4veZer0/ComboCut`) automatically and upgrades in place while preserving `studio.db`, models, and custom watermarks.

---

## 1. Download & Install (Windows 10/11 x64)

1. Go to the **[Releases page](https://github.com/R4veZer0/ComboCut/releases)** and download **ONLY `ComboCut-Setup.exe`** (ignore `.blockmap`, `latest.yml`, and `SHA256SUMS.txt` unless verifying hashes).
2. *(Optional)* Download **`SHA256SUMS.txt`** from the same release and verify your download in PowerShell:
   ```powershell
   Get-FileHash .\ComboCut-Setup.exe -Algorithm SHA256
   ```
   Confirm the hash matches `SHA256SUMS.txt`.
3. Double-click **`ComboCut-Setup.exe`** to install or **upgrade an existing `v0.2.0` installation in place** (your `studio.db`, learned AI weights, models, and watermarks are preserved).
4. **Windows SmartScreen Notice:** Because Public Beta builds are unsigned while awaiting **SignPath Foundation** open-source code-signing approval, Windows may show *"Windows protected your PC"*:
   - Click **More info**
   - Click **Run anyway**
5. Launch **ComboCut** from your Desktop or Start Menu shortcut.

---

## 2. Quick Setup Guides

### Option A: OBS Studio Live Mode (On-Air — Recommended for v0.2.0)
1. Open **OBS Studio -> Settings -> Stream**.
2. Set **Service** to **Custom...**.
3. Set **Server** to: `rtmp://127.0.0.1:1935/live`
4. Set **Stream Key** to: `program`
5. Open **Settings -> Output -> Streaming** and set **Keyframe Interval** to **`2 s`** (required for 2-second DVR segments).
6. *(Optional)* Enable **Tools -> WebSocket Server Settings** on port **`4455`** so ComboCut can auto-log scene switches as timeline markers and import your facecam box with **Import Cam from OBS**.
7. *(Optional Clean Feeds)* Send an uncropped facecam to `rtmp://127.0.0.1:1935/live/cam` or HUD-free gameplay to `rtmp://127.0.0.1:1935/live/clean`.

### Option B: Single-PC & Capture Card Without OBS (Off-Air)
1. Switch the top bar in ComboCut to **Off-Air**.
2. Select your monitor/window or DirectShow capture card (plus optional USB Facecam) for instant 60 FPS canvas preview.
3. Configure Track 1 (**Game**), Track 2 (**Discord**), and Track 3 (**Mic**), then click **Start Off-Air Capture**.
4. Click **Mark Highlight** (or press `F9` / `Ctrl+Shift+H`) anytime to pin the last 45–90 seconds, or let the AI Approval Queue auto-detect highlights.

---

## 3. Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `F9` / `Ctrl + Shift + H` | Global Highlight Pin |
| `J` / `K` / `L` | Shuttle backward / pause / forward |
| `I` / `O` | Set clip In and Out points |
| `S` | Split clip at playhead (Clip Editor) |
| `Delete` / `Backspace` | Delete selected segment (Clip Editor) |
| `Ctrl + Z` / `Ctrl + Y` | Undo / Redo (Clip Editor) |
| `Space` | Play / Pause preview |

---

## 4. Building From Source (Developers)

Requires Windows 10/11 (x64), Node.js 22+, and .NET Framework 4.x (`csc.exe`, built into Windows):

```powershell
cmd /c npm install
cmd /c npm run setup:bins
cmd /c node scripts/download-vision-model.mjs
cmd /c npm run build:wasapi
cmd /c npm run desktop:dev
```

To build the Windows x64 NSIS installer locally (`release\ComboCut-Setup.exe`):
```powershell
cmd /c npm run desktop:dist
```

---

## License
MIT License — see [LICENSE](LICENSE).
