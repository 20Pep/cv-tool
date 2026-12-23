CREATE TABLE job_offers (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('computrabajo', 'linkedin', 'indeed')),
  source_id TEXT,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  modalities TEXT NOT NULL DEFAULT '[]',
  description TEXT NOT NULL DEFAULT '',
  posted_text TEXT,
  match_pct REAL NOT NULL DEFAULT 0,
  matched_keywords TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'discarded')),
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (source, url)
);

CREATE INDEX idx_job_offers_status ON job_offers (status);
CREATE INDEX idx_job_offers_match ON job_offers (match_pct);
CREATE INDEX idx_job_offers_source ON job_offers (source);
