"""PySide6 main desktop window with background crawler worker, gallery, database search, and logs."""
import asyncio
from pathlib import Path
from typing import Dict

from PySide6.QtCore import Qt, QThread, Signal
from PySide6.QtGui import QPixmap
from PySide6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QFileDialog,
    QGridLayout,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMainWindow,
    QPlainTextEdit,
    QProgressBar,
    QPushButton,
    QScrollArea,
    QSpinBox,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from crawler.engine import WebsiteCrawler
from database.db import ImageDatabase
from exporters.excel_exporter import export_excel
from utils.config import CrawlConfig


class CrawlWorker(QThread):
    log_signal = Signal(str, str)
    progress_signal = Signal(dict)
    image_signal = Signal(dict)
    finished_signal = Signal()

    def __init__(self, config: CrawlConfig, resume_saved: bool = False):
        super().__init__()
        self.config = config
        self.resume_saved = resume_saved
        self.crawler = WebsiteCrawler(
            config,
            on_log=lambda lvl, msg: self.log_signal.emit(lvl, msg),
            on_progress=lambda stats: self.progress_signal.emit(stats),
            on_image=lambda rec: self.image_signal.emit(rec),
        )

    def run(self) -> None:
        try:
            asyncio.run(self.crawler.run(resume_saved=self.resume_saved))
        except Exception as exc:
            self.log_signal.emit("error", f"Crawler worker crashed: {type(exc).__name__}: {exc}")
        finally:
            self.finished_signal.emit()


class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("Universal Website Image & Caption Crawler")
        self.resize(1360, 860)
        self.worker = None
        self.db = ImageDatabase(Path("Website_Archive/Database/images.db"))
        self.gallery_cards = 0

        root = QWidget()
        self.setCentralWidget(root)
        main_layout = QVBoxLayout(root)
        main_layout.setContentsMargins(18, 16, 18, 16)
        main_layout.setSpacing(12)

        # Input row
        controls = QHBoxLayout()
        self.url_input = QLineEdit()
        self.url_input.setPlaceholderText("https://example.com — Enter a public website URL to crawl")
        self.folder_input = QLineEdit("Website_Archive")
        browse_btn = QPushButton("Browse Folder")
        browse_btn.clicked.connect(self._choose_folder)

        self.start_btn = QPushButton("Start Crawling")
        self.start_btn.setObjectName("primaryBtn")
        self.start_btn.clicked.connect(self._start_crawl)
        self.pause_btn = QPushButton("Pause")
        self.pause_btn.clicked.connect(self._pause_crawl)
        self.resume_btn = QPushButton("Resume")
        self.resume_btn.clicked.connect(self._resume_crawl)
        self.stop_btn = QPushButton("Stop")
        self.stop_btn.setObjectName("dangerBtn")
        self.stop_btn.clicked.connect(self._stop_crawl)

        controls.addWidget(self.url_input, 4)
        controls.addWidget(self.folder_input, 2)
        controls.addWidget(browse_btn)
        controls.addWidget(self.start_btn)
        controls.addWidget(self.pause_btn)
        controls.addWidget(self.resume_btn)
        controls.addWidget(self.stop_btn)
        main_layout.addLayout(controls)

        # Progress & stats row
        self.progress_bar = QProgressBar()
        self.progress_bar.setRange(0, 100)
        main_layout.addWidget(self.progress_bar)

        stats_row = QHBoxLayout()
        self.lbl_discovered = QLabel("Discovered pages: 0")
        self.lbl_processed = QLabel("Processed pages: 0")
        self.lbl_downloaded = QLabel("Downloaded images: 0")
        self.lbl_failed = QLabel("Failed downloads: 0")
        for lbl in (self.lbl_discovered, self.lbl_processed, self.lbl_downloaded, self.lbl_failed):
            stats_row.addWidget(lbl)
        stats_row.addStretch()
        export_btn = QPushButton("Export Excel (.xlsx)")
        export_btn.clicked.connect(self._export_excel)
        stats_row.addWidget(export_btn)
        main_layout.addLayout(stats_row)

        # Tabs
        self.tabs = QTabWidget()
        main_layout.addWidget(self.tabs, 1)

        # Tab 1: Live Activity Logs
        self.log_box = QPlainTextEdit()
        self.log_box.setReadOnly(True)
        self.tabs.addTab(self.log_box, "Live Activity Logs")

        # Tab 2: Image Gallery
        gallery_container = QWidget()
        self.gallery_grid = QGridLayout(gallery_container)
        self.gallery_grid.setSpacing(12)
        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setWidget(gallery_container)
        self.tabs.addTab(scroll, "Image Gallery")

        # Tab 3: Searchable Database
        db_tab = QWidget()
        db_layout = QVBoxLayout(db_tab)
        search_row = QHBoxLayout()
        self.search_input = QLineEdit()
        self.search_input.setPlaceholderText("Search Arabic or English captions, titles, filenames, tags...")
        self.search_input.textChanged.connect(self._refresh_table)
        self.category_filter = QComboBox()
        self.category_filter.addItem("All categories")
        self.category_filter.currentTextChanged.connect(self._refresh_table)
        search_row.addWidget(self.search_input, 3)
        search_row.addWidget(self.category_filter, 1)
        self.table = QTableWidget(0, 7)
        self.table.setHorizontalHeaderLabels(
            ["ID", "Filename", "Caption", "Page Title", "Website", "Method", "Confidence"]
        )
        db_layout.addLayout(search_row)
        db_layout.addWidget(self.table)
        self.tabs.addTab(db_tab, "Searchable Database")

        # Tab 4: Settings
        settings_tab = QWidget()
        sg = QGridLayout(settings_tab)
        self.spin_depth = QSpinBox(); self.spin_depth.setRange(0, 10); self.spin_depth.setValue(3)
        self.spin_pages = QSpinBox(); self.spin_pages.setRange(1, 5000); self.spin_pages.setValue(100)
        self.spin_min_w = QSpinBox(); self.spin_min_w.setRange(0, 4000); self.spin_min_w.setValue(160)
        self.spin_min_h = QSpinBox(); self.spin_min_h.setRange(0, 4000); self.spin_min_h.setValue(120)
        self.spin_max_image_mb = QSpinBox(); self.spin_max_image_mb.setRange(1, 20480); self.spin_max_image_mb.setValue(512); self.spin_max_image_mb.setSuffix(" MB")
        self.chk_robots = QCheckBox("Respect robots.txt"); self.chk_robots.setChecked(True)
        self.chk_adult_block = QCheckBox("Block adult-content websites (always enabled)"); self.chk_adult_block.setChecked(True); self.chk_adult_block.setEnabled(False)
        self.chk_playwright = QCheckBox("Enable Playwright JS rendering"); self.chk_playwright.setChecked(False)
        self.chk_icons = QCheckBox("Include icons and logos"); self.chk_icons.setChecked(False)
        sg.addWidget(QLabel("Max crawl depth:"), 0, 0); sg.addWidget(self.spin_depth, 0, 1)
        sg.addWidget(QLabel("Max pages:"), 1, 0); sg.addWidget(self.spin_pages, 1, 1)
        sg.addWidget(QLabel("Min image width (px):"), 2, 0); sg.addWidget(self.spin_min_w, 2, 1)
        sg.addWidget(QLabel("Min image height (px):"), 3, 0); sg.addWidget(self.spin_min_h, 3, 1)
        sg.addWidget(QLabel("Maximum original image file size:"), 4, 0); sg.addWidget(self.spin_max_image_mb, 4, 1)
        sg.addWidget(QLabel("Images are saved in original bytes; this is a download-size limit, not resizing."), 5, 0, 1, 2)
        sg.addWidget(self.chk_robots, 6, 0, 1, 2)
        sg.addWidget(self.chk_playwright, 7, 0, 1, 2)
        sg.addWidget(self.chk_icons, 8, 0, 1, 2)
        sg.addWidget(self.chk_adult_block, 9, 0, 1, 2)
        sg.setRowStretch(10, 1)
        self.tabs.addTab(settings_tab, "Crawler Settings")

        self._refresh_table()

    def _choose_folder(self) -> None:
        folder = QFileDialog.getExistingDirectory(self, "Select Output Folder")
        if folder:
            self.folder_input.setText(folder)

    def _build_config(self) -> CrawlConfig:
        return CrawlConfig(
            start_url=self.url_input.text().strip(),
            output_dir=self.folder_input.text().strip() or "Website_Archive",
            max_depth=self.spin_depth.value(),
            max_pages=self.spin_pages.value(),
            min_width=self.spin_min_w.value(),
            min_height=self.spin_min_h.value(),
            respect_robots=self.chk_robots.isChecked(),
            use_playwright=self.chk_playwright.isChecked(),
            include_icons_and_logos=self.chk_icons.isChecked(),
            max_image_bytes=self.spin_max_image_mb.value() * 1024 * 1024,
        )

    def _launch_worker(self, cfg: CrawlConfig, resume_saved: bool) -> None:
        self.db = ImageDatabase(Path(cfg.output_dir) / "Database" / "images.db")
        self.start_btn.setEnabled(False)
        action = "Resuming saved crawl" if resume_saved else "Starting new crawl"
        self.log_box.appendPlainText(f"[INFO] {action}: {cfg.start_url}")
        self.worker = CrawlWorker(cfg, resume_saved=resume_saved)
        self.worker.log_signal.connect(self._append_log)
        self.worker.progress_signal.connect(self._update_stats)
        self.worker.image_signal.connect(self._add_gallery_card)
        self.worker.finished_signal.connect(self._on_crawl_finished)
        self.worker.start()

    def _start_crawl(self) -> None:
        cfg = self._build_config()
        if not cfg.start_url:
            self.log_box.appendPlainText("[ERROR] Please enter a website URL before clicking Start.")
            return
        self._launch_worker(cfg, resume_saved=False)

    def _on_crawl_finished(self) -> None:
        self.start_btn.setEnabled(True)
        self._refresh_table()

    def _pause_crawl(self) -> None:
        if self.worker:
            self.worker.crawler.pause()

    def _resume_crawl(self) -> None:
        if self.worker and self.worker.isRunning():
            self.worker.crawler.resume()
            return
        cfg = self._build_config()
        if not cfg.start_url:
            self.log_box.appendPlainText("[ERROR] Enter the same starting URL, then choose Resume to continue a saved crawl.")
            return
        self._launch_worker(cfg, resume_saved=True)

    def _stop_crawl(self) -> None:
        if self.worker:
            self.worker.crawler.stop()

    def _append_log(self, level: str, msg: str) -> None:
        self.log_box.appendPlainText(f"[{level.upper()}] {msg}")

    def _update_stats(self, stats: Dict) -> None:
        disc = max(1, stats.get("discovered", 1))
        proc = stats.get("processed", 0)
        self.progress_bar.setValue(min(100, int((proc / disc) * 100)))
        self.lbl_discovered.setText(f"Discovered pages: {stats.get('discovered', 0)}")
        self.lbl_processed.setText(f"Processed pages: {proc}")
        self.lbl_downloaded.setText(f"Downloaded images: {stats.get('downloaded', 0)}")
        self.lbl_failed.setText(f"Failed downloads: {stats.get('failed', 0)}")

    def _add_gallery_card(self, rec: Dict) -> None:
        card = QWidget()
        card.setStyleSheet("background:#131c31; border:1px solid #26334d; border-radius:6px; padding:8px;")
        layout = QVBoxLayout(card)
        img_lbl = QLabel()
        full_path = Path(self.folder_input.text().strip() or "Website_Archive") / rec["local_file_path"]
        if full_path.exists():
            pix = QPixmap(str(full_path)).scaled(240, 160, Qt.KeepAspectRatio, Qt.SmoothTransformation)
            img_lbl.setPixmap(pix)
        layout.addWidget(img_lbl)
        layout.addWidget(QLabel(rec["local_filename"]))
        cap = QLabel(rec["caption"][:90])
        cap.setWordWrap(True)
        layout.addWidget(cap)
        row, col = divmod(self.gallery_cards, 4)
        self.gallery_grid.addWidget(card, row, col)
        self.gallery_cards += 1

    def _refresh_table(self) -> None:
        if hasattr(self, "category_filter"):
            selected = self.category_filter.currentText()
            category = "" if selected == "All categories" else selected
            current = self.category_filter.currentText()
            categories = ["All categories"] + self.db.list_categories()
            if [self.category_filter.itemText(i) for i in range(self.category_filter.count())] != categories:
                self.category_filter.blockSignals(True)
                self.category_filter.clear()
                self.category_filter.addItems(categories)
                self.category_filter.setCurrentText(current if current in categories else "All categories")
                self.category_filter.blockSignals(False)
            rows = self.db.search_images(self.search_input.text(), category=category)
        else:
            rows = self.db.search_images(self.search_input.text())
        self.table.setRowCount(len(rows))
        for i, r in enumerate(rows):
            for col, key in enumerate(
                ("id", "local_filename", "caption", "page_title", "source_domain", "extraction_method", "confidence_level")
            ):
                self.table.setItem(i, col, QTableWidgetItem(str(r.get(key, ""))))

    def _export_excel(self) -> None:
        out = Path(self.folder_input.text().strip() or "Website_Archive") / "Exports" / "images_index.xlsx"
        export_excel(self.db.get_export_rows(), out)
        self._append_log("info", f"Exported Excel index to {out}")
