from __future__ import annotations
from pathlib import Path
import html
from urllib.parse import urlparse, unquote
import re
from PySide6.QtCore import QThread, Qt
from PySide6.QtWidgets import (QApplication,QMainWindow,QWidget,QVBoxLayout,QHBoxLayout,QTextEdit,QPushButton,
    QCheckBox,QListWidget,QLabel,QFileDialog,QMessageBox,QSpinBox,QGroupBox,QTableWidget,QTableWidgetItem,
    QTabWidget,QHeaderView,QProgressBar,QLineEdit,QComboBox)
from .worker import CrawlWorker, PdfExtractWorker, IndexExistingWorker
from .db import Store

def parse_input_urls(text: str) -> tuple[list[str], list[str]]:
    """Accept raw URLs and Markdown links, including escaped punctuation."""
    urls = []
    invalid = []
    for line in text.splitlines():
        value = html.unescape(line.strip()).replace("\u200b", "").replace("\ufeff", "")
        if not value.strip():
            continue
        markdown_links = re.findall(r"\]\((https?://[^)\s]+)", value)
        candidates = markdown_links or re.findall(r"https?://[^\s<>\"')\]]+", value)
        if not candidates:
            invalid.append(value.strip())
            continue
        for candidate in candidates:
            candidate = candidate.strip().strip("[]()<>").rstrip(".,;:!؟")
            candidate = re.sub(r"\\([./?#&=])", r"\1", candidate)
            scheme, marker, remainder = candidate.partition("://")
            if marker:
                authority, slash, tail = remainder.partition("/")
                authority = authority.replace("\\.", ".").replace("\\:", ":")
                candidate = scheme + marker + authority + (slash + tail if slash else "")
            parsed = urlparse(candidate)
            if parsed.scheme.lower() in ("http", "https") and parsed.hostname and "\\" not in parsed.hostname:
                urls.append(candidate)
            else:
                invalid.append(candidate)
    return list(dict.fromkeys(urls)), invalid


class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__(); self.setWindowTitle("MediaHarvester — Images, PDFs & Videos"); self.resize(1120,800)
        self.output=Path.home()/"Downloads"/"MediaHarvester"; self.index_source_root=self.output; self.thread=None; self.worker=None
        self.pdf_candidates=[]; self.pdf_download_mode=False
        tabs=QTabWidget(); self.setCentralWidget(tabs); home=QWidget(); v=QVBoxLayout(home)
        v.addWidget(QLabel("أضف عدة مواقع — رابط واحد في كل سطر"))
        self.urls=QTextEdit(); self.urls.setPlaceholderText("https://example.com\nhttps://another-site.com"); self.urls.setMaximumHeight(110); v.addWidget(self.urls)
        group=QGroupBox("أنواع الملفات"); row=QHBoxLayout(group)
        self.images=QCheckBox("Images"); self.pdfs=QCheckBox("PDFs"); self.videos=QCheckBox("Videos"); self.images.setChecked(False)
        for box in (self.images,self.pdfs,self.videos): row.addWidget(box)
        v.addWidget(group)
        opts=QHBoxLayout(); self.pages=QSpinBox(); self.pages.setRange(1,5000); self.pages.setValue(100)
        self.depth=QSpinBox(); self.depth.setRange(0,10); self.depth.setValue(2)
        self.scrolls=QSpinBox(); self.scrolls.setRange(1,30); self.scrolls.setValue(8)
        self.sitemap=QCheckBox("فحص Sitemap"); self.sitemap.setChecked(False)
        self.js=QCheckBox("JavaScript والتحميل الكسول"); self.js.setChecked(False)
        self.respect_robots=QCheckBox("احترام تعليمات robots.txt"); self.respect_robots.setChecked(True)
        self.adult_block=QCheckBox("حظر مواقع المحتوى الإباحي — إجباري"); self.adult_block.setChecked(True); self.adult_block.setEnabled(False)
        self.image_max_mb=QSpinBox(); self.image_max_mb.setRange(1,20480); self.image_max_mb.setValue(512); self.image_max_mb.setSuffix(" MB")
        self.video_quality=QComboBox(); self.video_quality.addItem("أعلى جودة متاحة (مع دمج الصوت)", "best"); self.video_quality.addItem("أفضل جودة متوافقة بدون دمج", "compatible")
        for label,widget in (("حد الصفحات لكل موقع",self.pages),("عمق التصفح",self.depth),("تمريرات",self.scrolls),("",self.sitemap),("",self.js),("",self.respect_robots),("",self.adult_block),("أقصى حجم للصورة",self.image_max_mb),("جودة الفيديو",self.video_quality)):
            if label: opts.addWidget(QLabel(label))
            opts.addWidget(widget)
        v.addLayout(opts)
        folder=QHBoxLayout(); self.folder=QLabel(str(self.output)); choose=QPushButton("اختيار مجلد"); choose.clicked.connect(self.choose_folder)
        folder.addWidget(self.folder,1); folder.addWidget(choose); v.addLayout(folder)
        buttons=QHBoxLayout(); self.start=QPushButton("ابدأ الفحص والتنزيل المباشر"); self.start.clicked.connect(self.start_job)
        self.stop=QPushButton("إيقاف بعد الملف الحالي"); self.stop.setEnabled(False); self.stop.clicked.connect(self.stop_job)
        refresh=QPushButton("تحديث المكتبة"); refresh.clicked.connect(self.refresh_library)
        for b in (self.start,self.stop,refresh): buttons.addWidget(b)
        v.addLayout(buttons)
        pr=QHBoxLayout(); self.download_label=QLabel("تقدم التنزيل: في انتظار البدء"); self.download_bar=QProgressBar()
        self.download_bar.setRange(0,100); pr.addWidget(self.download_label); pr.addWidget(self.download_bar,1); v.addLayout(pr)
        self.log=QListWidget(); self.log.clear(); v.addWidget(self.log); tabs.addTab(home,"الفحص والتنزيل")
        pdf_tab=QWidget(); pv=QVBoxLayout(pdf_tab)
        pv.addWidget(QLabel("ملفات PDF المكتشفة — ابحث بالاسم وحدد ما تريد تنزيله"))
        self.pdf_search=QLineEdit(); self.pdf_search.setPlaceholderText("اكتب جزءًا من اسم ملف PDF للبحث..."); self.pdf_search.textChanged.connect(self.filter_pdf_rows); pv.addWidget(self.pdf_search)
        pdf_buttons=QHBoxLayout(); self.pdf_select_all=QPushButton("تحديد كل النتائج الظاهرة"); self.pdf_select_all.clicked.connect(self.select_visible_pdfs)
        self.pdf_clear=QPushButton("إلغاء التحديد"); self.pdf_clear.clicked.connect(self.clear_pdf_selection)
        self.pdf_download=QPushButton("تنزيل الملفات المحددة (0)"); self.pdf_download.clicked.connect(self.download_selected_pdfs); self.pdf_download.setEnabled(False)
        for b in (self.pdf_select_all,self.pdf_clear,self.pdf_download): pdf_buttons.addWidget(b)
        pv.addLayout(pdf_buttons)
        self.pdf_table=QTableWidget(0,3); self.pdf_table.setHorizontalHeaderLabels(["اختيار","اسم ملف PDF","الموقع / الرابط"])
        self.pdf_table.horizontalHeader().setSectionResizeMode(1,QHeaderView.ResizeToContents); self.pdf_table.horizontalHeader().setSectionResizeMode(2,QHeaderView.Stretch)
        self.pdf_table.itemChanged.connect(self.update_pdf_selection_count); pv.addWidget(self.pdf_table)
        tabs.addTab(pdf_tab,"اختيار ملفات PDF")

        # PDF image extraction for AI dataset
        extract_tab=QWidget(); ev=QVBoxLayout(extract_tab)
        ev.addWidget(QLabel("استخرج الصور المضمنة داخل ملفات PDF واحفظها في مجموعة بيانات AI منظمة."))
        self.pdf_extract_list=QListWidget(); self.pdf_extract_list.setSelectionMode(QListWidget.ExtendedSelection)
        ev.addWidget(self.pdf_extract_list)
        extract_buttons=QHBoxLayout()
        self.pdf_add_files=QPushButton("اختيار ملفات PDF"); self.pdf_add_files.clicked.connect(self.choose_pdfs_for_extraction)
        self.pdf_clear_files=QPushButton("مسح القائمة"); self.pdf_clear_files.clicked.connect(self.pdf_extract_list.clear)
        self.pdf_extract_start=QPushButton("استخراج الصور إلى AI Dataset"); self.pdf_extract_start.clicked.connect(self.start_pdf_extraction)
        self.index_source_btn=QPushButton("اختيار مجلد المكتبة القديمة"); self.index_source_btn.clicked.connect(self.choose_index_source)
        self.index_existing_btn=QPushButton("فهرسة الملفات الموجودة دون إعادة تنزيل"); self.index_existing_btn.clicked.connect(self.index_existing_files)
        for b in (self.pdf_add_files,self.pdf_clear_files,self.pdf_extract_start,self.index_source_btn,self.index_existing_btn): extract_buttons.addWidget(b)
        ev.addLayout(extract_buttons)
        self.index_source_label=QLabel(f"مصدر الفهرسة: {self.index_source_root}")
        ev.addWidget(self.index_source_label)
        ev.addWidget(QLabel("المخرجات: AI_Dataset/images + metadata + manifest.jsonl"))
        tabs.addTab(extract_tab,"استخراج صور PDF لـ AI")
        library=QWidget(); lv=QVBoxLayout(library); self.table=QTableWidget(0,6)
        self.table.setHorizontalHeaderLabels(["النوع","الحالة","الاسم/الرابط","الحجم","المحاولات","الخطأ"])
        self.table.horizontalHeader().setSectionResizeMode(2,QHeaderView.Stretch); lv.addWidget(self.table); tabs.addTab(library,"سجل المكتبة")
        self.refresh_library()
    def choose_folder(self):
        path=QFileDialog.getExistingDirectory(self,"مجلد الحفظ",str(self.output))
        if path: self.output=Path(path); self.folder.setText(path); self.refresh_library()
    def start_job(self):
        urls, invalid = parse_input_urls(self.urls.toPlainText())
        kinds={k for box,k in ((self.images,"image"),(self.pdfs,"pdf"),(self.videos,"video")) if box.isChecked()}
        if not urls or invalid or not kinds:
            details = ("روابط غير صحيحة: "+", ".join(invalid[:3])) if invalid else "أدخل رابطًا واحدًا على الأقل واختر نوع ملفات."
            QMessageBox.warning(self,"تنبيه",details); return
        self.pdf_candidates=[]; self.pdf_table.setRowCount(0); self.pdf_search.clear(); self.pdf_download.setEnabled(False)
        ffmpeg_state = "متاح" if shutil.which("ffmpeg") else "غير متاح؛ سيُستخدم أفضل مسار فيديو+صوت مدمج"
        self.log.addItem(f"إعداد جودة الفيديو: {self.video_quality.currentText()} — FFmpeg: {ffmpeg_state}")
        self.start_worker(CrawlWorker(urls,kinds,self.output,self.pages.value(),self.depth.value(),
            self.sitemap.isChecked(),self.js.isChecked(),self.scrolls.value(),
            image_max_mb=self.image_max_mb.value(),video_quality=self.video_quality.currentData(),
            respect_robots=self.respect_robots.isChecked()),False)
    def start_worker(self,worker,pdf_mode):
        self.pdf_download_mode=pdf_mode; self.start.setEnabled(False); self.pdf_download.setEnabled(False)
        self.stop.setEnabled(True); self.log.addItem("بدأت المهمة...")
        self.thread=QThread(self); self.worker=worker; self.worker.moveToThread(self.thread)
        self.thread.started.connect(self.worker.run); self.worker.log.connect(self.log.addItem)
        self.worker.progress.connect(self.update_scan_progress); self.worker.download_progress.connect(self.update_download_progress)
        self.worker.pdf_candidates.connect(self.show_pdf_candidates)
        self.worker.finished.connect(self.thread.quit); self.worker.finished.connect(self.finish_job)
        self.thread.finished.connect(self.thread.deleteLater); self.thread.start()
    def show_pdf_candidates(self,items):
        self.pdf_candidates=list(items); self.pdf_table.setRowCount(len(items))
        self.pdf_table.blockSignals(True)
        for row,item in enumerate(items):
            name=unquote(Path(urlparse(item["url"]).path).name) or "PDF بدون اسم"
            check=QTableWidgetItem(); check.setFlags(Qt.ItemIsEnabled|Qt.ItemIsUserCheckable); check.setCheckState(Qt.Unchecked); check.setData(Qt.UserRole,item)
            self.pdf_table.setItem(row,0,check); self.pdf_table.setItem(row,1,QTableWidgetItem(name))
            self.pdf_table.setItem(row,2,QTableWidgetItem(item.get("page") or item["url"]))
        self.pdf_table.blockSignals(False); self.filter_pdf_rows(); self.update_pdf_selection_count()
        self.log.addItem(f"تم العثور على {len(items)} ملف PDF. راجع تبويب اختيار ملفات PDF قبل تنزيلها.")
    def filter_pdf_rows(self):
        term=self.pdf_search.text().strip().casefold()
        for row in range(self.pdf_table.rowCount()):
            name=self.pdf_table.item(row,1).text().casefold()
            url=self.pdf_table.item(row,2).text().casefold()
            self.pdf_table.setRowHidden(row,term not in name and term not in url)
    def select_visible_pdfs(self):
        self.pdf_table.blockSignals(True)
        for row in range(self.pdf_table.rowCount()):
            if not self.pdf_table.isRowHidden(row): self.pdf_table.item(row,0).setCheckState(Qt.Checked)
        self.pdf_table.blockSignals(False); self.update_pdf_selection_count()
    def clear_pdf_selection(self):
        self.pdf_table.blockSignals(True)
        for row in range(self.pdf_table.rowCount()): self.pdf_table.item(row,0).setCheckState(Qt.Unchecked)
        self.pdf_table.blockSignals(False); self.update_pdf_selection_count()
    def selected_pdf_items(self):
        return [self.pdf_table.item(row,0).data(Qt.UserRole) for row in range(self.pdf_table.rowCount())
                if self.pdf_table.item(row,0).checkState()==Qt.Checked]
    def update_pdf_selection_count(self,*_):
        count=len(self.selected_pdf_items()); self.pdf_download.setText(f"تنزيل الملفات المحددة ({count})")
        self.pdf_download.setEnabled(count>0 and self.thread is None)
    def download_selected_pdfs(self):
        selected=self.selected_pdf_items()
        if not selected: return
        self.start_worker(CrawlWorker([],{"pdf"},self.output,selected_items=selected),True)
    def choose_index_source(self):
        path=QFileDialog.getExistingDirectory(self,"اختيار مجلد المكتبة القديمة",str(self.index_source_root))
        if path:
            self.index_source_root=Path(path)
            self.index_source_label.setText(f"مصدر الفهرسة: {self.index_source_root}")

    def index_existing_files(self):
        if getattr(self,"index_existing_thread",None) and self.index_existing_thread.isRunning():
            return
        self.index_existing_btn.setEnabled(False)
        self.index_existing_thread=QThread(self)
        self.index_existing_worker=IndexExistingWorker(self.index_source_root,self.output/"AI_Dataset")
        self.index_existing_worker.moveToThread(self.index_existing_thread)
        self.index_existing_thread.started.connect(self.index_existing_worker.run)
        self.index_existing_worker.log.connect(self.log.addItem)
        self.index_existing_worker.finished.connect(self.index_existing_thread.quit)
        self.index_existing_worker.finished.connect(self.index_existing_worker.deleteLater)
        self.index_existing_thread.finished.connect(self.index_existing_thread.deleteLater)
        self.index_existing_thread.finished.connect(self.finish_existing_index)
        self.index_existing_thread.start()

    def finish_existing_index(self):
        self.index_existing_btn.setEnabled(True)
        self.index_existing_thread=None
        self.index_existing_worker=None
        self.log.addItem("انتهت فهرسة التنزيلات القديمة.")

    def choose_pdfs_for_extraction(self):
        paths,_=QFileDialog.getOpenFileNames(self,"اختيار ملفات PDF","","PDF files (*.pdf)")
        known={self.pdf_extract_list.item(i).text() for i in range(self.pdf_extract_list.count())}
        for path in paths:
            if path not in known: self.pdf_extract_list.addItem(path)

    def start_pdf_extraction(self):
        paths=[self.pdf_extract_list.item(i).text() for i in range(self.pdf_extract_list.count())]
        if not paths:
            QMessageBox.information(self,"اختيار ملفات","اختر ملف PDF واحدًا على الأقل.")
            return
        if getattr(self,"pdf_extract_thread",None) and self.pdf_extract_thread.isRunning():
            return
        self.pdf_extract_start.setEnabled(False)
        self.pdf_extract_thread=QThread(self)
        self.pdf_extract_worker=PdfExtractWorker(paths,self.output/"AI_Dataset")
        self.pdf_extract_worker.moveToThread(self.pdf_extract_thread)
        self.pdf_extract_thread.started.connect(self.pdf_extract_worker.run)
        self.pdf_extract_worker.log.connect(self.log.addItem)
        self.pdf_extract_worker.finished.connect(self.pdf_extract_thread.quit)
        self.pdf_extract_worker.finished.connect(self.pdf_extract_worker.deleteLater)
        self.pdf_extract_thread.finished.connect(self.pdf_extract_thread.deleteLater)
        self.pdf_extract_thread.finished.connect(self.finish_pdf_extraction)
        self.pdf_extract_thread.start()

    def finish_pdf_extraction(self):
        self.pdf_extract_start.setEnabled(True)
        self.pdf_extract_thread=None
        self.pdf_extract_worker=None
        self.log.addItem("انتهت مهمة استخراج صور PDF.")

    def update_scan_progress(self,pages,found):
        self.statusBar().showMessage(f"صفحات مفحوصة: {pages} — ملفات مكتشفة: {found}")
    def update_download_progress(self,done,total,name):
        if total>0:
            self.download_bar.setRange(0,100); self.download_bar.setValue(max(0,min(100,int(done*100/total))))
            self.download_label.setText(f"تنزيل: {name} — {done/1048576:.1f}/{total/1048576:.1f} MB")
        else:
            self.download_bar.setRange(0,0); self.download_label.setText(f"تنزيل: {name} — {done/1048576:.1f} MB (الحجم غير معروف)")
    def stop_job(self):
        if self.worker: self.worker.stop(); self.stop.setEnabled(False); self.log.addItem("سيتم الإيقاف بعد الملف الجاري.")
    def finish_job(self):
        self.start.setEnabled(True); self.stop.setEnabled(False); self.download_bar.setRange(0,100)
        self.download_label.setText("انتهت المهمة"); self.refresh_library()
        self.worker=None; self.thread=None; self.update_pdf_selection_count()
    def refresh_library(self):
        store=Store(self.output/".mediaharvester"/"queue.sqlite3"); rows=store.rows(); self.table.setRowCount(len(rows))
        for i,item in enumerate(rows):
            values=[item["kind"],item["status"],item["output"] or item["url"],str(item["bytes"] or 0),str(item["attempts"]),item["error"] or ""]
            for j,value in enumerate(values): self.table.setItem(i,j,QTableWidgetItem(str(value)))
    def closeEvent(self,event):
        if self.worker: self.worker.stop()
        active_threads=[getattr(self,"thread",None),
                        getattr(self,"pdf_extract_thread",None),
                        getattr(self,"index_existing_thread",None)]
        for active in active_threads:
            if active and active.isRunning():
                self.statusBar().showMessage("جارٍ إنهاء المهمة الحالية بأمان...")
                if not active.wait(3000):
                    QMessageBox.information(self,"المهمة تعمل","انتظر انتهاء الفحص أو استخراج الصور قبل إغلاق النافذة.")
                    event.ignore(); return
        event.accept()

def main():
    app=QApplication([]); window=MainWindow(); window.show(); app.exec()
