# Запуск Telegram-бота DropSpin

Этот пакет добавляет рабочие команды бота `/start`, `/app`, `/help` и кнопку открытия Mini App в меню Telegram. Webhook работает как отдельный Cloudflare Worker, чтобы не смешивать обработчик Telegram updates с API Mini App.

## Важно: это ещё не полный запуск приложения

В текущем репозитории есть большой HTML-файл в корне и серверный каркас в ветке `copilot/cloudflare-backend`. Worker-бот может открыть HTTPS-ссылку на Mini App, но для реальной работы продукта сначала нужно развернуть Mini App/основной backend, связать клиент с API и проверить начисления. Пока эта интеграция не завершена, не используйте показанные в UI игровые балансы как реальные средства и не обещайте пользователям выплаты.

## Развернуть Worker бота

1. Создайте бота через `@BotFather` командой `/newbot`. Токен никому не отправляйте.
2. Разверните Mini App на HTTPS и настройте его домен в BotFather. Ссылка Mini App должна быть на актуальный опубликованный фронтенд.
3. Установите Node.js и зависимости репозитория: `npm install`.
4. В `wrangler.bot.toml` замените `MINI_APP_URL` на реальный HTTPS URL Mini App.
5. Создайте случайный webhook secret локально: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Сохраните значение приватно.
6. Разверните worker бота: `npx wrangler deploy --config wrangler.bot.toml`.
7. Добавьте секреты для этого Worker:
   - `npx wrangler secret put TELEGRAM_BOT_TOKEN --config wrangler.bot.toml`
   - `npx wrangler secret put TELEGRAM_WEBHOOK_SECRET --config wrangler.bot.toml`
8. Снова выполните deploy после установки переменных, если CLI запросит это.
9. Настройте Telegram webhook, меню и команды из локальной командной строки (значения секретов не добавлять в Git):

```bash
TELEGRAM_BOT_TOKEN='ваш-токен-локально' \
TELEGRAM_WEBHOOK_URL='https://ваш-bot-worker.workers.dev/telegram/webhook' \
TELEGRAM_WEBHOOK_SECRET='тот-же-секрет' \
MINI_APP_URL='https://ваш-домен/' \
node scripts/configure-telegram-bot.mjs
```

Скрипт спросит подтверждение перед настройкой webhook. Успешный ответ означает, что Telegram принял webhook, команды и кнопку меню. Проверьте `/health`, затем отправьте боту `/start` и нажмите «Открыть DropSpin».

## Управление ботом

Текущая версия отвечает на `/start` и `/app`, показывает `/help`, задаёт меню-кнопку Mini App и принимает callback query. Бот не хранит данные игры и не переводит деньги. Баланс и выплаты должен обслуживать отдельный API Worker. Для безопасности токен бота хранится только в Cloudflare Secrets и локальном окружении при первоначальной настройке.

## Требования для Telegram Mini App

- URL должен быть публичным HTTPS URL; `localhost` Telegram-пользователям недоступен.
- В Mini App вызов `Telegram.WebApp.ready()` должен происходить после загрузки интерфейса.
- Авторизация пользователя должна идти через `Telegram.WebApp.initData`, проверяемый сервером. Не доверяйте `initDataUnsafe` как доказательству личности.
- Настройте URL Mini App также в BotFather. Кнопка меню бота открывает тот же URL.
- Один Telegram bot token может иметь только один активный webhook. Если у токена уже настроен webhook другим сервисом, новая настройка заменит его.
