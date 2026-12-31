"""Modern dark-mode QSS stylesheet for PySide6 desktop interface."""

DARK_STYLESHEET = """
QMainWindow, QWidget {
    background-color: #0b1120;
    color: #e2e8f0;
    font-family: "Segoe UI", "IBM Plex Sans Arabic", sans-serif;
    font-size: 13px;
}
QLineEdit, QSpinBox, QDoubleSpinBox, QComboBox, QTextEdit, QPlainTextEdit {
    background-color: #131c31;
    border: 1px solid #26334d;
    border-radius: 6px;
    padding: 7px 10px;
    color: #f1f5f9;
}
QLineEdit:focus, QTextEdit:focus, QSpinBox:focus {
    border: 1px solid #38bdf8;
}
QPushButton {
    background-color: #1e293b;
    color: #e2e8f0;
    border: 1px solid #334155;
    border-radius: 6px;
    padding: 8px 16px;
    font-weight: 600;
}
QPushButton:hover {
    background-color: #273549;
}
QPushButton#primaryBtn {
    background-color: #0ea5e9;
    border-color: #0ea5e9;
    color: #020617;
}
QPushButton#primaryBtn:hover {
    background-color: #38bdf8;
}
QPushButton#dangerBtn {
    background-color: #7f1d1d;
    border-color: #991b1b;
    color: #fee2e2;
}
QProgressBar {
    background-color: #131c31;
    border: 1px solid #26334d;
    border-radius: 6px;
    height: 16px;
    text-align: center;
    color: #f8fafc;
}
QProgressBar::chunk {
    background-color: #0ea5e9;
    border-radius: 5px;
}
QTableWidget {
    background-color: #0f172a;
    border: 1px solid #1e293b;
    gridline-color: #1e293b;
}
QHeaderView::section {
    background-color: #131c31;
    color: #94a3b8;
    border: none;
    border-bottom: 1px solid #26334d;
    padding: 8px;
    font-weight: 600;
}
QTabWidget::pane {
    border: 1px solid #1e293b;
    border-radius: 6px;
}
QTabBar::tab {
    background: #0f172a;
    color: #94a3b8;
    padding: 10px 18px;
    border-bottom: 2px solid transparent;
}
QTabBar::tab:selected {
    color: #f8fafc;
    border-bottom: 2px solid #0ea5e9;
}
"""
