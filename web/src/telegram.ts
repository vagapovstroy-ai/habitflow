
declare global {
  interface Window {
    Telegram?: {
      WebApp: {
        ready: () => void;
        expand: () => void;
        initData: string;
        initDataUnsafe: {
          user?: {
            id: number;
            first_name: string;
            username?: string;
          };
        };
      };
    };
  }
}

const webApp = window.Telegram?.WebApp;

export function initTelegram() {
  if (!webApp) return null;

  webApp.ready();
  webApp.expand();

  return webApp;
}

export function getTelegramInitData() {
  return webApp?.initData ?? "";
}

export function getTelegramUser() {
  return webApp?.initDataUnsafe.user ?? null;
}

// Получить часовой пояс устройства
export function getUserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
