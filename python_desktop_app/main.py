"""Application entry point for DownimgNext."""
import os
import sys
from pathlib import Path
from PySide6.QtWidgets import QApplication
from PySide6.QtGui import QFont
from gui.main_window import MainWindow
from gui.theme import DARK_STYLESHEET

def main() -> int:
    # Activity logs are session-only: clear the previous run on every app launch.
    previous_log = Path.cwd() / "Website_Archive" / "Logs" / "crawler.log"
    try:
        previous_log.unlink(missing_ok=True)
    except OSError:
        pass
    if getattr(sys, "frozen", False):
        browser_dir = Path(sys.executable).resolve().parent / "playwright-browsers"
        if browser_dir.is_dir(): os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(browser_dir)
    app = QApplication(sys.argv)
    app.setApplicationName("DownimgNext")
    app.setOrganizationName("DownimgNext")
    app.setFont(QFont("Segoe UI", 10))
    app.setStyleSheet(DARK_STYLESHEET)
    window = MainWindow(); window.show()
    return app.exec()

if __name__ == "__main__": raise SystemExit(main())
