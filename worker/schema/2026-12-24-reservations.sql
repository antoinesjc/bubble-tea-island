ALTER TABLE hosted_events ADD COLUMN door_price TEXT DEFAULT '';
ALTER TABLE hosted_events ADD COLUMN door_seats INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS reservations (id INTEGER PRIMARY KEY AUTOINCREMENT, event_id INTEGER NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, diet TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')), UNIQUE(event_id, email));
