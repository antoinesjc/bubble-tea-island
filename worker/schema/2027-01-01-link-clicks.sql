CREATE TABLE IF NOT EXISTS link_clicks (
  day TEXT NOT NULL,          -- Taipei date, YYYY-MM-DD
  kind TEXT NOT NULL,         -- view | click | signup
  url TEXT NOT NULL,          -- link address (click), where the visitor came from (view), '' (signup)
  label TEXT NOT NULL DEFAULT '',
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind, url)
);
