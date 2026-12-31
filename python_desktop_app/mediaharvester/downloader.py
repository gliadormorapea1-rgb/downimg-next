from __future__ import annotations
from pathlib import Path
from urllib.parse import urlparse, unquote, urljoin
import hashlib, mimetypes, os, re, time, shutil
import requests
from .scanner import UA, validate_public_url
from utils.site_policy import is_blocked_site

FOLDERS = {"image":"Images","pdf":"PDFs","video":"Videos"}
STREAM_MANIFEST_EXTS = {".m3u8", ".mpd"}


def is_stream_manifest_url(url):
    """Return True for HLS/DASH manifests, which must be assembled as media."""
    return Path(urlparse(url).path).suffix.lower() in STREAM_MANIFEST_EXTS


def safe_name(url, content_type=None):
    name = Path(unquote(urlparse(url).path)).name or "download"
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip(" .") or "download"
    if "." not in name and content_type:
        ext = mimetypes.guess_extension(content_type.split(";")[0].strip())
        if ext: name += ext
    return name[:180]


def file_hash(path):
    digest = hashlib.sha256(); size = 0
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024*1024), b""):
            digest.update(chunk); size += len(chunk)
    return digest.hexdigest(), size


def _safe_get(url, *, timeout, headers, stream=True):
    current = url
    for _ in range(6):
        if is_blocked_site(current):
            raise ValueError("تم حظر التحويل إلى موقع مصنف ضمن المواقع الإباحية.")
        response = requests.get(current, stream=stream, timeout=timeout, headers=headers, allow_redirects=False)
        if response.status_code not in (301, 302, 303, 307, 308):
            return response
        location = response.headers.get("Location")
        response.close()
        if not location:
            raise ValueError("تحويل HTTP بلا وجهة صالحة")
        current = urljoin(current, location)
        if is_blocked_site(current):
            raise ValueError("تم منع التحويل إلى موقع مصنف ضمن المواقع الإباحية.")
    raise ValueError("تجاوز الرابط عدد التحويلات المسموح به")


def download_file(url, kind, root: Path, timeout=60, max_bytes=8*1024**3, retries=3, progress=None, referer=None, video_quality="best"):
    if kind not in FOLDERS: raise ValueError("Unsupported media type")
    if is_blocked_site(url): raise ValueError("تم حظر التنزيل من موقع مصنف ضمن المواقع الإباحية.")
    if not validate_public_url(url): raise ValueError("رفض رابط تنزيل غير عام أو غير صالح")

    # An HLS/DASH URL is a playlist/manifest, not the actual video file.
    # Downloading it with requests saves only a tiny text document.
    if kind == "video" and is_stream_manifest_url(url):
        def manifest_progress(data):
            if progress and data.get("status") == "downloading":
                done = int(data.get("downloaded_bytes") or 0)
                total = data.get("total_bytes") or data.get("total_bytes_estimate") or 0
                progress(done, int(total))
        return download_video_page(url, root, manifest_progress, video_quality=video_quality)

    folder = Path(root) / FOLDERS[kind]; folder.mkdir(parents=True, exist_ok=True)
    last_error = None
    for attempt in range(retries):
        try:
            target = folder / safe_name(url)
            temp = target.with_suffix(target.suffix + ".part")
            offset = temp.stat().st_size if temp.exists() else 0
            headers = {"User-Agent": UA}
            if referer:
                headers["Referer"] = referer
            if offset: headers["Range"] = f"bytes={offset}-"
            with _safe_get(url, stream=True, timeout=(15, timeout), headers=headers) as response:
                if not validate_public_url(str(response.url)):
                    raise ValueError("تم رفض تحويل التنزيل إلى عنوان غير عام")
                if offset and response.status_code == 206:
                    mode = "ab"
                else:
                    offset = 0; response.raise_for_status(); mode = "wb"
                response.raise_for_status()
                length = response.headers.get("Content-Length")
                total = int(length) + offset if length and length.isdigit() else None
                if total and total > max_bytes: raise ValueError("الملف أكبر من الحد المسموح")
                downloaded = offset
                if progress: progress(downloaded, total)
                with temp.open(mode) as output:
                    for chunk in response.iter_content(512*1024):
                        if not chunk: continue
                        if output.tell() + len(chunk) > max_bytes: raise ValueError("الملف أكبر من الحد المسموح")
                        output.write(chunk); downloaded += len(chunk)
                        if progress: progress(downloaded, total)
                    output.flush(); os.fsync(output.fileno())
                if not temp.exists() or temp.stat().st_size == 0: raise IOError("استجابة فارغة")
                digest, size = file_hash(temp)
                final = folder / safe_name(url, response.headers.get("Content-Type"))
                if final.exists():
                    old_hash, _ = file_hash(final)
                    if old_hash == digest:
                        temp.unlink(missing_ok=True)
                        if progress: progress(size, size)
                        return final, digest, size
                    index = 1; stem, suffix = final.stem, final.suffix
                    while (folder / f"{stem}_{index}{suffix}").exists(): index += 1
                    final = folder / f"{stem}_{index}{suffix}"
                temp.replace(final)
                if progress: progress(size, size)
                return final, digest, size
        except ValueError:
            raise
        except Exception as exc:
            last_error = exc
            if attempt + 1 < retries: time.sleep(min(2**attempt, 8))
    raise RuntimeError(str(last_error))


def download_video_page(url, root: Path, progress=None, video_quality="best"):
    if is_blocked_site(url): raise ValueError("تم حظر تنزيل الفيديو من موقع مصنف ضمن المواقع الإباحية.")
    if not validate_public_url(url): raise ValueError("رابط فيديو غير صالح")
    try: import yt_dlp
    except ImportError as exc: raise RuntimeError("yt-dlp غير مثبت") from exc
    folder = Path(root) / "Videos"; folder.mkdir(parents=True, exist_ok=True)
    has_ffmpeg = shutil.which("ffmpeg") is not None
    options = {
        "outtmpl": str(folder / "%(title).180B [%(id)s].%(ext)s"),
        # Separate highest-quality video/audio streams need FFmpeg to merge.
        # Without it, choose the best combined stream to avoid a broken download.
        "format": ("bestvideo*+bestaudio/best" if has_ffmpeg else "best") if video_quality == "best" else "best",
        "format_sort": ["res", "fps", "br"],
        "format_sort_force": True,
        "noplaylist": True, "continuedl": True, "retries": 5,
        "fragment_retries": 10, "overwrites": False, "quiet": True,
        "no_warnings": True,
        "progress_hooks": [lambda data: progress(data) if progress else None],
    }
    if has_ffmpeg:
        options["merge_output_format"] = "mkv"
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(url, download=True)

        # The final filename may change after yt-dlp merges audio/video.
        # Check yt-dlp's final paths first, then match the exact video ID.
        candidates = []
        for key in ("filepath", "_filename"):
            value = info.get(key)
            if value: candidates.append(Path(value))
        for item in info.get("requested_downloads") or []:
            value = item.get("filepath")
            if value: candidates.append(Path(value))
        candidates.append(Path(ydl.prepare_filename(info)))
        video_id = str(info.get("id") or "")
        if video_id:
            candidates.extend(folder.glob(f"*{video_id}*"))

        valid = []
        for candidate in candidates:
            if candidate.is_file() and candidate.suffix.lower() not in {".part", ".jpg", ".jpeg", ".png", ".webp", ".vtt", ".json"}:
                if candidate not in valid:
                    valid.append(candidate)
        if not valid:
            raise RuntimeError("yt-dlp لم ينتج ملف فيديو نهائيًا")
        path = max(valid, key=lambda item: item.stat().st_size)
        digest, size = file_hash(path)
        return path, digest, size
