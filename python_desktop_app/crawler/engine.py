"""Async recursive website crawler with Playwright JS rendering, async robots.txt, and pause/resume."""
import asyncio
import json
import os
import ssl
import sys
import urllib.robotparser
from collections import deque
from pathlib import Path
from typing import Callable, Deque, Dict, Set, Tuple
from urllib.parse import urlparse, urljoin

import aiohttp

try:
    import truststore
except ImportError:  # Optional fallback for older installations
    truststore = None

from crawler.url_utils import is_crawlable_html_url, is_same_site, normalize_url
from database.db import ImageDatabase
from downloader.image_downloader import ImageDownloader
from exporters.excel_exporter import export_csv, export_excel, export_json
from extractors.image_extractor import extract_images_and_links
from utils.config import CrawlConfig
from utils.logging_setup import setup_logger
from utils.security import validate_public_url
from utils.site_policy import is_blocked_site

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)


class WebsiteCrawler:
    def __init__(
        self,
        config: CrawlConfig,
        on_log: Callable[[str, str], None],
        on_progress: Callable[[Dict], None],
        on_image: Callable[[Dict], None],
    ):
        self.config = config
        self.on_log = on_log
        self.on_progress = on_progress
        self.on_image = on_image

        self.archive_root = Path(config.output_dir)
        self.images_dir = self.archive_root / "Images"
        self.db_dir = self.archive_root / "Database"
        self.exports_dir = self.archive_root / "Exports"
        self.state_file = self.db_dir / "crawl_state.json"

        self.logger = setup_logger(self.archive_root / "Logs")
        self.db = ImageDatabase(self.db_dir / "images.db")
        self.downloader = ImageDownloader(config, self.db, self.images_dir)

        self.queue: Deque[Tuple[str, int]] = deque()
        self.visited: Set[str] = set()
        self.queued: Set[str] = set()
        self.stats = {
            "discovered": 0,
            "processed": 0,
            "downloaded": 0,
            "duplicates": 0,
            "filtered": 0,
            "failed": 0,
        }
        self._pause = False
        self._stop = False
        self._rp = urllib.robotparser.RobotFileParser()
        self._robots_loaded = False

    def pause(self) -> None:
        self._pause = True

    def resume(self) -> None:
        self._pause = False

    def stop(self) -> None:
        self._stop = True

    def _emit_log(self, level: str, msg: str) -> None:
        getattr(self.logger, level if level in ("info", "warning", "error") else "info")(msg)
        self.on_log(level, msg)

    def _save_state(self) -> None:
        self.db_dir.mkdir(parents=True, exist_ok=True)
        payload = {
            "start_url": self.config.start_url,
            "queue": list(self.queue),
            "visited": list(self.visited),
            "stats": self.stats,
        }
        self.state_file.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    def _load_state_if_available(self) -> bool:
        if not self.state_file.exists():
            return False
        data = json.loads(self.state_file.read_text(encoding="utf-8"))
        if data.get("start_url") != self.config.start_url:
            return False
        self.queue = deque((u, int(d)) for u, d in data.get("queue", []))
        self.visited = set(data.get("visited", []))
        self.queued = set(self.visited) | {u for u, _ in self.queue}
        self.stats = data.get("stats", self.stats)
        return len(self.queue) > 0

    async def _load_robots_async(self, session: aiohttp.ClientSession, root: str) -> None:
        parsed = urlparse(root)
        robots_url = f"{parsed.scheme}://{parsed.netloc}/robots.txt"
        self._emit_log("info", f"Checking {robots_url} ...")
        try:
            timeout = aiohttp.ClientTimeout(total=6)
            async with session.get(robots_url, timeout=timeout, allow_redirects=True) as resp:
                if resp.status == 200:
                    text = await resp.text(errors="replace")
                    self._rp.parse(text.splitlines())
                    self._robots_loaded = True
                    self._emit_log("info", "Loaded robots.txt rules successfully.")
                else:
                    self._emit_log("warning", f"robots.txt returned HTTP {resp.status}; continuing politely.")
        except Exception as exc:
            self._emit_log("warning", f"robots.txt unavailable ({exc}); continuing politely.")

    async def run(self, resume_saved: bool = False) -> None:
        if sys.platform.startswith("win"):
            try:
                asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())
            except Exception:
                pass

        self._emit_log("info", f"Validating target URL: {self.config.start_url}")
        if is_blocked_site(self.config.start_url):
            self._emit_log("warning", "Blocked adult-content website; no pages or files will be opened or downloaded.")
            return
        ok, err = validate_public_url(self.config.start_url)
        if not ok:
            self._emit_log("error", err)
            return

        root = normalize_url(self.config.start_url)
        if not (resume_saved and self._load_state_if_available()):
            self.queue.clear()
            self.visited.clear()
            self.queued.clear()
            self.queue.append((root, 0))
            self.queued.add(root)
            self.stats["discovered"] = 1

        self.on_progress(dict(self.stats))

        headers = {
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/*,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9,ar;q=0.8",
        }
        # Prefer the operating-system trust store on Windows. This is important
        # for managed PCs that install trusted inspection/root certificates there.
        # Certificate and hostname verification remain enabled; never use ssl=False.
        if truststore is not None and sys.platform.startswith("win"):
            ssl_context = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        else:
            ssl_context = ssl.create_default_context()
        extra_ca = os.environ.get("SSL_CERT_FILE")
        if extra_ca:
            ssl_context.load_verify_locations(cafile=extra_ca)
        connector = aiohttp.TCPConnector(
            limit=max(4, self.config.concurrency * 2),
            ssl=ssl_context,
        )
        async with aiohttp.ClientSession(headers=headers, connector=connector) as session:
            if self.config.respect_robots:
                await self._load_robots_async(session, root)
            else:
                self._emit_log("warning", "robots.txt filtering is disabled for this run.")

            playwright_ctx = None
            browser = None
            if self.config.use_playwright:
                self._emit_log("info", "Launching Playwright Chromium browser...")
                try:
                    from playwright.async_api import async_playwright

                    playwright_ctx = await asyncio.wait_for(async_playwright().start(), timeout=15)
                    browser = await asyncio.wait_for(
                        playwright_ctx.chromium.launch(headless=True), timeout=20
                    )
                    self._emit_log("info", "Playwright Chromium browser ready.")
                except Exception as exc:
                    self._emit_log(
                        "warning",
                        f"Playwright unavailable ({exc}); falling back to fast HTTP fetching (aiohttp).",
                    )
                    browser = None

            try:
                while self.queue and self.stats["processed"] < self.config.max_pages:
                    if self._stop:
                        self._emit_log("warning", "Crawl stopped by user.")
                        break
                    if self._pause:
                        self._save_state()
                        self._emit_log("info", "Crawl paused; progress saved to crawl_state.json.")
                        await asyncio.sleep(0.3)
                        continue

                    url, depth = self.queue.popleft()
                    if url in self.visited:
                        continue
                    self.visited.add(url)

                    if (
                        self.config.respect_robots
                        and self._robots_loaded
                        and not self._rp.can_fetch("*", url)
                    ):
                        self._emit_log("warning", f"Skipped by robots.txt: {url}")
                        continue

                    self._emit_log(
                        "info",
                        f"Fetching page ({self.stats['processed'] + 1}/{self.config.max_pages}, depth {depth}): {url}",
                    )
                    html = await self._fetch_html(session, browser, url)
                    if not html:
                        self.stats["processed"] += 1
                        self.on_progress(dict(self.stats))
                        continue

                    title, candidates, links = extract_images_and_links(html, url)
                    self._emit_log(
                        "info",
                        f"Parsed '{title or url}': {len(candidates)} image candidate(s), {len(links)} link(s)",
                    )

                    if depth < self.config.max_depth:
                        for link in links:
                            norm = normalize_url(link)
                            if (
                                norm
                                and is_same_site(norm, root)
                                and is_crawlable_html_url(norm)
                                and not is_blocked_site(norm)
                                and norm not in self.queued
                            ):
                                self.queued.add(norm)
                                self.queue.append((norm, depth + 1))
                                self.stats["discovered"] += 1

                    sem = asyncio.Semaphore(max(1, self.config.concurrency))

                    async def _handle(cand: Dict):
                        if is_blocked_site(cand.get("image_url", "")):
                            self._emit_log("warning", f"Blocked adult-content media URL: {cand.get('image_url', '')}")
                            return
                        async with sem:
                            status, record = await self.downloader.download_and_store(session, cand)
                            if status == "downloaded" and record:
                                self.stats["downloaded"] += 1
                                self._emit_log(
                                    "info",
                                    f"Saved {record['category']}/{record['local_filename']} "
                                    f"({record['width']}x{record['height']}, {record['extraction_method']}, {record['confidence_level']})",
                                )
                                self.on_image(record)
                            elif status == "duplicate":
                                self.stats["duplicates"] += 1
                                self._emit_log("info", f"Duplicate skipped (SHA-256): {cand['image_url']}")
                            elif status == "filtered":
                                self.stats["filtered"] += 1
                                reason = record.get("reason", "size/format/icon filter") if isinstance(record, dict) else "filtered"
                                self._emit_log("info", f"Filtered ({reason}): {cand['image_url']}")
                            elif status == "failed":
                                self.stats["failed"] += 1
                                reason = record.get("error", "download error") if isinstance(record, dict) else "download error"
                                self._emit_log("error", f"Image failed ({reason}): {cand['image_url']}")

                    if candidates:
                        await asyncio.gather(*[_handle(c) for c in candidates])

                    self.stats["processed"] += 1
                    self._save_state()
                    self.on_progress(dict(self.stats))
                    if self.queue and not self._stop:
                        await asyncio.sleep(max(0.0, self.config.delay_seconds))
            finally:
                if browser:
                    try:
                        await browser.close()
                    except Exception:
                        pass
                if playwright_ctx:
                    try:
                        await playwright_ctx.stop()
                    except Exception:
                        pass

        # Generate final exports automatically
        rows = self.db.get_export_rows()
        if rows:
            export_excel(rows, self.exports_dir / "images_index.xlsx")
            export_csv(rows, self.exports_dir / "images_index.csv")
            export_json(rows, self.exports_dir / "images_index.json")
            self._emit_log("info", f"Exports saved to {self.exports_dir}")
        if not self._pause and self.state_file.exists():
            self.state_file.unlink(missing_ok=True)
        self._emit_log(
            "info",
            f"Finished. Processed {self.stats['processed']} page(s), "
            f"downloaded {self.stats['downloaded']} unique image(s), "
            f"duplicates: {self.stats['duplicates']}, filtered: {self.stats['filtered']}, "
            f"failed: {self.stats['failed']}.",
        )

    async def _filter_browser_request(self, route, request) -> None:
        if is_blocked_site(request.url):
            await route.abort()
        else:
            await route.continue_()

    async def _fetch_html(self, session: aiohttp.ClientSession, browser, url: str) -> str:
        if is_blocked_site(url):
            self._emit_log("warning", f"Blocked adult-content URL: {url}")
            return ""
        # Use domcontentloaded + brief scroll/settle so pages with analytics never hang on networkidle
        if browser is not None:
            page = None
            try:
                page = await browser.new_page(user_agent=USER_AGENT)
                await page.route("**/*", self._filter_browser_request)
                await page.goto(
                    url,
                    wait_until="domcontentloaded",
                    timeout=self.config.request_timeout_seconds * 1000,
                )
                try:
                    # Trigger lazy-loaded images and bounded infinite-scroll feeds.
                    previous_height = 0
                    stable_rounds = 0
                    scroll_limit = max(1, min(int(self.config.max_scrolls), 12))
                    for _ in range(scroll_limit):
                        height = await page.evaluate("document.body.scrollHeight")
                        await page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
                        await page.wait_for_timeout(max(100, int(self.config.scroll_pause_ms)))
                        new_height = await page.evaluate("document.body.scrollHeight")
                        if new_height <= height or new_height == previous_height:
                            stable_rounds += 1
                        else:
                            stable_rounds = 0
                        previous_height = new_height
                        if stable_rounds >= 2:
                            break
                except Exception as exc:
                    self._emit_log("warning", f"Lazy-load scrolling ended early: {exc}")
                return await page.content()
            except Exception as exc:
                self._emit_log("warning", f"Playwright fetch failed ({exc}); retrying with HTTP fetch.")
            finally:
                if page is not None:
                    try:
                        await page.close()
                    except Exception:
                        pass
        try:
            timeout = aiohttp.ClientTimeout(total=self.config.request_timeout_seconds)
            current_url = url
            for _ in range(6):
                if is_blocked_site(current_url):
                    self._emit_log("warning", f"Blocked redirect to adult-content URL: {current_url}")
                    return ""
                async with session.get(current_url, timeout=timeout, allow_redirects=False) as resp:
                    if resp.status in (301, 302, 303, 307, 308):
                        location = resp.headers.get("Location")
                        if not location:
                            return ""
                        current_url = urljoin(current_url, location)
                        continue
                    if is_blocked_site(str(resp.url)):
                        self._emit_log("warning", f"Blocked redirect to adult-content URL: {resp.url}")
                        return ""
                    ctype = resp.headers.get("Content-Type", "").lower()
                    if resp.status == 200 and ("html" in ctype or "xml" in ctype or not ctype):
                        return await resp.text(errors="replace")
                    self._emit_log("warning", f"HTTP {resp.status} ({ctype or 'unknown'}) for {current_url}")
                    return ""
            self._emit_log("warning", f"Too many redirects while fetching {url}")
        except Exception as exc:
            self._emit_log("error", f"HTTP fetch failed for {url}: {exc}")
        return ""
