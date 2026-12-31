# downimg-next / Downimg Suite

Independent development repository for the DownimgNext image-crawling desktop application. The Python desktop folder also includes MediaHarvester, a companion tool for collecting images, PDFs and videos from multiple websites.

## Desktop applications

- **DownimgNext** — image crawling, original-resolution extraction, Arabic/English caption metadata, searchable SQLite library, duplicate detection, exports and resumable crawling.
- **MediaHarvester** — multi-site image/PDF/video collection, sitemap and JavaScript/lazy-load discovery, byte-level download progress, resumable downloads, retry queue and expected-versus-downloaded image accounting.

The applications share the Windows dependency environment and Chromium browser installation. Use python_desktop_app/run_windows.bat to choose which app to launch.

## Windows build

Run python_desktop_app/build_windows.bat to build both portable applications. Optional Inno Setup 6 support creates a combined installer. The legacy build_exe.bat remains as an alias to the combined builder.

See python_desktop_app/README_WINDOWS.md for full setup and usage instructions.
