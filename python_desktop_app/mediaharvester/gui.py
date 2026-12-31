from __future__ import annotations
from pathlib import Path
from PySide6.QtCore import QThread
from PySide6.QtWidgets import (QApplication,QMainWindow,QWidget,QVBoxLayout,QHBoxLayout,QTextEdit,QPushButton,
    QCheckBox,QListWidget,QLabel,QFileDialog,QMessageBox,QSpinBox,QGroupBox,QTableWidget,QTableWidgetItem,
    QTabWidget,QHeaderView,QProgressBar)
from .worker import CrawlWorker
from .db import Store

class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__(); self.setWindowTitle("MediaHarvester — Images, PDFs & Videos"); self.resize(1080,760)
        self.output=Path.home()/"Downloads"/"MediaHarvester"; self.thread=None; self.worker=None
        tabs=QTabWidget(); self.setCentralWidget(tabs); home=QWidget(); v=QVBoxLayout(home)
        v.addWidget(QLabel("أضف عدة مواقع — رابط واحد في كل سطر"))
        self.urls=QTextEdit(); self.urls.setPlaceholderText("https://example.com\nhttps://another-site.com"); self.urls.setMaximumHeight(110); v.addWidget(self.urls)
        group=QGroupBox("أنواع الملفات"); row=QHBoxLayout(group)
        self.images=QCheckBox("Images"); self.pdfs=QCheckBox("PDFs"); self.videos=QCheckBox("Videos"); self.images.setChecked(True)
        for box in (self.images,self.pdfs,self.videos): row.addWidget(box)
        v.addWidget(group)
        opts=QHBoxLayout(); self.pages=QSpinBox(); self.pages.setRange(1,5000); self.pages.setValue(100)
        self.depth=QSpinBox(); self.depth.setRange(0,10); self.depth.setValue(2)
        self.scrolls=QSpinBox(); self.scrolls.setRange(1,30); self.scrolls.setValue(8)
        self.sitemap=QCheckBox("فحص Sitemap"); self.sitemap.setChecked(True)
        self.js=QCheckBox("JavaScript والتحميل الكسول"); self.js.setChecked(True)
        for label,widget in (("حد الصفحات لكل موقع",self.pages),("عمق التصفح",self.depth),("تمريرات",self.scrolls),("",self.sitemap),("",self.js)):
            if label: opts.addWidget(QLabel(label))
            opts.addWidget(widget)
        v.addLayout(opts)
        folder=QHBoxLayout(); self.folder=QLabel(str(self.output)); choose=QPushButton("اختيار مجلد"); choose.clicked.connect(self.choose_folder)
        folder.addWidget(self.folder,1); folder.addWidget(choose); v.addLayout(folder)
        buttons=QHBoxLayout(); self.start=QPushButton("ابدأ"); self.start.clicked.connect(self.start_job)
        self.stop=QPushButton("إيقاف بعد الملف الحالي"); self.stop.setEnabled(False); self.stop.clicked.connect(self.stop_job)
        refresh=QPushButton("تحديث المكتبة"); refresh.clicked.connect(self.refresh_library)
        for b in (self.start,self.stop,refresh): buttons.addWidget(b)
        v.addLayout(buttons)
        pr=QHBoxLayout(); self.download_label=QLabel("تقدم التنزيل: في انتظار البدء"); self.download_bar=QProgressBar()
        self.download_bar.setRange(0,100); pr.addWidget(self.download_label); pr.addWidget(self.download_bar,1); v.addLayout(pr)
        self.log=QListWidget(); v.addWidget(self.log); tabs.addTab(home,"التنزيل")
        library=QWidget(); lv=QVBoxLayout(library); self.table=QTableWidget(0,6)
        self.table.setHorizontalHeaderLabels(["النوع","الحالة","الاسم/الرابط","الحجم","المحاولات","الخطأ"])
        self.table.horizontalHeader().setSectionResizeMode(2,QHeaderView.Stretch); lv.addWidget(self.table); tabs.addTab(library,"سجل المكتبة")
        self.refresh_library()
    def choose_folder(self):
        path=QFileDialog.getExistingDirectory(self,"مجلد الحفظ",str(self.output))
        if path: self.output=Path(path); self.folder.setText(path); self.refresh_library()
    def start_job(self):
        urls=[x.strip().rstrip(",;") for x in self.urls.toPlainText().splitlines() if x.strip()]
        kinds={k for box,k in ((self.images,"image"),(self.pdfs,"pdf"),(self.videos,"video")) if box.isChecked()}
        invalid=[u for u in urls if not u.startswith(("http://","https://"))]
        if not urls or invalid or not kinds:
            QMessageBox.warning(self,"تنبيه",("روابط غير صحيحة: "+", ".join(invalid[:3])) if invalid else "أدخل رابطًا واحدًا على الأقل واختر نوع ملفات."); return
        self.start.setEnabled(False); self.stop.setEnabled(True); self.log.clear()
        self.thread=QThread(self); self.worker=CrawlWorker(urls,kinds,self.output,self.pages.value(),self.depth.value(),
            self.sitemap.isChecked(),self.js.isChecked(),self.scrolls.value()); self.worker.moveToThread(self.thread)
        self.thread.started.connect(self.worker.run); self.worker.log.connect(self.log.addItem)
        self.worker.progress.connect(self.update_scan_progress)
        self.worker.download_progress.connect(self.update_download_progress)
        self.worker.finished.connect(self.thread.quit); self.worker.finished.connect(self.finish_job)
        self.thread.finished.connect(self.thread.deleteLater); self.thread.start()
    def update_scan_progress(self, pages, found):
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
        self.download_label.setText("انتهت المهمة"); self.refresh_library(); self.worker=None; self.thread=None
    def refresh_library(self):
        store=Store(self.output/".mediaharvester"/"queue.sqlite3"); rows=store.rows(); self.table.setRowCount(len(rows))
        for i,item in enumerate(rows):
            values=[item["kind"],item["status"],item["output"] or item["url"],str(item["bytes"] or 0),str(item["attempts"]),item["error"] or ""]
            for j,value in enumerate(values): self.table.setItem(i,j,QTableWidgetItem(str(value)))
    def closeEvent(self,event):
        if self.worker: self.worker.stop()
        if self.thread and self.thread.isRunning():
            self.statusBar().showMessage("جارٍ إيقاف المهمة الحالية بأمان...")
            if not self.thread.wait(3000):
                QMessageBox.information(self, "المهمة تعمل", "انتظر انتهاء الفحص أو التنزيل الحالي قبل إغلاق النافذة.")
                event.ignore(); return
        event.accept()

def main():
    app=QApplication([]); window=MainWindow(); window.show(); app.exec()
