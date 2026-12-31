"""AI-training dataset packaging with provenance and explicit annotation review state."""
from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path
from typing import Any


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def register_image(
    image_path: Path,
    dataset_root: Path,
    *,
    source_url: str = "",
    source_page: str = "",
    source_type: str = "website",
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Copy/deduplicate an image into AI_Dataset and append one JSONL record.

    Labels intentionally remain empty. Downloading/extracting an image is not
    evidence that its diagnosis, license, or training suitability is verified.
    """
    image_path = Path(image_path)
    dataset_root = Path(dataset_root)
    if not image_path.is_file():
        raise FileNotFoundError(image_path)

    digest = sha256_file(image_path)
    images_dir = dataset_root / "images"
    metadata_dir = dataset_root / "metadata"
    images_dir.mkdir(parents=True, exist_ok=True)
    metadata_dir.mkdir(parents=True, exist_ok=True)

    suffix = image_path.suffix.lower() or ".bin"
    dataset_name = f"{digest}{suffix}"
    dataset_image = images_dir / dataset_name
    if not dataset_image.exists():
        shutil.copy2(image_path, dataset_image)

    record: dict[str, Any] = {
        "image_id": digest,
        "image": f"images/{dataset_name}",
        "sha256": digest,
        "source_type": source_type,
        "source_url": source_url,
        "source_page": source_page,
        "source_file": image_path.name,
        "width": None,
        "height": None,
        "license": {"status": "unverified", "name": None, "url": None},
        "review": {"status": "unreviewed", "reviewer": None, "reviewed_at": None},
        "annotations": {
            "visible_findings": [],
            "anatomical_regions": [],
            "diagnosis_label": None,
            "diagnosis_evidence": None,
            "differential_diagnoses": [],
        },
        "training_eligible": False,
    }
    try:
        from PIL import Image
        with Image.open(dataset_image) as im:
            record["width"], record["height"] = im.size
    except Exception:
        pass
    if extra:
        record.update(extra)

    metadata_path = metadata_dir / f"{digest}.json"
    metadata_path.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
    manifest = dataset_root / "manifest.jsonl"
    # A digest is the stable identity, so repeated downloads do not duplicate rows.
    existing = set()
    if manifest.exists():
        for line in manifest.read_text(encoding="utf-8").splitlines():
            try:
                existing.add(json.loads(line).get("image_id"))
            except json.JSONDecodeError:
                continue
    if digest not in existing:
        with manifest.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(record, ensure_ascii=False) + "\n")
    return record
