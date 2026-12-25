-- Newsletter (Taiwan Career Brief) on our own site, replacing Substack
ALTER TABLE subscribers ADD COLUMN brief INTEGER DEFAULT 0;
ALTER TABLE subscribers ADD COLUMN events INTEGER DEFAULT 1;
ALTER TABLE subscribers ADD COLUMN token TEXT DEFAULT '';
ALTER TABLE subscribers ADD COLUMN pending TEXT DEFAULT '';
ALTER TABLE subscribers ADD COLUMN country TEXT DEFAULT '';
ALTER TABLE subscribers ADD COLUMN last_open TEXT DEFAULT '';
ALTER TABLE subscribers ADD COLUMN bounced INTEGER DEFAULT 0;
CREATE TABLE IF NOT EXISTS campaigns (id INTEGER PRIMARY KEY AUTOINCREMENT, subject TEXT NOT NULL DEFAULT '', preheader TEXT DEFAULT '', body TEXT DEFAULT '', audience TEXT DEFAULT 'brief', status TEXT DEFAULT 'draft', slug TEXT DEFAULT '', archive INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')), sent_at TEXT DEFAULT '', recipients INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sends (id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL, subscriber_id INTEGER NOT NULL, email TEXT NOT NULL, resend_id TEXT DEFAULT '', error TEXT DEFAULT '', sent_at TEXT DEFAULT (datetime('now')), opens INTEGER DEFAULT 0, first_open TEXT DEFAULT '', clicks INTEGER DEFAULT 0, first_click TEXT DEFAULT '', UNIQUE (campaign_id, subscriber_id));
CREATE INDEX IF NOT EXISTS sends_campaign ON sends (campaign_id);
