import json
from PIL import Image
from exporters.ai_dataset import export_ai_dataset

def test_exports_images_with_review_gates(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    Image.new("RGB", (160, 120), "white").save(source / "sample.png")
    out = tmp_path / "dataset"
    result = export_ai_dataset([source], [], out)
    assert result["images"] == 1
    row = json.loads((out / "manifest.jsonl").read_text(encoding="utf-8").splitlines()[0])
    assert row["label_status"] == "unlabeled"
    assert row["review_status"] == "pending_review"
    assert row["rights_status"] == "unknown"
    assert row["split"] == "unassigned"
    assert (out / row["image"]).is_file()
