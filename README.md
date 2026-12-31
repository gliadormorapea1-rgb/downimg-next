# downimg-next

Independent development copy of `gliadormororapea1-rgb/downimg`.

All enhancements are made in this repository only; the source repository is not modified.

## Current improvements

- Responsive image selection now compares the available `srcset` candidates across `picture` and `img` markup and selects the largest declared width/density.
- The downloader saves the original response bytes without resizing or recompressing them.
- The default per-image download ceiling is 100 MB and can be overridden through `CrawlConfig.max_image_bytes`.
- Raster images receive a 64-bit visual fingerprint for similarity review. Similarity matching is informational only: it does not delete or suppress images.
- Browser crawling performs bounded repeated scrolling to trigger lazy-loaded and infinite-scroll image content.
- Saved crawl state can be resumed after restarting the desktop application using the Resume control and the same starting URL/output folder.
- The image database UI has an Arabic/English text search and a category filter.
- A Windows onedir packaging script is provided at `python_desktop_app/build_windows.bat`.

## Highest-quality image behavior

The crawler prefers the largest resolution explicitly declared by a website in responsive image markup. It then downloads and stores the returned file bytes as-is; it does not upscale, resize, recompress, or convert the image.

A website may expose only a thumbnail, may generate resized URLs dynamically, or may require authentication. In those cases the crawler cannot guarantee that a higher-resolution original exists or is publicly accessible. A 100 MB safety ceiling also remains configurable.

## Windows build

On Windows, run `build_windows.bat` from the `python_desktop_app` folder. It creates a virtual environment, installs dependencies and Playwright Chromium, and builds an onedir package under `dist/DownimgNext`.

Distribute the complete `dist/DownimgNext` folder, not only the EXE. The build script has been added but must still be run and validated on a Windows machine.

## Validation status

Code changes are committed, but pytest, GUI testing, and the Windows packaging build have not yet been executed in this environment. Do not treat the EXE build or end-to-end download behavior as verified until those checks pass.
