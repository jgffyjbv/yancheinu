-- The website's small database (Cloudflare D1): visitor counts, the messages sent from the Contact page,
-- and the wrong-password counter.
-- Safe to run again at any time; it only creates what is missing.
--   npx wrangler d1 execute yancheinu-stats --remote --file worker/schema.sql

CREATE TABLE IF NOT EXISTS daily (
  day TEXT PRIMARY KEY,            -- YYYY-MM-DD, Brooklyn time
  views INTEGER NOT NULL DEFAULT 0,
  visitors INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS views (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
);

-- where visitors came from ("src"), what they used ("dev") and which country ("cc"); counted once per visitor per day
CREATE TABLE IF NOT EXISTS tally (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind, name)
);

-- one scrambled mark per browser per day, so a visitor is counted once; cleared after a few days
CREATE TABLE IF NOT EXISTS uniq (
  day TEXT NOT NULL,
  vid TEXT NOT NULL,
  PRIMARY KEY (day, vid)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS ratelimit (
  key TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  exp INTEGER NOT NULL
);

-- Every message sent from the Contact page, kept even when the email about it fails (worker/contact.js).
-- Shown to the owner in /admin → Messages.
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,                  -- when it arrived, in milliseconds since 1970
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  interest TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  spam INTEGER NOT NULL DEFAULT 0,      -- 1 = looked like advertising or a robot: kept, but not emailed
  mail TEXT NOT NULL DEFAULT ''         -- what happened to the email: sent / failed: … / not emailed: …
);
CREATE INDEX IF NOT EXISTS messages_by_time ON messages (spam, at);

-- Every booking made on the Book an Appointment page (Cal.com tells the page; the page tells worker/booking.js).
-- Emailed to the owner with a calendar invitation, and shown in /admin → Bookings.
CREATE TABLE IF NOT EXISTS bookings (
  uid TEXT PRIMARY KEY,                 -- Cal.com's booking id
  at INTEGER NOT NULL,                  -- when the website heard about it, in milliseconds since 1970
  choice TEXT NOT NULL DEFAULT '',      -- the card chosen on the page (e.g. "1:1 Coaching Session")
  title TEXT NOT NULL DEFAULT '',
  start TEXT NOT NULL,                  -- ISO time
  end_at TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  verified INTEGER NOT NULL DEFAULT 0,  -- 1 = Cal.com confirmed the booking exists
  mail TEXT NOT NULL DEFAULT ''         -- sent / failed: … / not emailed: …
);
CREATE INDEX IF NOT EXISTS bookings_by_start ON bookings (start);
