from __future__ import annotations
from pathlib import Path
from urllib.parse import urlparse, unquote
import hashlib, mimetypes, os, re, time
from io import BytesIO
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

def _validate_download_payload(kind, data: bytes, content_type: str, url: str):
    ctype=(content_type or "").split(";",1)[0].strip().lower()
    head=data[:4096].lstrip().lower()
    if not data:
        raise IOError("استجابة فارغة")
    if b"<html" in head[:1024] or b"<!doctype html" in head[:1024]:
        raise ValueError("الموقع أعاد صفحة HTML بدل الملف المطلوب؛ قد يكون الرابط صفحة معاينة أو تسجيل دخول.")
    if kind=="pdf":
        if b"%PDF-" not in data[:1024]:
            raise ValueError(f"المحتوى ليس PDF صالحًا (Content-Type: {ctype or 'unknown'})")
    elif kind=="image":
        if b"<svg" in head[:2048] or ctype=="image/svg+xml":
            if b"<svg" not in head[:2048]:
                raise ValueError("استجابة SVG لا تحتوي على عنصر SVG صالح")
        else:
            try:
                from PIL import Image
                with Image.open(BytesIO(data)) as image:
                    image.verify()
            except Exception as exc:
                if not (len(data)>12 and data[4:8]==b"ftyp" and b"avif" in data[:32]):
                    raise ValueError(f"المحتوى ليس صورة قابلة للقراءة: {exc}") from exc
    elif kind=="video":
        valid=(data[4:8]==b"ftyp" or data.startswith(b"\x1aE\xdf\xa3")
               or data.startswith(b"RIFF") or data.startswith(b"OggS")
               or data.startswith(b"\x00\x00\x01\xba")
               or head.startswith(b"#extm3u") or b"<mpd" in head[:1024])
        if not valid and not ctype.startswith("video/") and ctype not in ("application/vnd.apple.mpegurl","application/x-mpegurl","application/dash+xml","application/octet-stream"):
            raise ValueError(f"المحتوى ليس فيديو أو قائمة بث معروفة (Content-Type: {ctype or 'unknown'})")

def download_file(url, kind, root: Path, timeout=60, max_bytes=8*1024**3, retries=3, progress=None, referer=None):
    if kind not in FOLDERS: raise ValueError("Unsupported media type")
    if not validate_public_url(url): raise ValueError("رفض رابط تنزيل غير عام أو غير صالح")
    folder = Path(root) / FOLDERS[kind]; folder.mkdir(parents=True, exist_ok=True)
    last_error = None
    for attempt in range(retries):
        try:
            target = folder / safe_name(url)
            url_key=hashlib.sha256(url.encode("utf-8")).hexdigest()[:16]
            temp = folder / f".{target.name}.{url_key}.part"
            offset = temp.stat().st_size if temp.exists() else 0
            headers = {"User-Agent": UA}
            if referer:
                headers["Referer"] = referer
            if offset: headers["Range"] = f"bytes={offset}-"
            with requests.get(url, stream=True, timeout=(15, timeout), headers=headers) as response:
                if not validate_public_url(str(response.url)):
                    raise ValueError("تم رفض تحويل التنزيل إلى عنوان غير عام")
                response.raise_for_status()
                if offset and response.status_code == 206:
                    content_range=response.headers.get("Content-Range","")
                    match=re.match(r"bytes\s+(\d+)-(\d+)/(\d+|\*)$",content_range,re.I)
                    if not match or int(match.group(1))!=offset:
                        raise IOError("استجابة استكمال غير متطابقة؛ Content-Range غير صالح")
                    mode="ab"
                    total=int(match.group(3)) if match.group(3).isdigit() else None
                else:
                    offset=0; mode="wb"
                    length=response.headers.get("Content-Length")
                    total=int(length) if length and length.isdigit() else None
                length=response.headers.get("Content-Length")
                if total is None and length and length.isdigit(): total=int(length)+offset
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
                if total is not None and size != total:
                    raise IOError(f"حجم التنزيل غير مكتمل: {size} من {total} بايت")
                with temp.open("rb") as check:
                    _validate_download_payload(kind,check.read(4096),response.headers.get("Content-Type",""),url)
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
