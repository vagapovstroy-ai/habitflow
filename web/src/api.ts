
import {
  getTelegramInitData,
  getUserTimezone,
} from "./telegram";

const API_URL =
  "https://verbose-goldfish-r7rj56w6prw935gjv-3001.app.github.dev";

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const initData = getTelegramInitData();

  if (!initData) {
    throw new Error(
      "Открой HabitFlow через кнопку в Telegram, чтобы войти."
    );
  }

  const response = await fetch(`${API_URL}/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `tma ${initData}`,
      "X-Timezone": getUserTimezone(),
      ...options.headers,
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Ошибка сервера");
  }

  return response.json() as Promise<T>;
}

export type Habit = {
  id: number;
  name: string;
  emoji: string;
  time: string;
  days: string[];
  done: boolean | number;
};

export type HistoryDay = {
  date: string;
  completed: number;
  total: number;
  progress: number;
};

export type HistoryResponse = {
  days: number;
  totalHabits: number;
  history: HistoryDay[];
};

export const habitApi = {
  getHabits: () => request<Habit[]>("/habits"),

  addHabit: (habit: {
    name: string;
    emoji: string;
    time: string;
    days: string[];
  }) =>
    request<Habit>("/habits", {
      method: "POST",
      body: JSON.stringify(habit),
    }),

  updateHabit: (
    id: number,
    habit: {
      name: string;
      emoji: string;
      time: string;
      days: string[];
    }
  ) =>
    request<{ success: boolean; days: string[] }>(`/habits/${id}`, {
      method: "PATCH",
      body: JSON.stringify(habit),
    }),

  deleteHabit: (id: number) =>
    request<{ success: boolean }>(`/habits/${id}`, {
      method: "DELETE",
    }),

  toggleHabit: (id: number) =>
    request<{ done: boolean }>(`/habits/${id}/complete`, {
      method: "POST",
    }),

  getHistory: (days: 7 | 30 = 7) =>
    request<HistoryResponse>(`/history?days=${days}`),
};
