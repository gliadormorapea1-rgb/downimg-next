from pathlib import Path
from mediaharvester.db import Store
from mediaharvester.scanner import classify_url, is_video_page, _extract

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
    assert "https://example.test/img/a.jpg" in media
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
