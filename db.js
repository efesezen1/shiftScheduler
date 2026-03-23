const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = path.join(__dirname, 'scheduling.db');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS employees (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    role            TEXT NOT NULL CHECK(role IN ('Junior', 'Senior')),
    hourly_rate     REAL NOT NULL,
    max_weekly_hours REAL NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shifts (
    id                   TEXT PRIMARY KEY,
    start_time           TEXT NOT NULL,
    end_time             TEXT NOT NULL,
    required_role        TEXT NOT NULL CHECK(required_role IN ('Junior', 'Senior')),
    assigned_employee_id TEXT REFERENCES employees(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS availability (
    id           TEXT PRIMARY KEY,
    employee_id  TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    day_of_week  INTEGER NOT NULL CHECK(day_of_week BETWEEN 0 AND 6),
    is_available INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS time_off_requests (
    id          TEXT PRIMARY KEY,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    start_date  TEXT NOT NULL,
    end_date    TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Approved', 'Pending'))
  );
`);

module.exports = db;
