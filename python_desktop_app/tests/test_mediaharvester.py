from pathlib import Path
from threading import Event
from mediaharvester.db import Store
from mediaharvester.scanner import classify_url, is_video_page, _extract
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

    def fake_download(url, kind, root, progress=None, referer=None, max_bytes=None, video_quality="best"):
        assert referer == item["page"]
        assert max_bytes == 512 * 1024 * 1024
        assert video_quality == "best"
        downloaded.set()
        return root / "Images" / "original.jpg", "sha256", 123

    def fake_scan(url, kinds, max_pages, depth, sitemap, progress=None,
                  render_js=True, scroll_steps=8, on_discovered=None, respect_robots=True):
        assert respect_robots is False
        on_discovered(item)
        assert downloaded.wait(3), "download did not begin while scanning"
        return [item]

    monkeypatch.setattr(worker_module, "download_file", fake_download)
    monkeypatch.setattr(worker_module, "scan_site", fake_scan)
    monkeypatch.setattr(worker_module, "register_image", lambda *args, **kwargs: None)

    worker = CrawlWorker(["https://example.test/gallery"], {"image"}, tmp_path, respect_robots=False)
    worker.run()
    assert downloaded.is_set()
    assert worker.store.counts().get("done") == 1


def test_hls_and_dash_manifests_are_sent_to_video_downloader(monkeypatch, tmp_path):
    from mediaharvester import downloader

    calls = []
    expected = (tmp_path / "Videos" / "assembled.mkv", "digest", 123456)

    monkeypatch.setattr(downloader, "validate_public_url", lambda url: True)
    monkeypatch.setattr(
        downloader, "download_video_page",
        lambda url, root, progress=None, video_quality="best": calls.append((url, root, video_quality)) or expected,
    )

    result = downloader.download_file(
        "https://cdn.example.test/master.m3u8?token=abc",
        "video",
        tmp_path,
    )

    assert result == expected
    assert calls == [("https://cdn.example.test/master.m3u8?token=abc", tmp_path, "best")]
    assert downloader.is_stream_manifest_url("https://cdn.example.test/stream.mpd")
    assert not downloader.is_stream_manifest_url("https://cdn.example.test/movie.mp4")

 
def test_video_quality_option_selects_combined_stream_when_compatible(monkeypatch, tmp_path):
    import sys
    from types import SimpleNamespace
    from mediaharvester import downloader

    captured = {}
    class FakeYDL:
        def __init__(self, options):
            captured.update(options)
        def __enter__(self): return self
        def __exit__(self, *args): return False
        def extract_info(self, url, download=True):
            path = tmp_path / "Videos" / "sample.mp4"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"video")
            return {"id": "sample", "filepath": str(path)}
        def prepare_filename(self, info): return info["filepath"]

    monkeypatch.setitem(sys.modules, "yt_dlp", SimpleNamespace(YoutubeDL=FakeYDL))
    monkeypatch.setattr(downloader, "validate_public_url", lambda url: True)
    monkeypatch.setattr(downloader.shutil, "which", lambda name: "/usr/bin/ffmpeg")
    downloader.download_video_page("https://example.test/video", tmp_path, video_quality="compatible")
    assert captured["format"] == "best"


def test_video_quality_best_uses_separate_streams_only_with_ffmpeg(monkeypatch, tmp_path):
    import sys
    from types import SimpleNamespace
    from mediaharvester import downloader

    captured = {}
    class FakeYDL:
        def __init__(self, options): captured.update(options)
        def __enter__(self): return self
        def __exit__(self, *args): return False
        def extract_info(self, url, download=True):
            path = tmp_path / "Videos" / "sample.mkv"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"video")
            return {"id": "sample", "filepath": str(path)}
        def prepare_filename(self, info): return info["filepath"]

    monkeypatch.setitem(sys.modules, "yt_dlp", SimpleNamespace(YoutubeDL=FakeYDL))
    monkeypatch.setattr(downloader, "validate_public_url", lambda url: True)
    monkeypatch.setattr(downloader.shutil, "which", lambda name: "/usr/bin/ffmpeg")
    downloader.download_video_page("https://example.test/video", tmp_path, video_quality="best")
    assert captured["format"] == "bestvideo*+bestaudio/best"
    assert captured["merge_output_format"] == "mkv"


def test_adult_site_domains_are_blocked_in_mediaharvester():
    from utils.site_policy import is_blocked_site
    assert is_blocked_site("https://www.xvideos.com/")
    assert is_blocked_site("https://subdomain.adult.example/path")
    assert not is_blocked_site("https://example.org/gallery")


def test_scanner_rejects_adult_site_before_network_access():
    import pytest
    from mediaharvester.scanner import scan_site
    with pytest.raises(ValueError, match="المحتوى الإباحي"):
        scan_site("https://www.xvideos.com/", {"image"}, render_js=False)


def test_adult_domain_blocklist_hosts_format_parser():
    from utils.site_policy import _parse_blocklist
    parsed = _parse_blocklist("0.0.0.0 blocked.example\n127.0.0.1 sub.blocked.example\n# comment\n")
    assert parsed == {"blocked.example", "sub.blocked.example"}
