# Downimg Suite — Windows 10 / 11

This repository contains two desktop tools that share one Python environment, one Playwright Chromium installation, and one launcher.

## Applications

### DownimgNext
- High-resolution image crawling and extraction.
- JavaScript rendering and bounded lazy-load scrolling.
- Arabic/English captions and searchable SQLite image database.
- SHA-256 deduplication, metadata sidecars and Excel/CSV/JSON exports.
- Pause/resume crawl state.

### MediaHarvester
- Add multiple website URLs in one task (one URL per line).
- Select Images, PDFs and Videos independently. Image/video downloads begin as assets are discovered; scanning continues in parallel. PDFs remain in the review tab and require explicit selection.
- PDF review tab: search discovered PDF files by filename, inspect their source URL, select individual files or all visible results, then explicitly download only the selected PDFs. PDF files are not automatically downloaded during discovery.
- Sitemap discovery, bounded same-site crawling, robots.txt checks. Image discovery prefers explicit original/full-resolution attributes, then the largest responsive srcset candidate, and sends the source page as the download Referer.
- JavaScript/Playwright rendering, network-resource discovery, CSS backgrounds and lazy-loaded media.
- Real byte-level download progress, resumable partial files and retry queue.
- AI Dataset export: downloaded images are deduplicated by SHA-256 and indexed with source provenance, dimensions, blank annotation fields, and explicit unreviewed/unverified status.
- PDF-to-dataset extraction: select one or more PDFs and extract embedded raster figures with page number and image bounding-box metadata.
- Existing local `Images` and `PDFs` folders can be indexed into `AI_Dataset` without downloading the source files again.
- Expected-vs-downloaded image count report and persistent SQLite download history.
- yt-dlp support for supported public video pages; no DRM, paywall or login bypass.

## Quick start on Windows
1. Install Python 3.11 x64.
2. Double-click `install_windows.bat`. It builds and installs both apps for the current Windows user.
3. If Inno Setup 6 is installed, the combined setup wizard opens. Otherwise the BAT copies the built folders to `%LOCALAPPDATA%\\Programs\\Downimg Suite` and creates Start Menu shortcuts.
4. Open DownimgNext or MediaHarvester manually from the Start Menu. The installer does not launch either app.
5. If you are only rebuilding, run `build_windows.bat`; to launch an already-built copy from the repository folder, use `run_windows.bat`.

## Build both Windows applications
1. Install Python 3.11 x64.
2. Optional: install Inno Setup 6 to create a combined setup EXE.
3. Run build_windows.bat (or compatibility alias build_exe.bat). Close both apps first; the builder checks and refuses to remove files belonging to a running app. Existing packages and Chromium are reused. PyInstaller work caches are retained.
4. Outputs:
   - dist\\DownimgNext\\DownimgNext.exe
   - dist\\MediaHarvester\\MediaHarvester.exe
   - dist\\installer\\DownimgSuite-Setup.exe when Inno Setup is installed.

Keep each complete application folder; do not copy only its EXE. Chromium browser files are bundled in each folder.

## Manual run
```cmd
python -m venv .venv
.venv\\Scripts\\activate
pip install -r requirements.txt
python -m playwright install chromium
python main.py
python mediaharvester_main.py
```

Note: PyInstaller messages such as `Analyzing hidden import` and `Processing standard module hook` are build-time analysis, not downloads. The revised builder avoids forcing a clean analysis and reuses the existing work cache. Keep the existing `.venv` and `playwright-browsers` folders when updating the source tree; do not delete them.

## AI Dataset output

MediaHarvester writes to `<output>/AI_Dataset/`:
- `images/` — content-addressed image files (same SHA-256 is stored once).
- `metadata/<sha256>.json` — per-image provenance, PDF page/bounding box when available, dimensions, license/review state, and annotation slots.
- `manifest.jsonl` — one machine-readable JSON record per unique image.

New downloads are indexed automatically. Use **AI Dataset → Index old downloads** to prepare files already present in `<output>/Images` and `<output>/PDFs` without fetching them again. The PDF extraction tab can also process manually selected PDFs from any folder. Embedded images smaller than 128×128 pixels are skipped by default to reduce logos and tiny decorative assets.

Important: extraction does not assign disease labels or verify reuse rights. Every record starts with `license.status=unverified`, `review.status=unreviewed`, and `training_eligible=false`. Review licensing and diagnosis before allowing any item into a training split. The extractor collects embedded raster images; vector-only figures and scanned pages that contain no embedded image objects are not automatically converted in this version.

## Tests
```cmd
pytest -q tests
```

## Notes
- Windows EXEs and installer must be built on Windows; they cannot be validated in this Linux environment.
- Dynamic discovery is bounded by configured page/depth/scroll limits. Login-only, DRM-protected, blocked or interaction-only content may not be accessible.
- Respect site terms, copyright, robots.txt and applicable download permissions.


## Manual-by-default behavior

- Installing the suite only copies files and creates shortcuts; neither application is started.
- No Windows startup entry, scheduled task, Windows service, or background agent is registered.
- No website crawl, media download, PDF extraction, old-library indexing, or dataset generation starts during installation or app launch.
- MediaHarvester starts with Images, PDFs, Videos, Sitemap discovery, and JavaScript rendering all unchecked. Select each desired action explicitly.
- DownimgNext starts with JavaScript rendering disabled. Respect robots.txt remains enabled as a protective default.
- The installer requests no administrator elevation and installs per-user by default.


## Download quality and access limits

- MediaHarvester saves the bytes returned by the source URL without resizing or recompressing images.
- When a page exposes an original/full-size image URL or responsive `srcset`, discovery prefers the original URL or largest available candidate.
- Some websites expose only thumbnails, require authentication/subscription, use DRM, or render protected document pages. The app does not bypass login, paywalls, DRM, or other access controls; in those cases it can only collect resources publicly exposed to the browser session.
- Downloads begin as images/videos are discovered; PDF files remain manual-review-only and are never automatically downloaded.
