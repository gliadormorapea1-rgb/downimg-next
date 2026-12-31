from __future__ import annotations
from pathlib import Path
from PySide6.QtCore import QObject, Signal
from .scanner import scan_site, is_video_page
from .db import Store
from .downloader import download_file, download_video_page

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
    def run(self):
        try:
            self.store.reset_interrupted()
            discovered={}; pdfs=[]
            if self.selected_items is not None:
                pdfs=self.selected_items
                self.store.enqueue_selected(pdfs)
                download_urls=[x["url"] for x in pdfs]
                self.log.emit(f"تم تجهيز {len(pdfs)} ملف PDF اخترتها للتنزيل.")
            else:
                for index,url in enumerate(self.urls,1):
                    if self.stop_requested: break
                    self.log.emit(f"[{index}/{len(self.urls)}] فحص: {url}")
                    items=scan_site(url,self.kinds,self.max_pages,self.depth,self.sitemap,
                        progress=lambda p,n,u:self.progress.emit(p,n),render_js=self.render_js,scroll_steps=self.scroll_steps)
                    for item in items: discovered.setdefault(item["url"],item)
                    self.log.emit(f"تم حصر {len(items)} رابطًا في الموقع.")
                pdfs=[x for x in discovered.values() if x["kind"]=="pdf"]
                other_items=[x for x in discovered.values() if x["kind"]!="pdf"]
                self.store.add_many(other_items)
                self.pdf_candidates.emit(pdfs)
                expected={u:v for u,v in discovered.items() if v["kind"]=="image"}
                self.log.emit(f"الحصر: {len(expected)} صورة، و{len(pdfs)} ملف PDF للمراجعة، و{len(discovered)} ملفًا إجمالًا.")
                download_urls=[x["url"] for x in other_items]
            while not self.stop_requested:
                job=self.store.next_job(download_urls)
                if not job: break
                name=job["url"].rsplit("/",1)[-1] or job["url"]
                try:
                    if job["kind"]=="video" and is_video_page(job["url"]):
                        def hook(data):
                            if data.get("status")=="downloading":
                                done=int(data.get("downloaded_bytes") or 0)
                                total=data.get("total_bytes") or data.get("total_bytes_estimate") or 0
                                self.download_progress.emit(done,int(total),name)
                        path,digest,size=download_video_page(job["url"],self.output,hook)
                    else:
                        path,digest,size=download_file(job["url"],job["kind"],self.output,
                            progress=lambda done,total:self.download_progress.emit(done,int(total or 0),name))
                    self.store.finish(job["id"],path,digest,size)
                    self.download_progress.emit(size,size,path.name)
                    self.log.emit(f"اكتمل: {path.name} ({size:,} bytes)")
                except Exception as exc:
                    self.store.fail(job["id"],exc); self.log.emit(f"فشل: {job['url']} — {exc}")
            if self.selected_items is None:
                expected={u:v for u,v in discovered.items() if v["kind"]=="image"}
                statuses=self.store.statuses_for_urls(discovered.keys())
                image_rows=[statuses[u]["status"] for u in expected if u in statuses]
                done=image_rows.count("done"); failed=image_rows.count("failed")
                pending=sum(s in ("queued","retry","downloading") for s in image_rows)
                self.log.emit(f"مراجعة الصور: {done}/{len(expected)} مكتملة؛ فشل {failed}؛ متبقي {pending}.")
                self.log.emit("اكتمل تنزيل كل الصور المكتشفة." if done==len(expected) and not failed and not pending else "التنزيل غير مكتمل؛ راجع سجل المكتبة أو أعد المحاولة.")
            else:
                statuses=self.store.statuses_for_urls(download_urls)
                done=sum(1 for u in download_urls if u in statuses and statuses[u]["status"]=="done")
                self.log.emit(f"نتيجة اختيار PDF: {done}/{len(download_urls)} مكتمل.")
            self.log.emit("حالة قاعدة البيانات: "+str(self.store.counts()))
        except Exception as exc: self.log.emit(f"خطأ عام: {type(exc).__name__}: {exc}")
        finally: self.finished.emit()
