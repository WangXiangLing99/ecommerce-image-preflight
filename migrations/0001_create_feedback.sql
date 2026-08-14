CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scene TEXT NOT NULL CHECK (length(scene) <= 80),
  message TEXT NOT NULL CHECK (length(message) <= 1200),
  visitor_id TEXT NOT NULL CHECK (length(visitor_id) <= 80),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON feedback (created_at DESC);
