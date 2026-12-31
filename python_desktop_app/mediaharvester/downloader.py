from __future__ import annotations
from pathlib import Path
from urllib.parse import urlparse, unquote
import hashlib, mimetypes, os, re, time
import requests
from .scanner import UA, validate_public_url

FOLDERS = {"image":"Images","pdf":"PDFs","video":"Videos"}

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

def download_file(url, kind, root: Path, timeout=60, max_bytes=8*1024**3, retries=3, progress=None, referer=None):
    if kind not in FOLDERS: raise ValueError("Unsupported media type")
    if not validate_public_url(url): raise ValueError("رفض رابط تنزيل غير عام أو غير صالح")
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
            with requests.get(url, stream=True, timeout=(15, timeout), headers=headers) as response:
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

def download_video_page(url, root: Path, progress=None):
    if not validate_public_url(url): raise ValueError("رابط فيديو غير صالح")
    try: import yt_dlp
    except ImportError as exc: raise RuntimeError("yt-dlp غير مثبت") from exc
    folder = Path(root) / "Videos"; folder.mkdir(parents=True, exist_ok=True)
    options = {
        "outtmpl": str(folder / "%(title).180B [%(id)s].%(ext)s"),
        "noplaylist": True, "continuedl": True, "retries": 3,
        "fragment_retries": 3, "overwrites": False, "quiet": True,
        "no_warnings": True,
        "progress_hooks": [lambda data: progress(data) if progress else None],
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(url, download=True)
        path = Path(ydl.prepare_filename(info))
        if not path.exists():
            matches = list(folder.glob(f"*[{info.get('id','')}]*"))
            path = matches[0] if matches else path
        if not path.exists(): raise RuntimeError("yt-dlp لم ينتج ملفًا")
        digest, size = file_hash(path)
        return path, digest, size
