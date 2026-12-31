from pathlib import Path

import fitz
from PIL import Image

from mediaharvester.pdf_dataset import extract_pdf_images
from utils.ai_dataset import register_image


def test_register_image_creates_manifest_and_never_auto_approves_training(tmp_path: Path):
    source = tmp_path / "sample.png"
    Image.new("RGB", (256, 192), "white").save(source)
    root = tmp_path / "AI_Dataset"

    first = register_image(source, root, source_url="https://example.test/a.png")
    second = register_image(source, root, source_url="https://example.test/a.png")

    lines = (root / "manifest.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 1
    assert first["image_id"] == second["image_id"]
    assert first["training_eligible"] is False
    assert first["license"]["status"] == "unverified"
    assert first["review"]["status"] == "unreviewed"
    assert (root / first["image"]).is_file()


def test_pdf_embedded_images_are_extracted_with_page_metadata(tmp_path: Path):
    image_path = tmp_path / "figure.png"
    Image.new("RGB", (320, 240), "white").save(image_path)
    pdf_path = tmp_path / "paper.pdf"
    doc = fitz.open()
    page = doc.new_page(width=600, height=800)
    page.insert_image(fitz.Rect(50, 80, 450, 380), filename=str(image_path))
    doc.save(pdf_path)
    doc.close()

    result = extract_pdf_images(pdf_path, tmp_path / "AI_Dataset")
    assert result["extracted"] == 1
    assert result["skipped"] == 0
    record = (tmp_path / "AI_Dataset" / "manifest.jsonl").read_text(encoding="utf-8").splitlines()[0]
    import json
    item = json.loads(record)
    assert item["source_type"] == "pdf_embedded_image"
    assert item["pdf"]["page_number"] == 1
    assert item["training_eligible"] is False
