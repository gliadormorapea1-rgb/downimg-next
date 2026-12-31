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
                db.execute("""INSERT INTO jobs(url,kind,page,status,created,updated)
                    VALUES(?,?,?,'queued',?,?)
                    ON CONFLICT(url) DO UPDATE SET
                    kind=CASE WHEN jobs.status='done' THEN jobs.kind ELSE excluded.kind END,
                    page=CASE WHEN jobs.status='done' THEN jobs.page ELSE excluded.page END,
                    status=CASE WHEN jobs.status IN ('done','downloading') THEN jobs.status ELSE 'queued' END,
                    attempts=CASE WHEN jobs.status IN ('done','downloading') THEN jobs.attempts ELSE 0 END,
                    error=CASE WHEN jobs.status IN ('done','downloading') THEN jobs.error ELSE NULL END,
                    updated=excluded.updated""",
                    (item["url"], item["kind"], item.get("page"), now, now))
    def enqueue_selected(self, items):
        now = time.time()
        with self.connect() as db:
            for item in items:
                db.execute("""INSERT INTO jobs(url,kind,page,status,attempts,error,output,sha256,bytes,created,updated)
                    VALUES(?,?,?,'queued',0,NULL,NULL,NULL,0,?,?)
                    ON CONFLICT(url) DO UPDATE SET kind=excluded.kind,page=excluded.page,
                    status=CASE WHEN jobs.status='done' THEN 'done' ELSE 'queued' END,
                    attempts=CASE WHEN jobs.status='done' THEN jobs.attempts ELSE 0 END,
                    error=CASE WHEN jobs.status='done' THEN jobs.error ELSE NULL END,
                    updated=excluded.updated""",
                    (item["url"],item["kind"],item.get("page"),now,now))
    def next_job(self, only_urls=None):
        with self.connect() as db:
            if only_urls is not None:
                values=list(dict.fromkeys(only_urls))
                if not values: return None
                marks=",".join("?" for _ in values)
                row=db.execute(f"SELECT * FROM jobs WHERE status IN ('queued','retry') AND url IN ({marks}) ORDER BY id LIMIT 1",values).fetchone()
            else:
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
        values = list(dict.fromkeys(urls)); result = {}
        with self.connect() as db:
            for start in range(0, len(values), 400):
                part = values[start:start+400]; marks = ",".join("?" for _ in part)
                for row in db.execute(f"SELECT url,kind,status FROM jobs WHERE url IN ({marks})", part):
                    result[row["url"]] = dict(row)
        return result
