"""Application entry point for Universal Website Image & Caption Crawler."""
import sys
from PySide6.QtWidgets import QApplication
from PySide6.QtGui import QFont

from gui.main_window import MainWindow
from gui.theme import DARK_STYLESHEET


def main() -> int:
    app = QApplication(sys.argv)
    app.setApplicationName("Universal Website Image & Caption Crawler")
    app.setOrganizationName("UniversalArchiveTools")
    app.setFont(QFont("Segoe UI", 10))
    app.setStyleSheet(DARK_STYLESHEET)

    window = MainWindow()
    window.show()
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
