"""Excel (.xlsx), CSV (UTF-8 BOM), and JSON exporters using openpyxl."""
import csv
import json
from pathlib import Path
from typing import Dict, List

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill

COLUMNS = [
    ("image_id", "Image ID", 12),
    ("filename", "Filename", 18),
    ("caption", "Caption", 42),
    ("description", "Description", 42),
    ("context", "Context", 46),
    ("page_title", "Page Title", 30),
    ("image_url", "Image URL", 40),
    ("webpage_url", "Webpage URL", 40),
    ("local_file_path", "Local File Path", 34),
    ("width", "Width", 10),
    ("height", "Height", 10),
    ("format", "Format", 10),
    ("extraction_method", "Extraction Method", 24),
    ("confidence", "Confidence", 14),
    ("source_license", "Source License", 20),
    ("license_url", "License URL", 42),
    ("exif_json", "EXIF Metadata (JSON)", 36),
    ("iptc_json", "IPTC Metadata (JSON)", 36),
    ("metadata_json", "Additional Metadata (JSON)", 36),
    ("tags_json", "Tags (JSON)", 28),
    ("visual_hash", "Visual Hash", 22),
    ("download_error", "Download Error", 36),
    ("retry_count", "Retry Count", 12),
    ("last_attempt_at", "Last Attempt At", 24),
]


def export_excel(rows: List[Dict], output_path: Path) -> Path:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Images Index"
    ws.freeze_panes = "A2"

    header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    header_font = Font(bold=True, color="F8FAFC", name="Calibri", size=11)

    for col_idx, (_, title, width) in enumerate(COLUMNS, start=1):
        cell = ws.cell(row=1, column=col_idx, value=title)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(vertical="center", horizontal="left")
        ws.column_dimensions[openpyxl.utils.get_column_letter(col_idx)].width = width

    for row_idx, row in enumerate(rows, start=2):
        for col_idx, (key, _, _) in enumerate(COLUMNS, start=1):
            val = row.get(key, "")
            if isinstance(val, str) and val.startswith(("=", "+", "-", "@")):
                val = "'" + val
            cell = ws.cell(row=row_idx, column=col_idx, value=val)
            cell.alignment = Alignment(vertical="top", wrap_text=True)

    ws.auto_filter.ref = f"A1:{openpyxl.utils.get_column_letter(len(COLUMNS))}{max(1, len(rows) + 1)}"
    wb.save(str(output_path))
    return output_path


def export_csv(rows: List[Dict], output_path: Path) -> Path:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow([title for _, title, _ in COLUMNS])
        for row in rows:
            vals = []
            for key, _, _ in COLUMNS:
                v = row.get(key, "")
                if isinstance(v, str) and v.startswith(("=", "+", "-", "@")):
                    v = "'" + v
                vals.append(v)
            writer.writerow(vals)
    return output_path


def export_json(rows: List[Dict], output_path: Path) -> Path:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump({"occurrences": rows}, f, ensure_ascii=False, indent=2)
    return output_path
