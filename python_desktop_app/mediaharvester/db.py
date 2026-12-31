from __future__ import annotations
import sqlite3, time
from pathlib import Path

class Store:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS jobs(
                id INTEGER PRIMARY KEY, url TEXT UNIQUE, kind TEXT NOT NULL, page TEXT,
                status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
                error TEXT, output TEXT, sha256 TEXT, bytes INTEGER DEFAULT 0,
                created REAL NOT NULL, updated REAL NOT NULL)""")
    def connect(self):
        db = sqlite3.connect(self.path, timeout=30)
        db.row_factory = sqlite3.Row
        return db
    def add_many(self, items):
        now = time.time()
        with self.connect() as db:
            for item in items:
                db.execute("INSERT OR IGNORE INTO jobs(url,kind,page,status,created,updated) VALUES(?,?,?,'queued',?,?)",
                           (item["url"], item["kind"], item.get("page"), now, now))
    def next_job(self):
        with self.connect() as db:
            row = db.execute("SELECT * FROM jobs WHERE status IN ('queued','retry') ORDER BY id LIMIT 1").fetchone()
            if row:
                db.execute("UPDATE jobs SET status='downloading',attempts=attempts+1,updated=? WHERE id=?", (time.time(), row["id"]))
                return dict(row)
        return None
    def finish(self, job_id, path, digest, size):
        with self.connect() as db:
            db.execute("UPDATE jobs SET status='done',output=?,sha256=?,bytes=?,error=NULL,updated=? WHERE id=?",
                       (str(path), digest, size, time.time(), job_id))
    def fail(self, job_id, error):
        with self.connect() as db:
            row = db.execute("SELECT attempts FROM jobs WHERE id=?", (job_id,)).fetchone()
            status = "retry" if row and row["attempts"] < 4 else "failed"
            db.execute("UPDATE jobs SET status=?,error=?,updated=? WHERE id=?",
                       (status, str(error)[:2000], time.time(), job_id))
    def reset_interrupted(self):
        with self.connect() as db:
            db.execute("UPDATE jobs SET status='retry',updated=? WHERE status='downloading'", (time.time(),))
    def rows(self, limit=1500):
        with self.connect() as db:
            return [dict(r) for r in db.execute("SELECT * FROM jobs ORDER BY id DESC LIMIT ?", (limit,))]
    def counts(self):
        with self.connect() as db:
            return {r["status"]: r["n"] for r in db.execute("SELECT status,count(*) n FROM jobs GROUP BY status")}
    def statuses_for_urls(self, urls):
        values = list(dict.fromkeys(urls))
        result = {}
        with self.connect() as db:
            for start in range(0, len(values), 400):
                part = values[start:start+400]
                marks = ",".join("?" for _ in part)
                for row in db.execute(f"SELECT url,kind,status FROM jobs WHERE url IN ({marks})", part):
                    result[row["url"]] = dict(row)
        return result
