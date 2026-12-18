
import Database from "better-sqlite3";
import path from "node:path";

const dbPath = path.join(__dirname, "habitflow.sqlite");
const db = new Database(dbPath);

db.pragma("foreign_keys = ON");

// Создаём основные таблицы
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    telegram_id INTEGER PRIMARY KEY,
    first_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS habits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '✨',
    time TEXT NOT NULL DEFAULT '12:00',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (telegram_id) REFERENCES users(telegram_id)
      ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS habit_completions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    habit_id INTEGER NOT NULL,
    completion_date TEXT NOT NULL,
    FOREIGN KEY (habit_id) REFERENCES habits(id)
      ON DELETE CASCADE,
    UNIQUE (habit_id, completion_date)
  );
`);

// Проверяем существующие столбцы пользователей
const userColumns = db.prepare(
  "PRAGMA table_info(users)"
).all() as Array<{ name: string }>;

// Добавляем часовой пояс, если его ещё нет
if (!userColumns.some(column => column.name === "timezone")) {
  db.exec(`
    ALTER TABLE users
    ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC'
  `);
}

// Проверяем столбцы привычек
const habitColumns = db.prepare(
  "PRAGMA table_info(habits)"
).all() as Array<{ name: string }>;

// Добавляем расписание, если его ещё нет
if (!habitColumns.some(column => column.name === "days")) {
  db.exec(`
    ALTER TABLE habits
    ADD COLUMN days TEXT NOT NULL
    DEFAULT '["1","2","3","4","5","6","7"]'
  `);
}

// Журнал отправленных напоминаний
db.exec(`
  CREATE TABLE IF NOT EXISTS notification_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    habit_id INTEGER NOT NULL,
    reminder_date TEXT NOT NULL,
    sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (habit_id) REFERENCES habits(id)
      ON DELETE CASCADE,
    UNIQUE (habit_id, reminder_date)
  );
`);

console.log("HabitFlow database initialized");

export default db;
