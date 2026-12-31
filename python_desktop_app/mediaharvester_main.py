from __future__ import annotations
import os, sys
from pathlib import Path
if getattr(sys, "frozen", False):
    browser_dir = Path(sys.executable).resolve().parent / "playwright-browsers"
    if browser_dir.is_dir(): os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(browser_dir)
from mediaharvester.gui import main
if __name__ == "__main__": main()
