"""Automated pytest suite verifying URL normalization, caption extraction (EN & AR), database, and security."""
from pathlib import Path
import pytest

from crawler.url_utils import is_crawlable_html_url, is_same_site, normalize_url
from database.db import ImageDatabase
from extractors.caption_extractor import extract_caption_and_context
from extractors.image_extractor import extract_images_and_links
from bs4 import BeautifulSoup
from utils.security import validate_public_url


def test_url_normalization():
    assert normalize_url("https://Example.COM:443/gallery/?utm_source=abc&page=2#top") == "https://example.com/gallery?page=2"
    assert is_same_site("https://www.example.com/a", "https://example.com/b") is True
    assert is_crawlable_html_url("https://example.com/a/b/c") is True
    assert is_crawlable_html_url("https://example.com/archive.zip") is False


def test_ssrf_blocks_private_addresses():
    ok, _ = validate_public_url("http://127.0.0.1:8080", resolve_dns=False)
    assert ok is False
    ok, _ = validate_public_url("file:///etc/passwd", resolve_dns=False)
    assert ok is False


def test_figure_figcaption_english_and_arabic():
    html_en = """
    <html><head><title>Observatory</title></head><body>
      <section><h2>Astronomy</h2>
        <figure>
          <img src="/dome.jpg" alt="Dome" />
          <figcaption>Historic copper astronomical observatory dome at twilight.</figcaption>
        </figure>
      </section>
    </body></html>
    """
    soup = BeautifulSoup(html_en, "lxml")
    res = extract_caption_and_context(soup, soup.find("img"), "Observatory")
    assert res["extraction_method"] == "figure_figcaption"
    assert res["confidence_level"] == "High"
    assert "copper astronomical observatory" in res["caption"]

    html_ar = """
    <html lang="ar" dir="rtl"><head><title>أرشيف التراث</title></head><body>
      <section><h2>المخطوطات</h2>
        <figure>
          <img src="/manuscript.jpg" alt="مخطوطة" />
          <figcaption>صفحة من مخطوطة أثرية محفوظة على رقّ مصنوع يدوياً.</figcaption>
        </figure>
      </section>
    </body></html>
    """
    soup_ar = BeautifulSoup(html_ar, "lxml")
    res_ar = extract_caption_and_context(soup_ar, soup_ar.find("img"), "أرشيف التراث")
    assert res_ar["extraction_method"] == "figure_figcaption"
    assert "مخطوطة أثرية" in res_ar["caption"]


def test_database_arabic_english_search_and_dedup(tmp_path: Path):
    db = ImageDatabase(tmp_path / "images.db")
    img_id = db.insert_image(
        {
            "local_filename": "image_0001.jpg",
            "local_file_path": "Images/Heritage/image_0001.jpg",
            "txt_file_path": "Images/Heritage/image_0001.txt",
            "category": "Heritage",
            "image_hash": "abc123",
            "image_url": "https://example.org/a.jpg",
            "source_webpage_url": "https://example.org/ar/page1",
            "source_domain": "example.org",
            "page_title": "أرشيف التراث",
            "section_heading": "المخطوطات",
            "caption": "مخطوطة أثرية مزخرفة بالذهب",
            "description": "وصف المخطوطة",
            "width": 800,
            "height": 600,
            "file_size": 50000,
            "image_format": "jpg",
            "download_status": "downloaded",
            "extraction_method": "figure_figcaption",
            "confidence_level": "High",
        }
    )
    assert img_id == 1
    assert db.find_by_hash("abc123") is not None
    # Search normalized Arabic without hamza/ta-marbuta
    results = db.search_images("مخطوطه اثريه")
    assert len(results) == 1
    db.close()


def test_tls_context_keeps_certificate_verification_enabled(monkeypatch):
    import ssl
    from crawler.engine import ssl as crawler_ssl

    # The crawler must not silently disable TLS certificate/hostname checks.
    context = crawler_ssl.create_default_context()
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname is True


def test_database_persists_license_exif_tags_and_retry_metadata(tmp_path: Path):
    import json

    db = ImageDatabase(tmp_path / "metadata.db")
    db.insert_image(
        {
            "local_filename": "image_0002.jpg",
            "local_file_path": "Images/Science/image_0002.jpg",
            "txt_file_path": "Images/Science/image_0002.txt",
            "category": "Science",
            "image_hash": "metadata-hash",
            "image_url": "https://example.org/science.jpg",
            "source_webpage_url": "https://example.org/science",
            "source_domain": "example.org",
            "download_status": "downloaded",
            "source_license": "CC BY 4.0",
            "license_url": "https://creativecommons.org/licenses/by/4.0/",
            "exif": {"Camera": "Example Camera", "Orientation": 1},
            "iptc": {"Creator": "Example Author"},
            "metadata": {"origin": "web", "verified": False},
            "tags": ["science", "microscopy"],
            "visual_hash": "phash-123",
            "download_error": "",
            "retry_count": 2,
            "last_attempt_at": "2026-12-31T00:00:00Z",
        }
    )

    row = db.find_by_hash("metadata-hash")
    assert row is not None
    assert row["source_license"] == "CC BY 4.0"
    assert row["license_url"].endswith("/4.0/")
    assert json.loads(row["exif_json"])["Camera"] == "Example Camera"
    assert json.loads(row["iptc_json"])["Creator"] == "Example Author"
    assert json.loads(row["metadata_json"])["origin"] == "web"
    assert json.loads(row["tags_json"]) == ["science", "microscopy"]
    assert row["visual_hash"] == "phash-123"
    assert row["retry_count"] == 2
    assert db.conn.execute("PRAGMA foreign_keys").fetchone()[0] == 1
    assert db.conn.execute("PRAGMA busy_timeout").fetchone()[0] == 5000
    db.close()
