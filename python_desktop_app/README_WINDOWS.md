# Universal Website Image & Caption Crawler (Windows 10 / 11 Desktop Edition)

A modular PySide6 desktop application that recursively crawls public websites (including JavaScript-rendered pages via Playwright), extracts images and their original website captions using 8-tier DOM semantics, deduplicates via SHA-256 hashing, stores searchable English & Arabic records in SQLite, writes paired `.txt` metadata files, and exports Excel (`.xlsx`), CSV, and JSON reports.

## Requirements
- Windows 10 or Windows 11 (64-bit)
- Python 3.10 or newer (check "Add Python to PATH" during installation)

## Quick Start (One-Click)
1. Double-click `run_windows.bat`.
2. Wait for the virtual environment, Python packages, and Playwright Chromium browser to install.
3. The dark-mode desktop interface will launch automatically.

## Manual Installation
```cmd
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
playwright install chromium
python main.py
```

## Running Automated Tests
```cmd
pytest -v tests/
```

## Building a Standalone Windows Executable (.exe)
```cmd
build_exe.bat
```
The compiled executable will be placed in `dist\UniversalImageCrawler\UniversalImageCrawler.exe`.

## Folder Output Structure
```text
Website_Archive/
  Images/
    <Category>/
      image_0001.jpg
      image_0001.txt
  Database/
    images.db
    crawl_state.json
  Exports/
    images_index.xlsx
    images_index.csv
    images_index.json
  Logs/
    crawler.log
```

## Architecture
- `main.py` — Application entry point & dark theme bootstrap.
- `gui/` — PySide6 dark-mode interface, gallery cards, metadata inspector, and worker thread signals.
- `crawler/` — Recursive async BFS crawler, Playwright renderer, URL normalization, loop detection, robots.txt compliance, pause/resume checkpointing.
- `extractors/` — High-resolution image extractor (`img`, `srcset`, `picture`, CSS backgrounds, lazy attrs) & 8-tier semantic Arabic/English caption extractor.
- `downloader/` — Async streaming image downloader with retry/backoff, Pillow dimension validation, SHA-256 deduplication, and paired `.txt` writer.
- `database/` — Indexed SQLite database with multi-page occurrence tracking and Arabic/English normalization.
- `exporters/` — Excel (`openpyxl`), UTF-8 BOM CSV, and JSON exporters.
- `utils/` — Security & SSRF protection, filename sanitization, structured logging, config models.
