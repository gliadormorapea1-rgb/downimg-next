"""Shared configuration dataclasses and constants."""
from dataclasses import dataclass, field
from typing import List

DESCRIPTION_NOT_AVAILABLE = "Description not available."
DEFAULT_ALLOWED_FORMATS = ["jpg", "jpeg", "png", "webp", "gif", "avif", "svg"]


@dataclass
class CrawlConfig:
    start_url: str
    output_dir: str = "Website_Archive"
    max_depth: int = 3
    max_pages: int = 100
    concurrency: int = 4
    delay_seconds: float = 0.5
    respect_robots: bool = True
    use_playwright: bool = True
    min_width: int = 160
    min_height: int = 120
    min_file_size_bytes: int = 2048
    allowed_formats: List[str] = field(default_factory=lambda: list(DEFAULT_ALLOWED_FORMATS))
    include_icons_and_logos: bool = False
    request_timeout_seconds: int = 20
    # Keep original response bytes; allow large full-resolution originals.
    max_image_bytes: int = 100 * 1024 * 1024
    max_scrolls: int = 5
    scroll_pause_ms: int = 700
