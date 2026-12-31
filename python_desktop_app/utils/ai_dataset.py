"""AI-training dataset packaging with provenance and explicit annotation review state."""
from __future__ import annotations

import hashlib
import json
import shutil
import threading
from pathlib import Path
from typing import Any

_MANIFEST_LOCK = threading.Lock()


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
    """Copy/deduplicate an image and atomically maintain its provenance manifest.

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
    metadata_path = metadata_dir / f"{digest}.json"
    manifest = dataset_root / "manifest.jsonl"
    source = {
        "source_type": source_type,
        "source_url": source_url,
        "source_page": source_page,
        "source_file": image_path.name,
    }

    with _MANIFEST_LOCK:
        if not dataset_image.exists():
            shutil.copy2(image_path, dataset_image)

        if metadata_path.exists():
            record = json.loads(metadata_path.read_text(encoding="utf-8"))
            sources = record.setdefault("sources", [])
            if source not in sources:
                sources.append(source)
        else:
            record: dict[str, Any] = {
                "image_id": digest,
                "image": f"images/{dataset_name}",
                "sha256": digest,
                **source,
                "sources": [source],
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
            for key, value in extra.items():
                if key not in ("image_id", "image", "sha256", "sources", "license", "review", "annotations", "training_eligible"):
                    record[key] = value

        metadata_path.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
        rows = []
        found = False
        if manifest.exists():
            for line in manifest.read_text(encoding="utf-8").splitlines():
                try:
                    item = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if item.get("image_id") == digest:
                    if not found:
                        rows.append(json.dumps(record, ensure_ascii=False))
                        found = True
                else:
                    rows.append(json.dumps(item, ensure_ascii=False))
        if not found:
            rows.append(json.dumps(record, ensure_ascii=False))
        manifest.write_text("\n".join(rows) + "\n", encoding="utf-8")
    return record
