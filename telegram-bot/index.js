const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function telegram(env, method, payload) {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error('TELEGRAM_BOT_TOKEN is not configured');
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) throw new Error(`Telegram API ${method} failed`);
  return result.result;
}

function appKeyboard(appUrl) {
  return { inline_keyboard: [[{ text: 'Открыть DropSpin', web_app: { url: appUrl } }]] };
}

async function handleUpdate(update, env) {
  if (update.message?.chat?.id && typeof update.message.text === 'string') {
    const text = update.message.text.trim();
    if (/^\/(start|app)(?:@\w+)?(?:\s|$)/i.test(text)) {
      await telegram(env, 'sendMessage', {
        chat_id: update.message.chat.id,
        text: 'Добро пожаловать в DropSpin! Откройте приложение кнопкой ниже.',
        reply_markup: appKeyboard(env.MINI_APP_URL)
      });
      return;
    }
    if (/^\/help(?:@\w+)?(?:\s|$)/i.test(text)) {
      await telegram(env, 'sendMessage', {
        chat_id: update.message.chat.id,
        text: 'Команды:\n/start — открыть Mini App\n/app — открыть Mini App\n\nКнопка «Открыть DropSpin» также доступна в меню бота.',
        reply_markup: appKeyboard(env.MINI_APP_URL)
      });
    }
  }

  if (update.callback_query?.id) {
    await telegram(env, 'answerCallbackQuery', { callback_query_id: update.callback_query.id });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health' && request.method === 'GET') return reply({ ok: true });
    if (url.pathname !== '/telegram/webhook' || request.method !== 'POST') return reply({ error: 'Not found' }, 404);

    const received = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
    if (!env.TELEGRAM_WEBHOOK_SECRET || !safeEqual(received, env.TELEGRAM_WEBHOOK_SECRET)) return reply({ error: 'Unauthorized' }, 401);
    if (!env.MINI_APP_URL || !/^https:\/\//i.test(env.MINI_APP_URL)) return reply({ error: 'MINI_APP_URL must be HTTPS' }, 503);

    let update;
    try { update = await request.json(); } catch { return reply({ error: 'Invalid JSON' }, 400); }
    try {
      await handleUpdate(update, env);
      return reply({ ok: true });
    } catch (error) {
      console.error('Telegram update handler failed', error instanceof Error ? error.message : 'unknown error');
      // Acknowledge the update; Telegram should not endlessly retry a broken handler.
      return reply({ ok: true });
    }
  }
};
