from __future__ import annotations
from pathlib import Path
from urllib.parse import urlparse
from queue import Queue
from threading import Thread
from PySide6.QtCore import QObject, Signal
from .scanner import scan_site, is_video_page, is_stream_url
from .db import Store
from .downloader import download_file, download_video_page
from utils.ai_dataset import register_image

class CrawlWorker(QObject):
    log=Signal(str); progress=Signal(int,int); download_progress=Signal(int,int,str)
    pdf_candidates=Signal(object); finished=Signal()
    def __init__(self, urls, kinds, output, max_pages=100, depth=2, sitemap=True,
                 render_js=True, scroll_steps=8, selected_items=None):
        super().__init__()
        self.urls=list(urls) if not isinstance(urls,str) else [urls]
        self.kinds=set(kinds); self.output=Path(output); self.max_pages=max_pages; self.depth=depth
        self.sitemap=sitemap; self.render_js=render_js; self.scroll_steps=scroll_steps
        self.selected_items=list(selected_items) if selected_items is not None else None
        self.stop_requested=False
        self.store=Store(self.output/".mediaharvester"/"queue.sqlite3")
    def stop(self): self.stop_requested=True
    def _download_one(self,job):
        name=job["url"].rsplit("/",1)[-1] or job["url"]
        try:
            if job["kind"]=="video" and (is_video_page(job["url"]) or is_stream_url(job["url"])):
                def hook(data):
                    if data.get("status")=="downloading":
                        done=int(data.get("downloaded_bytes") or 0)
                        total=data.get("total_bytes") or data.get("total_bytes_estimate") or 0
                        self.download_progress.emit(done,int(total),name)
                path,digest,size=download_video_page(job["url"],self.output,hook)
            else:
                path,digest,size=download_file(
                    job["url"],job["kind"],self.output,
                    progress=lambda done,total:self.download_progress.emit(done,int(total or 0),name),
                    referer=job.get("page")
                )
            self.store.finish(job["id"],path,digest,size)
            if job["kind"]=="image":
                register_image(path,self.output/"AI_Dataset",source_url=job["url"],
                               source_page=job.get("page") or "",source_type="mediaharvester")
            self.download_progress.emit(size,size,path.name)
            self.log.emit(f"اكتمل: {path.name} ({size:,} bytes)")
        except Exception as exc:
            self.store.fail(job["id"],exc)
            self.log.emit(f"فشل: {job['url']} — {exc}")

    def run(self):
        try:
            self.store.reset_interrupted()
            if self.selected_items is not None:
                pdfs=self.selected_items
                self.store.enqueue_selected(pdfs)
                download_urls=[x["url"] for x in pdfs]
                self.log.emit(f"تم تجهيز {len(pdfs)} ملف PDF اخترتها للتنزيل.")
                while not self.stop_requested:
                    job=self.store.next_job(download_urls)
                    if not job: break
                    self._download_one(job)
                statuses=self.store.statuses_for_urls(download_urls)
                done=sum(1 for u in download_urls if u in statuses and statuses[u]["status"]=="done")
                self.log.emit(f"نتيجة اختيار PDF: {done}/{len(download_urls)} مكتمل.")
            else:
                discovered={}
                download_queue=Queue()
                def consume_downloads():
                    while True:
                        item=download_queue.get()
                        if item is None:
                            download_queue.task_done()
                            break
                        try:
                            if self.stop_requested:
                                continue
                            self.store.add_many([item])
                            job=self.store.next_job([item["url"]])
                            while job and not self.stop_requested:
                                self._download_one(job)
                                job=self.store.next_job([item["url"]])
                        finally:
                            download_queue.task_done()
                consumer=Thread(target=consume_downloads,name="MediaHarvesterDownloader",daemon=True)
                consumer.start()
                def on_discovered(item):
                    discovered.setdefault(item["url"],item)
                    if item["kind"]!="pdf" and not self.stop_requested:
                        download_queue.put(item)
                        self.log.emit(f"اكتشاف {item['kind']} — بدأ إدراجه للتنزيل: {item['url']}")
                try:
                    for index,url in enumerate(self.urls,1):
                        if self.stop_requested: break
                        self.log.emit(f"[{index}/{len(self.urls)}] فحص: {url}")
                        items=scan_site(
                            url,self.kinds,self.max_pages,self.depth,self.sitemap,
                            progress=lambda p,n,u:self.progress.emit(p,n),
                            render_js=self.render_js,scroll_steps=self.scroll_steps,
                            on_discovered=on_discovered
                        )
                        for item in items: discovered.setdefault(item["url"],item)
                        self.log.emit(f"تم حصر {len(items)} رابطًا في الموقع.")
                        host=(urlparse(url).hostname or "").lower()
                        if host=="scribd.com" or host.endswith(".scribd.com"):
                            if not items:
                                self.log.emit("لم يعثر الفحص على ملفات عامة قابلة للتنزيل من Scribd. قد يكون المستند خلف تسجيل دخول أو اشتراك أو حماية؛ لن يحاول البرنامج تجاوز هذه القيود.")
                finally:
                    download_queue.put(None)
                    download_queue.join()
                    consumer.join()
                pdfs=[x for x in discovered.values() if x["kind"]=="pdf"]
                self.pdf_candidates.emit(pdfs)
                expected={u:v for u,v in discovered.items() if v["kind"]!="pdf"}
                self.log.emit(f"الحصر: {sum(1 for x in discovered.values() if x['kind']=='image')} صورة، و{sum(1 for x in discovered.values() if x['kind']=='video')} فيديو، و{len(pdfs)} ملف PDF للمراجعة.")
                statuses=self.store.statuses_for_urls(expected.keys())
                for kind in ("image","video"):
                    urls=[u for u,v in expected.items() if v["kind"]==kind]
                    rows=[statuses[u]["status"] for u in urls if u in statuses]
                    done=rows.count("done"); failed=rows.count("failed")
                    pending=sum(s in ("queued","retry","downloading") for s in rows)
                    label="الصور" if kind=="image" else "الفيديوهات"
                    self.log.emit(f"مراجعة {label}: {done}/{len(urls)} مكتمل؛ فشل نهائي {failed}؛ متبقي {pending}.")
                all_rows=[statuses[u]["status"] for u in expected if u in statuses]
                all_done=len(all_rows)==len(expected) and all(s=="done" for s in all_rows)
                if self.stop_requested:
                    self.log.emit("تم إيقاف المهمة بناءً على طلبك؛ العناصر التي لم يبدأ تنزيلها تُركت دون تنزيل.")
                else:
                    self.log.emit("اكتمل تنزيل كل الصور والفيديوهات المكتشفة." if all_done else "التنزيل غير مكتمل؛ راجع حالات العناصر الفاشلة أو أعد المحاولة.")
            self.log.emit("حالة قاعدة البيانات: "+str(self.store.counts()))
        except Exception as exc:
            self.log.emit(f"خطأ عام: {type(exc).__name__}: {exc}")
        finally:
            self.finished.emit()


class PdfExtractWorker(QObject):
    """Background PDF-to-dataset extraction; does not alter or delete source PDFs."""
    log = Signal(str)
    finished = Signal()

    def __init__(self, pdf_paths, dataset_root):
        super().__init__()
        self.pdf_paths = [Path(p) for p in pdf_paths]
        self.dataset_root = Path(dataset_root)

    def run(self):
        try:
            from .pdf_dataset import extract_pdf_images
            total_extracted = total_skipped = 0
            for pdf_path in self.pdf_paths:
                self.log.emit(f"بدء استخراج الصور من: {pdf_path.name}")
                result = extract_pdf_images(pdf_path, self.dataset_root, progress=self.log.emit)
                total_extracted += result["extracted"]
                total_skipped += result["skipped"]
                self.log.emit(
                    f"انتهى {pdf_path.name}: صور مضافة {result['extracted']}، "
                    f"عناصر متخطاة {result['skipped']}."
                )
            self.log.emit(
                f"اكتملت معالجة {len(self.pdf_paths)} PDF — "
                f"صور مستخرجة: {total_extracted}، متخطاة: {total_skipped}."
            )
            self.log.emit(f"ملف البيانات: {self.dataset_root / 'manifest.jsonl'}")
        except Exception as exc:
            self.log.emit(f"خطأ استخراج PDF: {type(exc).__name__}: {exc}")
        finally:
            self.finished.emit()


class IndexExistingWorker(QObject):
    """Prepare files already downloaded locally; never fetches them again."""
    log = Signal(str)
    finished = Signal()

    def __init__(self, source_root, dataset_root):
        super().__init__()
        self.source_root = Path(source_root)
        self.dataset_root = Path(dataset_root)

    def run(self):
        try:
            from utils.ai_dataset import register_image
            from .pdf_dataset import extract_pdf_images
            image_exts = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
            image_count = pdf_count = 0
            images_root = self.source_root / "Images"
            pdfs_root = self.source_root / "PDFs"
            if images_root.is_dir():
                for path in images_root.rglob("*"):
                    if path.is_file() and path.suffix.lower() in image_exts:
                        sidecar = path.with_suffix(".txt")
                        caption = sidecar.read_text(encoding="utf-8", errors="replace") if sidecar.exists() else ""
                        register_image(path, self.dataset_root, source_type="existing_local_library",
                                       extra={"caption": caption, "extraction_method": "existing_download"})
                        image_count += 1
            if pdfs_root.is_dir():
                for path in pdfs_root.rglob("*.pdf"):
                    result = extract_pdf_images(path, self.dataset_root, progress=self.log.emit)
                    pdf_count += result["extracted"]
            self.log.emit(
                f"فهرسة الملفات المحلية انتهت دون إعادة تنزيل: "
                f"{image_count} صورة موجودة + {pdf_count} صورة مستخرجة من ملفات PDF."
            )
            self.log.emit(f"ملف البيانات: {self.dataset_root / 'manifest.jsonl'}")
        except Exception as exc:
            self.log.emit(f"خطأ فهرسة الملفات الموجودة: {type(exc).__name__}: {exc}")
        finally:
            self.finished.emit()
