import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import dotenv from "dotenv";
import { createHmac, timingSafeEqual } from "node:crypto";
import db from "./database";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;
const token = process.env.TELEGRAM_BOT_TOKEN;

const WEB_APP_URL =
  process.env.WEB_APP_URL ||
  "https://verbose-goldfish-r7rj56w6prw935gjv-5173.app.github.dev/";

app.use(cors());
app.use(express.json());

type TelegramUser = {
  id: number;
  first_name?: string;
};

type AuthenticatedRequest = Request & {
  telegramUser?: TelegramUser;
};

const ALL_DAYS = ["1", "2", "3", "4", "5", "6", "7"];

function normalizeDays(value: unknown): string[] | null {
  if (value === undefined) return [...ALL_DAYS];
  if (!Array.isArray(value)) return null;

  const days = [...new Set(value.map(String))];

  if (
    days.length === 0 ||
    days.some(day => !ALL_DAYS.includes(day))
  ) {
    return null;
  }

  return days.sort();
}

function getTodayWeekday(): string {
  const day = new Date().getUTCDay();
  return String(day === 0 ? 7 : day);
}

function parseDays(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    return normalizeDays(parsed) || [...ALL_DAYS];
  } catch {
    return [...ALL_DAYS];
  }
}

app.get("/", (_req, res) => {
  res.json({ message: "HabitFlow server is running!" });
});

app.get("/health", (_req, res) => {
  res.json({ status: "ok", app: "HabitFlow" });
});

// Проверка подлинности данных Telegram
function verifyTelegramData(initData: string): TelegramUser | null {
  if (!token || !initData) return null;

  try {
    const params = new URLSearchParams(initData);
    const receivedHash = params.get("hash");

    if (!receivedHash) return null;

    params.delete("hash");

    const dataCheckString = [...params.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${value}`)
      .join("\n");

    const secretKey = createHmac("sha256", "WebAppData")
      .update(token)
      .digest();

    const calculatedHash = createHmac("sha256", secretKey)
      .update(dataCheckString)
      .digest("hex");

    const received = Buffer.from(receivedHash, "hex");
    const calculated = Buffer.from(calculatedHash, "hex");

    if (
      received.length !== calculated.length ||
      !timingSafeEqual(received, calculated)
    ) {
      return null;
    }

    const authDate = Number(params.get("auth_date"));
    const now = Math.floor(Date.now() / 1000);

    if (!authDate || now - authDate > 86400 || authDate > now + 60) {
      return null;
    }

    const userText = params.get("user");
    if (!userText) return null;

    const user = JSON.parse(userText) as TelegramUser;

    if (!user.id) return null;

    return user;
  } catch {
    return null;
  }
}

// Авторизация Telegram
function authenticateTelegram(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("tma ")) {
    res.status(401).json({ error: "Telegram authorization required" });
    return;
  }

  const user = verifyTelegramData(authorization.slice(4));

  if (!user) {
    res.status(401).json({ error: "Invalid or expired Telegram data" });
    return;
  }

  (req as AuthenticatedRequest).telegramUser = user;

  db.prepare(`
    INSERT INTO users (telegram_id, first_name)
    VALUES (?, ?)
    ON CONFLICT(telegram_id)
    DO UPDATE SET first_name = excluded.first_name
  `).run(user.id, user.first_name || "");

  // Сохраняем часовой пояс пользователя
  const timezoneHeader = req.headers["x-timezone"];

  if (typeof timezoneHeader === "string") {
    try {
      new Intl.DateTimeFormat("en-US", {
        timeZone: timezoneHeader,
      });

      db.prepare(`
        UPDATE users
        SET timezone = ?
        WHERE telegram_id = ?
      `).run(timezoneHeader, user.id);

    } catch {
      console.warn("Invalid user timezone:", timezoneHeader);
    }
  }

  next();
}

app.use("/api", authenticateTelegram);

// Получить привычки на сегодня
app.get("/api/habits", (req, res) => {
  const user = (req as AuthenticatedRequest).telegramUser!;
  const today = new Date().toISOString().slice(0, 10);
  const weekday = getTodayWeekday();

  const rows = db.prepare(`
    SELECT
      habits.id,
      habits.name,
      habits.emoji,
      habits.time,
      habits.days,
      CASE
        WHEN habit_completions.id IS NULL THEN 0
        ELSE 1
      END AS done
    FROM habits
    LEFT JOIN habit_completions
      ON habits.id = habit_completions.habit_id
      AND habit_completions.completion_date = ?
    WHERE habits.telegram_id = ?
    ORDER BY habits.id DESC
  `).all(today, user.id) as Array<{
    id: number;
    name: string;
    emoji: string;
    time: string;
    days: string;
    done: number;
  }>;

  const habits = rows
    .map(habit => ({
      ...habit,
      days: parseDays(habit.days),
    }))
    .filter(habit => habit.days.includes(weekday));

  res.json(habits);
});

// История и статистика за 7 или 30 дней
app.get("/api/history", (req, res) => {
  const user = (req as AuthenticatedRequest).telegramUser!;

  const requestedDays = Number(req.query.days || 7);
  const days = requestedDays === 30 ? 30 : 7;

  const totalHabits = (
    db.prepare(`
      SELECT COUNT(*) AS count
      FROM habits
      WHERE telegram_id = ?
    `).get(user.id) as { count: number }
  ).count;

  const completionRows = db.prepare(`
    SELECT
      habit_completions.completion_date AS date,
      COUNT(*) AS completed
    FROM habit_completions
    INNER JOIN habits
      ON habits.id = habit_completions.habit_id
    WHERE habits.telegram_id = ?
      AND habit_completions.completion_date >= ?
      AND habit_completions.completion_date <= ?
    GROUP BY habit_completions.completion_date
  `).all(
    user.id,
    getDateOffset(days - 1),
    new Date().toISOString().slice(0, 10)
  ) as Array<{ date: string; completed: number }>;

  const completionMap = new Map(
    completionRows.map(row => [row.date, row.completed])
  );

  const history = [];

  for (let i = days - 1; i >= 0; i--) {
    const date = getDateOffset(i);
    const completed = completionMap.get(date) || 0;

    const progress = totalHabits > 0
      ? Math.round((completed / totalHabits) * 100)
      : 0;

    history.push({
      date,
      completed,
      total: totalHabits,
      progress,
    });
  }

  res.json({
    days,
    totalHabits,
    history,
  });
});

// Получить дату с отступом в днях (UTC)
function getDateOffset(offset: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}

// Добавить привычку
app.post("/api/habits", (req, res) => {
  const user = (req as AuthenticatedRequest).telegramUser!;
  const name = String(req.body.name || "").trim();
  const emoji = String(req.body.emoji || "✨");
  const time = String(req.body.time || "12:00");
  const days = normalizeDays(req.body.days);

  if (!name || name.length > 80) {
    res.status(400).json({ error: "Name must be 1–80 characters" });
    return;
  }

  if (!days) {
    res.status(400).json({ error: "Select at least one valid weekday" });
    return;
  }

  const result = db.prepare(`
    INSERT INTO habits (telegram_id, name, emoji, time, days)
    VALUES (?, ?, ?, ?, ?)
  `).run(user.id, name, emoji, time, JSON.stringify(days));

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    name,
    emoji,
    time,
    days,
    done: 0,
  });
});

// Изменить привычку
app.patch("/api/habits/:id", (req, res) => {
  const user = (req as AuthenticatedRequest).telegramUser!;
  const id = Number(req.params.id);

  const habit = db.prepare(`
    SELECT id, days FROM habits
    WHERE id = ? AND telegram_id = ?
  `).get(id, user.id) as { id: number; days: string } | undefined;

  if (!habit) {
    res.status(404).json({ error: "Habit not found" });
    return;
  }

  const name = String(req.body.name || "").trim();
  const emoji = String(req.body.emoji || "✨");
  const time = String(req.body.time || "12:00");
  const days = req.body.days === undefined
    ? parseDays(habit.days)
    : normalizeDays(req.body.days);

  if (!name || name.length > 80) {
    res.status(400).json({ error: "Name must be 1–80 characters" });
    return;
  }

  if (!days) {
    res.status(400).json({ error: "Select at least one valid weekday" });
    return;
  }

  db.prepare(`
    UPDATE habits
    SET name = ?, emoji = ?, time = ?, days = ?
    WHERE id = ? AND telegram_id = ?
  `).run(name, emoji, time, JSON.stringify(days), id, user.id);

  res.json({ success: true, days });
});

// Удалить привычку
app.delete("/api/habits/:id", (req, res) => {
  const user = (req as AuthenticatedRequest).telegramUser!;
  const id = Number(req.params.id);

  const result = db.prepare(`
    DELETE FROM habits
    WHERE id = ? AND telegram_id = ?
  `).run(id, user.id);

  if (result.changes === 0) {
    res.status(404).json({ error: "Habit not found" });
    return;
  }

  res.json({ success: true });
});

// Отметить или отменить выполнение привычки
app.post("/api/habits/:id/complete", (req, res) => {
  const user = (req as AuthenticatedRequest).telegramUser!;
  const id = Number(req.params.id);
  const today = new Date().toISOString().slice(0, 10);

  const habit = db.prepare(`
    SELECT id FROM habits
    WHERE id = ? AND telegram_id = ?
  `).get(id, user.id);

  if (!habit) {
    res.status(404).json({ error: "Habit not found" });
    return;
  }

  const existing = db.prepare(`
    SELECT id FROM habit_completions
    WHERE habit_id = ? AND completion_date = ?
  `).get(id, today);

  if (existing) {
    db.prepare(`
      DELETE FROM habit_completions
      WHERE habit_id = ? AND completion_date = ?
    `).run(id, today);

    res.json({ done: false });
  } else {
    db.prepare(`
      INSERT INTO habit_completions (habit_id, completion_date)
      VALUES (?, ?)
    `).run(id, today);

    res.json({ done: true });
  }
});

// Запросы к Telegram API
async function telegramRequest(method: string, body: object) {
  if (!token) throw new Error("Telegram token is missing");

  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );

  return response.json();
}

// Запуск Telegram-бота
async function startTelegramBot() {
  if (!token) {
    console.log("Telegram token not configured");
    return;
  }

  console.log("Telegram bot started");

  let offset = 0;

  while (true) {
    try {
      const data = await telegramRequest("getUpdates", {
        offset,
        timeout: 25,
      }) as {
        ok: boolean;
        result?: Array<{
          update_id: number;
          message?: {
            chat: { id: number };
            text?: string;
          };
        }>;
      };

      if (!data.ok || !data.result) continue;

      for (const update of data.result) {
        offset = update.update_id + 1;
        const message = update.message;

        if (message?.text === "/start") {
          await telegramRequest("sendMessage", {
            chat_id: message.chat.id,
            text: "Добро пожаловать в HabitFlow! Твои привычки ждут тебя 🚀",
            reply_markup: {
              inline_keyboard: [[
                {
                  text: "🚀 Открыть HabitFlow",
                  web_app: { url: WEB_APP_URL },
                },
              ]],
            },
          });
        }
      }
    } catch (error) {
      console.error("Telegram error:", error);
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
  }
}

app.listen(PORT, () => {
  console.log(`HabitFlow server running on port ${PORT}`);
  void startTelegramBot();
});