"""SQLite indexed database storing images and multi-page occurrences with Arabic/English search."""
import sqlite3
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

from utils.security import normalize_search_text


class ImageDatabase:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self.conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            self.conn.executescript(
                """
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS images (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    local_filename TEXT NOT NULL,
                    local_file_path TEXT NOT NULL,
                    txt_file_path TEXT NOT NULL,
                    category TEXT NOT NULL,
                    image_hash TEXT UNIQUE,
                    image_url TEXT NOT NULL,
                    source_webpage_url TEXT NOT NULL,
                    source_domain TEXT NOT NULL,
                    page_title TEXT DEFAULT '',
                    section_heading TEXT DEFAULT '',
                    caption TEXT DEFAULT '',
                    description TEXT DEFAULT '',
                    surrounding_text TEXT DEFAULT '',
                    alt_text TEXT DEFAULT '',
                    title_attr TEXT DEFAULT '',
                    width INTEGER DEFAULT 0,
                    height INTEGER DEFAULT 0,
                    file_size INTEGER DEFAULT 0,
                    image_format TEXT DEFAULT '',
                    download_status TEXT NOT NULL,
                    extraction_method TEXT DEFAULT 'none',
                    confidence_level TEXT DEFAULT 'None',
                    search_blob TEXT DEFAULT '',
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS occurrences (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    image_id INTEGER NOT NULL,
                    webpage_url TEXT NOT NULL,
                    page_title TEXT DEFAULT '',
                    section_heading TEXT DEFAULT '',
                    caption TEXT DEFAULT '',
                    description TEXT DEFAULT '',
                    surrounding_text TEXT DEFAULT '',
                    extraction_method TEXT DEFAULT 'none',
                    confidence_level TEXT DEFAULT 'None',
                    FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE,
                    UNIQUE(image_id, webpage_url)
                );

                CREATE INDEX IF NOT EXISTS idx_images_hash ON images(image_hash);
                CREATE INDEX IF NOT EXISTS idx_images_domain ON images(source_domain);
                CREATE INDEX IF NOT EXISTS idx_images_status ON images(download_status);
                CREATE INDEX IF NOT EXISTS idx_images_category ON images(category);
                CREATE INDEX IF NOT EXISTS idx_images_search ON images(search_blob);
                CREATE INDEX IF NOT EXISTS idx_occ_image ON occurrences(image_id);
                """
            )
            self.conn.commit()

    def find_by_hash(self, image_hash: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            row = self.conn.execute(
                "SELECT * FROM images WHERE image_hash = ?", (image_hash,)
            ).fetchone()
            return dict(row) if row else None

    def insert_image(self, data: Dict[str, Any]) -> int:
        search_blob = normalize_search_text(
            " ".join(
                str(data.get(k, ""))
                for k in (
                    "local_filename",
                    "caption",
                    "description",
                    "surrounding_text",
                    "section_heading",
                    "page_title",
                    "source_domain",
                    "source_webpage_url",
                    "alt_text",
                    "category",
                )
            )
        )
        with self._lock:
            cur = self.conn.execute(
                """
                INSERT INTO images (
                    local_filename, local_file_path, txt_file_path, category, image_hash,
                    image_url, source_webpage_url, source_domain, page_title, section_heading,
                    caption, description, surrounding_text, alt_text, title_attr,
                    width, height, file_size, image_format, download_status,
                    extraction_method, confidence_level, search_blob
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    data["local_filename"],
                    data["local_file_path"],
                    data["txt_file_path"],
                    data["category"],
                    data.get("image_hash"),
                    data["image_url"],
                    data["source_webpage_url"],
                    data["source_domain"],
                    data.get("page_title", ""),
                    data.get("section_heading", ""),
                    data.get("caption", ""),
                    data.get("description", ""),
                    data.get("surrounding_text", ""),
                    data.get("alt_text", ""),
                    data.get("title_attr", ""),
                    int(data.get("width", 0)),
                    int(data.get("height", 0)),
                    int(data.get("file_size", 0)),
                    data.get("image_format", ""),
                    data.get("download_status", "downloaded"),
                    data.get("extraction_method", "none"),
                    data.get("confidence_level", "None"),
                    search_blob,
                ),
            )
            image_id = int(cur.lastrowid)
            self.conn.commit()
        self.add_occurrence(image_id, data)
        return image_id

    def add_occurrence(self, image_id: int, data: Dict[str, Any]) -> None:
        with self._lock:
            self.conn.execute(
                """
                INSERT OR IGNORE INTO occurrences (
                    image_id, webpage_url, page_title, section_heading,
                    caption, description, surrounding_text, extraction_method, confidence_level
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    image_id,
                    data["source_webpage_url"],
                    data.get("page_title", ""),
                    data.get("section_heading", ""),
                    data.get("caption", ""),
                    data.get("description", ""),
                    data.get("surrounding_text", ""),
                    data.get("extraction_method", "none"),
                    data.get("confidence_level", "None"),
                ),
            )
            self.conn.commit()

    def get_occurrences(self, image_id: int) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self.conn.execute(
                "SELECT * FROM occurrences WHERE image_id = ? ORDER BY id ASC", (image_id,)
            ).fetchall()
            return [dict(r) for r in rows]

    def search_images(self, query: str = "", category: str = "", status: str = "") -> List[Dict[str, Any]]:
        clauses = []
        params: List[Any] = []
        if query.strip():
            for token in normalize_search_text(query).split():
                clauses.append("search_blob LIKE ?")
                params.append(f"%{token}%")
        if category and category != "All":
            clauses.append("category = ?")
            params.append(category)
        if status and status != "All":
            clauses.append("download_status = ?")
            params.append(status)

        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        sql = f"SELECT * FROM images {where} ORDER BY id DESC"
        with self._lock:
            rows = self.conn.execute(sql, params).fetchall()
            return [dict(r) for r in rows]

    def get_export_rows(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self.conn.execute(
                """
                SELECT
                    i.id AS image_id,
                    i.local_filename AS filename,
                    COALESCE(o.caption, i.caption) AS caption,
                    COALESCE(o.description, i.description) AS description,
                    COALESCE(o.surrounding_text, i.surrounding_text) AS context,
                    COALESCE(o.page_title, i.page_title) AS page_title,
                    i.image_url AS image_url,
                    COALESCE(o.webpage_url, i.source_webpage_url) AS webpage_url,
                    i.local_file_path AS local_file_path,
                    i.width AS width,
                    i.height AS height,
                    i.image_format AS format,
                    COALESCE(o.extraction_method, i.extraction_method) AS extraction_method,
                    COALESCE(o.confidence_level, i.confidence_level) AS confidence
                FROM images i
                LEFT JOIN occurrences o ON o.image_id = i.id
                ORDER BY i.id ASC, o.id ASC
                """
            ).fetchall()
            return [dict(r) for r in rows]

    def next_sequence_number(self) -> int:
        with self._lock:
            row = self.conn.execute("SELECT COALESCE(MAX(id), 0) FROM images").fetchone()
            return int(row[0]) + 1

    def close(self) -> None:
        with self._lock:
            self.conn.close()
