import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

const botToken = process.env.TELEGRAM_BOT_TOKEN;
const webhookUrl = process.env.TELEGRAM_WEBHOOK_URL;
const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
const appUrl = process.env.MINI_APP_URL;

if (!botToken || !webhookUrl || !webhookSecret || !appUrl) {
  console.error('Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_URL, TELEGRAM_WEBHOOK_SECRET, and MINI_APP_URL in your local environment.');
  process.exit(1);
}
if (!/^https:\/\//i.test(webhookUrl) || !/^https:\/\//i.test(appUrl)) throw new Error('Both URLs must use HTTPS.');
if (!/^[A-Za-z0-9_-]{1,256}$/.test(webhookSecret)) throw new Error('Webhook secret must use Telegram-supported characters and be 1–256 characters.');

const rl = createInterface({ input: stdin, output: stdout });
try {
  const confirm = await rl.question(`This will set the Telegram webhook for the bot to ${webhookUrl}. Continue? (yes/no) `);
  if (confirm.trim().toLowerCase() !== 'yes') process.exit(0);
} finally { rl.close(); }

async function call(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(`Telegram ${method} failed: ${result.description || response.status}`);
  return result.result;
}

await call('setWebhook', {
  url: webhookUrl,
  secret_token: webhookSecret,
  allowed_updates: ['message', 'callback_query'],
  drop_pending_updates: false
});
await call('setMyCommands', { commands: [
  { command: 'start', description: 'Открыть DropSpin Mini App' },
  { command: 'app', description: 'Открыть DropSpin Mini App' },
  { command: 'help', description: 'Помощь' }
] });
await call('setChatMenuButton', {
  menu_button: { type: 'web_app', text: 'Открыть DropSpin', web_app: { url: appUrl } }
});
console.log('Webhook, bot commands, and Mini App menu button configured.');
