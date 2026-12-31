from __future__ import annotations
"""Provenance-first export of downloaded images and PDF figures for AI review."""
import hashlib
import json
import re
from pathlib import Path
from typing import Iterable

IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
MIN_EMBEDDED_PIXELS = 96 * 96

def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

def _safe_stem(value: str) -> str:
    value = re.sub(r"[^A-Za-z0-9._-]+", "_", value).strip("._")
    return (value or "source")[:100]

def export_ai_dataset(source_dirs: Iterable[Path] = (), pdf_files: Iterable[Path] = (),
                      output_dir: Path = Path("AI_Dataset"), *,
                      render_pdf_pages: bool = True, extract_embedded_images: bool = True,
                      min_image_pixels: int = MIN_EMBEDDED_PIXELS) -> dict:
    """Export images plus PDF embedded figures and optional full-page renders.

    Labels, diagnosis, license and split are deliberately left unverified.
    """
    output = Path(output_dir)
    image_dir = output / "images"
    image_dir.mkdir(parents=True, exist_ok=True)
    records, seen, errors, pdf_summary = [], set(), [], []

    def add_file(path: Path, source_type: str, source_path: Path, *,
                 page_number=None, page_text="", method="original_file_copy",
                 width=0, height=0, extra=None):
        try:
            digest = _sha256(path)
            if digest in seen:
                return
            seen.add(digest)
            suffix = path.suffix.lower() or ".bin"
            filename = digest[:20] + suffix
            destination = image_dir / filename
            if path.resolve() != destination.resolve() and not destination.exists():
                destination.write_bytes(path.read_bytes())
            record = {
                "image_id": digest, "image": f"images/{filename}", "sha256": digest,
                "source_type": source_type, "source_file": str(source_path.resolve()),
                "source_url": "", "page_number": page_number, "page_text": page_text[:12000],
                "extraction_method": method, "width": int(width or 0), "height": int(height or 0),
                "label": None, "labels": [], "visible_findings": [], "diagnosis": None,
                "label_status": "unlabeled", "review_status": "pending_review",
                "rights_status": "unknown", "license": None, "split": "unassigned",
                "duplicate_group": digest
            }
            if extra:
                record.update(extra)
            records.append(record)
        except Exception as exc:
            errors.append({"source": str(path), "error": f"{type(exc).__name__}: {exc}"})

    for root in map(Path, source_dirs):
        if not root.exists():
            errors.append({"source": str(root), "error": "source directory does not exist"})
            continue
        for path in root.rglob("*"):
            if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES:
                if output.resolve() in path.resolve().parents:
                    continue
                try:
                    from PIL import Image
                    with Image.open(path) as im:
                        width, height = im.size
                except Exception:
                    width, height = 0, 0
                add_file(path, "downloaded_image", path, width=width, height=height)

    for pdf in map(Path, pdf_files):
        if not pdf.is_file() or pdf.suffix.lower() != ".pdf":
            errors.append({"source": str(pdf), "error": "PDF file not found or invalid"})
            continue
        try:
            import fitz
        except ImportError:
            errors.append({"source": str(pdf), "error": "PyMuPDF missing; install PyMuPDF"})
            break
        doc = None
        embedded_count = render_count = 0
        try:
            doc = fitz.open(pdf)
            for page_index, page in enumerate(doc):
                page_text = page.get_text("text") or ""
                if extract_embedded_images:
                    for image_index, image_info in enumerate(page.get_images(full=True), start=1):
                        try:
                            extracted = doc.extract_image(image_info[0])
                            raw = extracted.get("image", b"")
                            width, height = int(extracted.get("width", 0)), int(extracted.get("height", 0))
                            if not raw or width * height < min_image_pixels:
                                continue
                            suffix = "." + (extracted.get("ext") or "png").lower()
                            temp_dir = output / ".tmp"
                            temp_dir.mkdir(parents=True, exist_ok=True)
                            temp = temp_dir / f"{_safe_stem(pdf.stem)}_p{page_index+1}_i{image_index}{suffix}"
                            temp.write_bytes(raw)
                            add_file(temp, "pdf_embedded_image", pdf, page_number=page_index+1,
                                     page_text=page_text, method="pymupdf_embedded_image",
                                     width=width, height=height,
                                     extra={"pdf_page_count": len(doc), "pdf_image_index": image_index})
                            temp.unlink(missing_ok=True)
                            embedded_count += 1
                        except Exception as exc:
                            errors.append({"source": f"{pdf} page {page_index+1} image {image_index}",
                                           "error": f"{type(exc).__name__}: {exc}"})
                if render_pdf_pages:
                    try:
                        pix = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
                        temp_dir = output / ".tmp"
                        temp_dir.mkdir(parents=True, exist_ok=True)
                        temp = temp_dir / f"{_safe_stem(pdf.stem)}_page_{page_index+1:04d}.png"
                        pix.save(temp)
                        add_file(temp, "pdf_page_render", pdf, page_number=page_index+1,
                                 page_text=page_text, method="pymupdf_page_render",
                                 width=pix.width, height=pix.height,
                                 extra={"pdf_page_count": len(doc)})
                        temp.unlink(missing_ok=True)
                        render_count += 1
                    except Exception as exc:
                        errors.append({"source": f"{pdf} page {page_index+1} render",
                                       "error": f"{type(exc).__name__}: {exc}"})
            pdf_summary.append({"pdf": str(pdf.resolve()), "pages": len(doc),
                                "embedded_images": embedded_count, "page_renders": render_count})
        except Exception as exc:
            errors.append({"source": str(pdf), "error": f"{type(exc).__name__}: {exc}"})
        finally:
            if doc is not None:
                doc.close()

    with (output / "manifest.jsonl").open("w", encoding="utf-8") as stream:
        for record in records:
            stream.write(json.dumps(record, ensure_ascii=False) + "\n")
    summary = {"schema_version": "1.0", "images": len(records), "unique_images": len(seen),
               "pdfs": pdf_summary, "errors": errors,
               "training_gate": "BLOCKED_UNTIL_HUMAN_LABEL_AND_RIGHTS_REVIEW",
               "manifest": "manifest.jsonl"}
    (output / "dataset_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    (output / "DATASET_CARD.md").write_text(
        "# AI image dataset export\n\n"
        "Images and PDF-derived figures/page renders with provenance metadata. "
        "No disease diagnosis is inferred from pixels or surrounding text.\n\n"
        "## Required review before training\n"
        "- Verify ownership, license and permission for ML training for every item.\n"
        "- Review visible findings separately from confirmed diagnosis.\n"
        "- Keep unlicensed or unverified records out of training.\n"
        "- Assign train/validation/test splits by case or source document, not image.\n"
        "- Review page renders separately; they may contain text, charts and multiple figures.\n\n"
        "All records start unlabeled, pending review, rights unknown and split unassigned.\n",
        encoding="utf-8")
    try:
        (output / ".tmp").rmdir()
    except OSError:
        pass
    return summary
