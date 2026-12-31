-- Per-event dashboard: promotion log, to-dos, notes and costs, plus a ticket goal.
CREATE TABLE IF NOT EXISTS event_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL,
  kind TEXT NOT NULL,            -- promo | task | note | cost
  channel TEXT DEFAULT '',       -- promo: Instagram, Facebook group…
  place TEXT DEFAULT '',         -- promo: which group/page; cost: what it was for
  url TEXT DEFAULT '',
  day TEXT DEFAULT '',           -- YYYY-MM-DD (promo date, task due date)
  status TEXT DEFAULT '',        -- promo: planned | posted
  body TEXT DEFAULT '',          -- note text, task text, promo remarks
  amount REAL DEFAULT 0,         -- cost in NT$
  done INTEGER DEFAULT 0,        -- task done
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS event_log_event ON event_log(event_id, kind);
ALTER TABLE hosted_events ADD COLUMN ticket_goal INTEGER DEFAULT 0;
