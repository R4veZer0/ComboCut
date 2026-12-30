<div align="center">
  <img src="client/public/logo.png" alt="ComboCut Logo" width="128" height="128" />
  <h1>ComboCut</h1>
  <p><strong>100% local, zero-cost Windows 10/11 live broadcast router, rolling DVR clipper, AI highlight assistant &amp; 9:16 vertical mini-editor</strong></p>

  <p>
    <a href="https://github.com/R4veZer0/ComboCut/releases"><img src="https://img.shields.io/github/v/release/R4veZer0/ComboCut?include_prereleases&label=release&style=flat-square&color=00E5FF" alt="Release" /></a>
    <a href="https://github.com/R4veZer0/ComboCut/releases"><img src="https://img.shields.io/github/downloads/R4veZer0/ComboCut/total?style=flat-square&color=A855F7" alt="Downloads" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%2010%20%2F%2011%20x64-1B2030?style=flat-square&logo=windows" alt="Windows 10 / 11 x64" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-10B981?style=flat-square" alt="MIT License" /></a>
    <img src="https://img.shields.io/badge/local%20%26%20free-%240%20%2F%20No%20Cloud-F59E0B?style=flat-square" alt="100% Local & Free" />
  </p>

  <p>
    <a href="#-download--install-windows-1011-x64">Download</a> ·
    <a href="#-quick-start">Quick Start</a> ·
    <a href="#-hardware--ai-detection-modes">AI Modes</a> ·
    <a href="#-keyboard-shortcuts">Shortcuts</a> ·
    <a href="#planned-features">Planned Features</a> ·
    <a href="https://github.com/R4veZer0/ComboCut/wiki">Wiki</a> ·
    <a href="https://github.com/R4veZer0/ComboCut/releases">Releases</a> ·
    <a href="https://github.com/R4veZer0/ComboCut/issues">Report a Bug</a>
  </p>

  <p>
    <a href="https://github.com/R4veZer0/ComboCut/releases/tag/v0.3.0"><strong>Download ComboCut v0.3.0 (Beta)</strong></a> — Download <strong>ONLY <code>ComboCut-Setup.exe</code></strong>
  </p>
</div>

---

## Why ComboCut

| 100% Local &amp; `$0` Forever | Multi-Vendor GPU Accelerated | 3-Track WASAPI Audio |
| :--- | :--- | :--- |
| Zero cloud servers, zero subscriptions, zero forced branding, and zero telemetry. Every frame and clip stays on your PC. | Auto-detects `h264_nvenc` (NVIDIA RTX 20+), `h264_amf` (AMD RX 5000+), and `h264_qsv` (Intel), with `libx264` fallback, DirectML visual AI, and Whisper transcription. | Captures **Game/System**, **Discord/Party Chat**, and **Microphone** as separate tracks in Shared Mode with no virtual audio cables. |

---

## Features Grid

| Feature | What It Does in `v0.3.0` |
| :--- | :--- |
| **On-Air Broadcast Router &amp; Restreamer** | Always boots into On-Air Live Standby (`rtmp://127.0.0.1:1935/live/program`) and relays simultaneously to **Twitch**, **YouTube Live**, **Kick**, and custom RTMP/S endpoints (with optional `1080p60` GPU downscale for Twitch). |
| **Rebuilt Off-Air Capture Engine** | Zero-OBS capture with `&lt;100ms` 60 FPS native canvas preview, zero-restart source hot-swapping, and cached DirectShow capability probing (`-vcodec mjpeg` for USB webcams alongside capture cards). |
| **Facecam Studio** | Interactive drag-to-move and corner resize handles, corner presets (`BR` / `BL` / `TR` / `TL`), size (`15%–50%`), zoom/center-crop (`1.0x–2.0x`), horizontal mirror flip, and **Rectangle / Rounded / Circle** frame shapes. |
| **Hardware-Aware AI Highlight Funnel** | Event-gated DirectML CLIP + HUD delta + vocal-bandpass audio + async Whisper transcription. Slices dynamic `15s–180s` arcs, generates `25+` taxonomy tags &amp; summaries, and supports **Queue Preview** with `-5s`/`+5s` trim nudges. |
| **Custom Watermark Studio** | `Off` / `Text` / `Logo` / `Logo + Text` modes, `.png`/`.webp` logo uploads, bundled or custom `.ttf`/`.otf` fonts, Drop Shadow or Rounded Pill backdrops, and independent `16:9` &amp; `9:16` safe-zone placement with preview-to-export parity. |
| **Clip Editor (Phase 1 Foundation)** | Non-destructive edit recipes in `studio.db`, audio waveform scrubber, In/Out trim handles, Split &amp; Delete gap-closing, 1-track or 3-track audio volume/mute mixer, static text overlays, and GPU `.mp4` export. |
| **Responsive Stage &amp; Zero-Bloat Storage** | `ResizeObserver` dual-viewport scaling for maximized/ultrawide displays, plus `StorageManager` startup &amp; quit sweeps that clear `buffer/`, `temp/`, and `waveforms/` automatically. |
| **Single-EXE In-Place Auto-Updater** | Checks GitHub Releases &amp; Pre-Releases automatically (`R4veZer0/ComboCut`), shows live download progress and release notes, and upgrades in place while preserving `studio.db`, models, and watermarks. |

---

## Download &amp; Install (Windows 10/11 x64)

1. Open the **[Releases page](https://github.com/R4veZer0/ComboCut/releases)** and download **ONLY `ComboCut-Setup.exe`**.
2. Double-click **`ComboCut-Setup.exe`** to install or **upgrade an existing `v0.2.0` install in place** — your `studio.db`, learned AI weights, `models/`, and `watermarks/` stay intact.
3. Launch **ComboCut** from your Desktop or Start Menu shortcut.

> **Windows SmartScreen Notice:** Because Public Beta builds are unsigned while awaiting **SignPath Foundation** open-source code-signing approval, Windows may show *"Windows protected your PC"*. Click **More info** &rarr; **Run anyway**.
>
> **DirectML Visual AI Prerequisite:** Ensure the **Microsoft Visual C++ 2015–2022 Redistributable (x64)** is installed so `onnxruntime-node` DirectML loads natively on NVIDIA/AMD GPUs (otherwise ComboCut falls back to WASM automatically).

<details>
<summary><strong>Release Assets Explained &amp; SHA-256 Verification</strong></summary>

| File | Purpose |
| :--- | :--- |
| `ComboCut-Setup.exe` | **The only file you need to download** — Windows x64 NSIS installer &amp; in-place updater. |
| `ComboCut-Setup.exe.blockmap` | Differential update blockmap used by `electron-updater` for fast delta downloads. |
| `latest.yml` | Auto-updater manifest containing version metadata and SHA-512 verification. |
| `SHA256SUMS.txt` | Optional SHA-256 checksum for verifying `ComboCut-Setup.exe` locally. |

Verify your download in PowerShell:
```powershell
Get-FileHash .\ComboCut-Setup.exe -Algorithm SHA256
```

</details>

---

## Quick Start

Both **On-Air (OBS Studio)** and **Off-Air (Zero-OBS)** are fully supported in `v0.3.0`:

### Option A: On-Air Mode with OBS Studio
1. In **OBS Studio &rarr; Settings &rarr; Stream**, set **Service** to **Custom...**, **Server** to `rtmp://127.0.0.1:1935/live`, and **Stream Key** to `program`.
2. In **Settings &rarr; Output &rarr; Streaming**, set **Keyframe Interval** to **`2 s`** (required for 2-second DVR segments).
3. *(Optional)* Enable **Tools &rarr; WebSocket Server Settings** on port **`4455`** so ComboCut logs scene switches as markers and enables **Import Cam from OBS**.
4. *(Optional Tier-2 Clean Feeds)* Publish an uncropped facecam to `rtmp://127.0.0.1:1935/live/cam` or HUD-free gameplay to `rtmp://127.0.0.1:1935/live/clean`.

### Option B: Off-Air Mode Without OBS
1. Switch the top bar to **Off-Air**.
2. Choose a monitor/window (`desktopCapturer`) or DirectShow capture card, plus an optional USB Facecam for instant 60 FPS canvas preview.
3. Configure Track 1 (**Game**), Track 2 (**Discord**), and Track 3 (**Mic**), then click **Start Off-Air Capture**.
4. Click **Mark Highlight** (or press `F9` / `Ctrl+Shift+H`) anytime, or let the AI Approval Queue detect moments automatically.

---

## Hardware &amp; AI Detection Modes

| Mode | Active Engines | Est. Resource Footprint | Recommended Hardware |
| :--- | :--- | :--- | :--- |
| **Audio + Visual** *(Default)* | HUD/Combat delta + DirectML CLIP + Audio/Vocal peaks + async Whisper | `~1.2-1.8 GB VRAM` \| `~10-15% GPU` | RTX 20-series / RX 5700+ |
| **Audio Only** *(Lightweight)* | Audio RMS + vocal-bandpass (`300–3400 Hz`) + lightweight Whisper | `~250-400 MB VRAM` \| `&lt; 3% GPU` | GTX 10-series / RX 580 / older GPUs |
| **Visual Only** | HUD/Combat delta + DirectML CLIP classifier (no audio/Whisper) | `~900 MB-1.3 GB VRAM` \| `~8-12% GPU` | No-mic / music-only streams |
| **Off (Manual Only)** | Background AI paused; manual **Mark Highlight** &amp; global hotkeys active | `0 MB VRAM` \| `0% Background Load` | Maximum FPS / manual clipping only |

---

## Keyboard Shortcuts

| Shortcut | Scope | Action |
| :--- | :--- | :--- |
| `F9` / `Ctrl + Shift + H` | Global (Windows) | Pin highlight from rolling DVR buffer |
| `J` / `K` / `L` | Live / DVR Scrubber | Shuttle backward / pause / shuttle forward |
| `I` / `O` | Live / DVR Scrubber | Set clip In and Out points |
| `Ctrl + K` | Live / DVR Scrubber | Split at playhead |
| `Space` | Clip Editor | Play / Pause preview |
| `Left` / `Right` | Clip Editor | Step frame / small seek |
| `S` | Clip Editor | Split active clip at playhead |
| `Delete` / `Backspace` | Clip Editor | Delete selected segment (closes gap) |
| `Ctrl + Z` / `Ctrl + Y` | Clip Editor | Undo / Redo edit |

---

## Documentation &amp; Wiki Hub

| Guide | Topics Covered |
| :--- | :--- |
| **[Wiki Home](https://github.com/R4veZer0/ComboCut/wiki)** | Overview, 3-minute quick start, and full page directory |
| **[Installation &amp; Requirements](https://github.com/R4veZer0/ComboCut/wiki/Installation-and-Requirements)** | Hardware specs, VC++ x64, SHA-256 check, SmartScreen, in-place upgrades |
| **[OBS On-Air &amp; Restreaming](https://github.com/R4veZer0/ComboCut/wiki/OBS-On-Air-and-Restreaming)** | RTMP `:1935`, SRT `:8890`, OBS WebSocket `:4455`, clean feeds, multi-restream |
| **[Off-Air Capture &amp; Facecam Studio](https://github.com/R4veZer0/ComboCut/wiki/Off-Air-Capture-and-Facecam-Studio)** | Native canvas preview, USB MJPEG fix, 3-track WASAPI, Facecam Studio |
| **[AI Clipping &amp; Scoring Guide](https://github.com/R4veZer0/ComboCut/wiki/AI-Clipping-and-Scoring-Guide)** | 2-stage DirectML + Whisper funnel, 15s–180s arcs, 4 modes, Queue Preview |
| **[Watermark Studio](https://github.com/R4veZer0/ComboCut/wiki/Watermark-Studio)** | `.png`/`.webp` logos, custom fonts, shadows/pills, `16:9` &amp; `9:16` safe zones |
| **[Clip Editor &amp; Shortcuts](https://github.com/R4veZer0/ComboCut/wiki/Clip-Editor-and-Shortcuts)** | Non-destructive trim/split/delete, 3-track mixer, text overlays, GPU export |
| **[Storage Hygiene &amp; Auto-Updater](https://github.com/R4veZer0/ComboCut/wiki/Storage-Hygiene-and-Auto-Updater)** | `StorageManager` sweeps, `%APPDATA%` layout, pre-release auto-updater |
| **[Troubleshooting &amp; FAQ](https://github.com/R4veZer0/ComboCut/wiki/Troubleshooting-and-FAQ)** | `ORT load error`, OBS connection, webcam issues, FPS tuning, bug reports |
| **[Building From Source](https://github.com/R4veZer0/ComboCut/wiki/Building-From-Source)** | Exact npm &amp; prep scripts, icon generation, model download, NSIS build |
| **[Roadmap &amp; Changelog](https://github.com/R4veZer0/ComboCut/wiki/Roadmap-and-Changelog)** | `v0.3.0` highlights, `v0.2.0` summary, and upcoming milestone summary |
| **[Planned Features](https://github.com/R4veZer0/ComboCut/wiki/Planned-Features)** | Full `v0.4` &rarr; `v1.0 RC` &rarr; `Version 1.0` roadmap &amp; scope |

---

<details>
<summary><strong>System Requirements</strong></summary>

- **OS:** Windows 10 / 11 (64-bit)
- **GPU:** NVIDIA RTX 20-series+ (`h264_nvenc`), AMD RX 5000-series+ (`h264_amf`), or Intel Quick Sync (`h264_qsv`); `libx264` CPU fallback included
- **RAM:** 8 GB minimum (16 GB+ recommended; 32 GB+ for optional RAM-Only DVR buffer)
- **Runtime:** Microsoft Visual C++ 2015–2022 Redistributable (x64) for native DirectML (`onnxruntime-node`)

</details>

<details>
<summary><strong>Zero-Bloat Storage &amp; Auto-Updater Details</strong></summary>

- **Automatic Hygiene:** `StorageManager` caps rolling DVR `.ts` segments (`-hls_flags delete_segments+omit_endlist`), skips endless standby `.ts` accumulation, wipes `buffer/`, `temp/`, `previews/`, and `waveforms/` on capture stop, app quit, and crash-proof startup, and rotates logs (`<= 20 MB`, 7 days).
- **Protected User Data:** `data/studio.db`, `models/`, `watermarks/`, `pinned/`, and `exports/` are never deleted during cache sweeps or in-place updates.
- **Pre-Release Auto-Updater:** `electron-updater` checks GitHub Releases &amp; Pre-Releases automatically on startup (in installed builds) and every 6 hours, with toggles in **DVR Storage &amp; Settings**.

</details>

<details>
<summary><strong>Troubleshooting Quick-Hits</strong></summary>

- **`ORT load error` / Visual AI fallback:** Install the **Microsoft Visual C++ 2015–2022 Redistributable (x64)**. If native DirectML cannot load, ComboCut automatically falls back to `onnxruntime-web` WASM.
- **OBS cannot connect to `rtmp://127.0.0.1:1935/live`:** Ensure ComboCut is running and Windows Firewall isn't blocking `mediamtx.exe` on local loopback/LAN port `1935`.
- **High GPU load during heavy games:** Switch AI Detection Mode to **Audio Only** (`< 3% GPU`) or **Off (Manual Only)** (`0%`).
- **Windows SmartScreen warning:** Click **More info** &rarr; **Run anyway** (unsigned public beta).

</details>

<details>
<summary><strong>Building From Source (Developers)</strong></summary>

Requires Windows 10/11 (x64), Node.js 22+, and .NET Framework 4.x (`csc.exe`, built into Windows):

```powershell
cmd /c npm install
cmd /c npm run setup:bins
cmd /c node scripts/download-vision-model.mjs
cmd /c npm run build:wasapi
cmd /c npm run desktop:dev
```

Build the single fixed-name Windows x64 installer (`release\ComboCut-Setup.exe`):
```powershell
cmd /c npm run desktop:dist
```

</details>

---

## Planned Features

The path from **v0.3.0 Public Beta** to **Version 1.0** *(internal SemVer uses `1.0.0` / `1.0.0-rc.1` for `electron-updater` compatibility)*:

| Milestone | Theme | Highlights |
| :--- | :--- | :--- |
| **`v0.4`** | **Multi-Track Editor &amp; Animated Captions** | Word-level 9:16 karaoke captions, B-roll/SFX lanes, transitions, keyframe zoom, speed ramps, and compilation builder |
| **`v0.5`** | **Live Chat AI, Smart Framing &amp; Off-Air Scenes** | Live `Chat` velocity AI signal, Facecam chroma key/blur &amp; smart framing, animated/preset watermarks, Off-Air scene presets, and Virtual Camera |
| **`v0.6`** | **Creator Packaging &amp; Export Presets** | One-click social &amp; size-capped (`&lt; 10 MB` / `&lt; 25 MB`) exports, `.png` thumbnail grabber, local post copy, per-game AI profiles, and clip templates |
| **`v1.0 RC`** | **Feature Freeze, Hardening &amp; Code Signing** | Multi-GPU &amp; DPI QA, ZIP backup/diagnostics, SignPath code signing, Stable update channel, and launch docs |
| **`Version 1.0`** | **Stable Public Launch** | RC bug fixes only — no new features added after RC freeze |

**[View the full Planned Features breakdown on the Wiki &rarr;](https://github.com/R4veZer0/ComboCut/wiki/Planned-Features)**

---

<div align="center">
  <p>
    <strong>MIT License</strong> ·
    <a href="LICENSE">LICENSE</a> ·
    <a href="https://github.com/R4veZer0/ComboCut/issues">GitHub Issues</a> ·
    <a href="https://github.com/R4veZer0/ComboCut/releases">GitHub Releases</a>
  </p>
</div>
