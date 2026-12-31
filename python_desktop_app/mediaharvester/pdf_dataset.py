"""Extract embedded raster figures from PDFs into the AI_Dataset format."""
from __future__ import annotations

from pathlib import Path
from typing import Callable
import fitz

from utils.ai_dataset import register_image


def extract_pdf_images(
    pdf_path: Path,
    dataset_root: Path,
    *,
    min_width: int = 128,
    min_height: int = 128,
    progress: Callable[[str], None] | None = None,
) -> dict[str, int]:
    pdf_path = Path(pdf_path)
    if not pdf_path.is_file() or pdf_path.suffix.lower() != ".pdf":
        raise ValueError(f"Not a PDF file: {pdf_path}")
    extracted = skipped = 0
    temp_dir = Path(dataset_root) / ".pdf_extract_tmp"
    temp_dir.mkdir(parents=True, exist_ok=True)
    try:
        with fitz.open(pdf_path) as doc:
            for page_index, page in enumerate(doc, start=1):
                seen_xrefs = set()
                for image_index, info in enumerate(page.get_images(full=True), start=1):
                    xref = int(info[0])
                    if xref <= 0 or xref in seen_xrefs:
                        continue
                    seen_xrefs.add(xref)
                    try:
                        image_data = doc.extract_image(xref)
                        width, height = int(image_data.get("width", 0)), int(image_data.get("height", 0))
                        if width < min_width or height < min_height:
                            skipped += 1
                            continue
                        ext = image_data.get("ext", "png")
                        temp_path = temp_dir / f"p{page_index:04d}_x{xref}.{ext}"
                        temp_path.write_bytes(image_data["image"])
                        rects = page.get_image_rects(xref)
                        bbox = [round(v, 2) for v in rects[0]] if rects else None

                        nearby_text = ""
                        if bbox:
                            image_rect = fitz.Rect(bbox)
                            ranked = []
                            for block in page.get_text("blocks"):
                                if len(block) < 5 or not str(block[4]).strip():
                                    continue
                                block_rect = fitz.Rect(block[:4])
                                distance = min(
                                    abs(block_rect.y0 - image_rect.y1),
                                    abs(image_rect.y0 - block_rect.y1),
                                    abs(block_rect.x0 - image_rect.x1),
                                    abs(image_rect.x0 - block_rect.x1),
                                )
                                if block_rect.intersects(image_rect):
                                    distance = 0
                                if distance <= 180:
                                    ranked.append((distance, str(block[4]).strip()))
                            nearby_text = "\n".join(text for _, text in sorted(ranked)[:5])[:2000]

                        register_image(
                            temp_path,
                            dataset_root,
                            source_url="",
                            source_page=f"{pdf_path.name}#page={page_index}",
                            source_type="pdf_embedded_image",
                            extra={
                                "pdf": {
                                    "filename": pdf_path.name,
                                    "page_number": page_index,
                                    "xref": xref,
                                    "bbox_points": bbox,
                                    "nearby_text": nearby_text,
                                },
                                "extraction_method": "embedded_raster",
                            },
                        )
                        extracted += 1
                        if progress:
                            progress(f"{pdf_path.name}: page {page_index}, image {image_index} ({width}x{height})")
                    except Exception as exc:
                        skipped += 1
                        if progress:
                            progress(f"Skipped image xref {xref} on page {page_index}: {exc}")
    finally:
        for item in temp_dir.glob("*"):
            try:
                item.unlink()
            except OSError:
                pass
        try:
            temp_dir.rmdir()
        except OSError:
            pass
    return {"extracted": extracted, "skipped": skipped}
