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
- Select Images, PDFs and Videos independently.
- PDF review tab: search discovered PDF files by filename, inspect their source URL, select individual files or all visible results, then explicitly download only the selected PDFs. PDF files are not automatically downloaded during discovery.
- Sitemap discovery, bounded same-site crawling, robots.txt checks.
- JavaScript/Playwright rendering, network-resource discovery, CSS backgrounds and lazy-loaded media.
- Real byte-level download progress, resumable partial files and retry queue.
- Expected-vs-downloaded image count report and persistent SQLite download history.
- yt-dlp support for supported public video pages; no DRM, paywall or login bypass.

## Quick start from source
1. Install Python 3.11 x64.
2. Double-click run_windows.bat.
3. Choose 1 for DownimgNext or 2 for MediaHarvester.
4. On first launch, the script creates .venv, installs combined requirements and downloads Chromium.

## Build both Windows applications
1. Install Python 3.11 x64.
2. Optional: install Inno Setup 6 to create a combined setup EXE.
3. Run build_windows.bat (or compatibility alias build_exe.bat).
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

## Tests
```cmd
pytest -q tests
```

## Notes
- Windows EXEs and installer must be built on Windows; they cannot be validated in this Linux environment.
- Dynamic discovery is bounded by configured page/depth/scroll limits. Login-only, DRM-protected, blocked or interaction-only content may not be accessible.
- Respect site terms, copyright, robots.txt and applicable download permissions.
