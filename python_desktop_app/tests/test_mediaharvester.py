from pathlib import Path
from threading import Event
from mediaharvester.db import Store
from mediaharvester.scanner import classify_url, is_video_page, is_stream_url, classify_content_type, _extract
from mediaharvester.downloader import _validate_download_payload
from mediaharvester.gui import parse_input_urls
from mediaharvester import worker as worker_module
from mediaharvester.worker import CrawlWorker

def test_media_url_classification():
    assert classify_url("https://example.test/a.jpg") == "image"
    assert classify_url("https://example.test/manual.pdf?download=1") == "pdf"
    assert classify_url("https://example.test/movie.mp4") == "video"
    assert classify_url("https://example.test/page") is None

def test_video_page_host_detection():
    assert is_video_page("https://www.youtube.com/watch?v=abc")
    assert is_video_page("https://vimeo.com/123")
    assert not is_video_page("https://example.test/video")

def test_extract_lazy_srcset_css_and_links():
    html = """<html><head><style>.hero{background:url('/img/bg.png')}</style></head>
    <body><img data-src='/img/a.jpg' srcset='/img/s.jpg 300w, /img/l.jpg 1200w'>
    <a href='/gallery'>Gallery</a><div style=\"background-image:url('/img/card.webp')\"></div></body></html>"""
    media, links = _extract(html, "https://example.test/start")
    assert "https://example.test/img/l.jpg" in media
    assert "https://example.test/img/bg.png" in media
    assert "https://example.test/img/card.webp" in media
    assert "https://example.test/gallery" in links

def test_persistent_queue_retries_and_completes(tmp_path: Path):
    store = Store(tmp_path / "queue.sqlite3")
    store.add_many([{"url":"https://example.test/file.pdf","kind":"pdf"}])
    job = store.next_job()
    assert job and job["attempts"] == 0
    store.fail(job["id"], "network failure")
    retry = store.next_job()
    assert retry and retry["attempts"] == 1
    store.finish(retry["id"], tmp_path / "file.pdf", "abc123", 42)
    assert store.counts()["done"] == 1

def test_pdf_selection_queue_only_downloads_selected_urls(tmp_path: Path):
    store = Store(tmp_path / "queue.sqlite3")
    pdf_a = {"url":"https://example.test/docs/a.pdf","kind":"pdf","page":"https://example.test/docs"}
    pdf_b = {"url":"https://example.test/docs/b.pdf","kind":"pdf","page":"https://example.test/docs"}
    image = {"url":"https://example.test/img/a.jpg","kind":"image","page":"https://example.test"}
    store.add_many([image])
    store.enqueue_selected([pdf_a, pdf_b])
    selected = store.next_job([pdf_b["url"]])
    assert selected and selected["url"] == pdf_b["url"]
    assert store.next_job([pdf_b["url"]]) is None
    assert store.next_job([image["url"]]) is not None

def test_selected_pdf_keeps_completed_file_from_duplicate_redownload(tmp_path: Path):
    store = Store(tmp_path / "queue.sqlite3")
    item = {"url":"https://example.test/docs/a.pdf","kind":"pdf"}
    store.enqueue_selected([item])
    job = store.next_job([item["url"]])
    store.finish(job["id"], tmp_path / "a.pdf", "hash", 10)
    store.enqueue_selected([item])
    assert store.next_job([item["url"]]) is None

def test_markdown_url_with_escaped_hostname_punctuation():
    urls, invalid = parse_input_urls(
        r"[Manual](https://www\\.scribd.com/document/669214155/Manual-of-Poultry-Diseases)"
    )
    assert not invalid
    assert urls == ["https://www.scribd.com/document/669214155/Manual-of-Poultry-Diseases"]

def test_markdown_link_uses_destination_not_link_label():
    urls, invalid = parse_input_urls(
        "[AAAP Manual | PDF](https://www.scribd.com/document/661001083/AAAP-Manual)"
    )
    assert not invalid
    assert urls == ["https://www.scribd.com/document/661001083/AAAP-Manual"]

def test_srcset_prefers_largest_image_variant():
    html = """<img src="/thumb/photo-320.jpg"
        srcset="/thumb/photo-320.jpg 320w, /large/photo-1600.jpg 1600w">"""
    media, _ = _extract(html, "https://example.test/gallery")
    assert media == ["https://example.test/large/photo-1600.jpg"]

def test_explicit_original_image_beats_thumbnail_srcset():
    html = """<img src="/thumb/photo-320.jpg"
        data-original="/full/photo.jpg"
        srcset="/thumb/photo-320.jpg 320w, /large/photo-1600.jpg 1600w">"""
    media, _ = _extract(html, "https://example.test/gallery")
    assert media == ["https://example.test/full/photo.jpg"]

def test_data_src_is_used_when_no_original_or_srcset_exists():
    html = """<img data-src="/lazy/photo.jpg">"""
    media, _ = _extract(html, "https://example.test/gallery")
    assert media == ["https://example.test/lazy/photo.jpg"]

def test_images_start_downloading_before_scan_finishes(monkeypatch, tmp_path: Path):
    downloaded = Event()
    item = {
        "url": "https://example.test/images/original.jpg",
        "kind": "image",
        "page": "https://example.test/gallery",
    }

    def fake_download(url, kind, root, progress=None, referer=None):
        assert referer == item["page"]
        downloaded.set()
        return root / "Images" / "original.jpg", "sha256", 123

    def fake_scan(url, kinds, max_pages, depth, sitemap, progress=None,
                  render_js=True, scroll_steps=8, on_discovered=None):
        on_discovered(item)
        assert downloaded.wait(3), "download did not begin while scanning"
        return [item]

    monkeypatch.setattr(worker_module, "download_file", fake_download)
    monkeypatch.setattr(worker_module, "scan_site", fake_scan)
    monkeypatch.setattr(worker_module, "register_image", lambda *args, **kwargs: None)

    worker = CrawlWorker(["https://example.test/gallery"], {"image"}, tmp_path)
    worker.run()
    assert downloaded.is_set()
    assert worker.store.counts().get("done") == 1


def test_mime_classifies_extensionless_pdf_image_and_stream():
    assert classify_content_type("application/pdf") == "pdf"
    assert classify_content_type("image/jpeg; charset=binary") == "image"
    assert classify_content_type("application/vnd.apple.mpegurl") == "video"
    assert is_stream_url("https://cdn.example.test/live/master.m3u8?token=x")
    assert is_stream_url("https://cdn.example.test/live/manifest.mpd")


def test_store_requeues_failed_asset_but_preserves_completed_asset(tmp_path: Path):
    store = Store(tmp_path / "queue.sqlite3")
    failed = {"url":"https://example.test/a.jpg","kind":"image"}
    done = {"url":"https://example.test/b.jpg","kind":"image"}
    store.add_many([failed, done])
    job = store.next_job([failed["url"]])
    store.fail(job["id"], "temporary error")
    job = store.next_job([done["url"]])
    store.finish(job["id"], tmp_path / "b.jpg", "hash", 1)
    store.add_many([failed, done])
    statuses = store.statuses_for_urls([failed["url"], done["url"]])
    assert statuses[failed["url"]]["status"] == "queued"
    assert statuses[done["url"]]["status"] == "done"


def test_payload_validation_rejects_html_disguised_as_pdf():
    import pytest
    with pytest.raises(ValueError, match="HTML|PDF"):
        _validate_download_payload("pdf", b"<!doctype html><html>login</html>", "application/pdf", "https://example.test/a.pdf")


def test_payload_validation_accepts_pdf_signature():
    _validate_download_payload("pdf", b"%PDF-1.7\nsample", "application/pdf", "https://example.test/a.pdf")


def test_payload_validation_rejects_html_disguised_as_image():
    import pytest
    with pytest.raises(ValueError, match="HTML|صورة"):
        _validate_download_payload("image", b"<html>blocked</html>", "image/jpeg", "https://example.test/a.jpg")
