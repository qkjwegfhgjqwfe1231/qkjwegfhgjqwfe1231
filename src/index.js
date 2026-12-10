const DEFAULT_CONFIG = {
  general: {
    maintenanceMode: false,
    defaultLang: 'ru',
    supportUrl: 'https://t.me/dropspin_support',
    channelUrl: 'https://t.me/dropspin_news',
    requireChannelSub: false
  },
  rewards: {
    welcomeBonus: 10,
    referralBonusInviter: 15,
    referralBonusInvited: 5,
    videoReward: 50,
    minWithdraw: 100,
    dailyRacePrizes: [500, 250, 100]
  },
  games: {
    wheel: { enabled: true, spinCost: 10, sectors: [0, 5, 10, 15, 25, 50, 100], weights: [30, 25, 20, 12, 8, 4, 1] },
    coinflip: { enabled: true, minBet: 1, maxBet: 1000, multiplier: 1.9, winChance: 48 },
    mines: { enabled: true, minBet: 1, maxBet: 1000, houseEdge: 5 },
    safe: { enabled: true, minBet: 5, maxBet: 500, winChance: 30, multiplier: 3.0 },
    upgrader: { enabled: true, minBet: 1, maxBet: 1000, houseEdge: 5 },
    plinko: { enabled: true, minBet: 1, maxBet: 1000, multipliers: [5, 2, 1.2, 0.5, 0.2, 0.5, 1.2, 2, 5] }
  }
};

const DEFAULT_LOCALES = {
  ru: {
    _name: 'Русский',
    bot_welcome: '👋 Привет, {name}! Добро пожаловать в DropSpin.\n\nКрути колесо, играй в мини-игры, участвуй в гонке дня и выводи награды!',
    bot_btn_play: '🎰 Открыть игру',
    bot_btn_channel: '📢 Наш канал',
    bot_btn_lang: '🌐 Сменить язык',
    bot_ref_invited: '🎉 Вы перешли по приглашению и получили бонус: +{amount}!',
    bot_ref_new: '👥 По вашей ссылке зарегистрировался друг! Ваш бонус: +{amount}.',
    bot_withdraw_approved: '✅ Ваша заявка на вывод #{id} ({amount}) одобрена и отправлена!',
    bot_withdraw_rejected: '❌ Ваша заявка на вывод #{id} ({amount}) отклонена. Средства возвращены на баланс.',
    bot_video_approved: '🎬 Ваше промо-видео одобрено! Начислено +{amount}.',
    bot_video_rejected: '❌ Ваше промо-видео не прошло модерацию.',
    ui_balance: 'Баланс',
    ui_play: 'Играть',
    ui_promo_success: 'Промокод активирован! +{amount}',
    ui_promo_invalid: 'Промокод не найден или закончился',
    ui_promo_used: 'Вы уже активировали этот промокод',
    ui_no_funds: 'Недостаточно средств на балансе',
    ui_withdraw_created: 'Заявка на вывод создана и отправлена на проверку'
  },
  en: {
    _name: 'English',
    bot_welcome: '👋 Hello, {name}! Welcome to DropSpin.\n\nSpin the wheel, play mini-games, climb the daily race and withdraw rewards!',
    bot_btn_play: '🎰 Open App',
    bot_btn_channel: '📢 Channel',
    bot_btn_lang: '🌐 Language',
    bot_ref_invited: '🎉 You joined via referral link and received +{amount}!',
    bot_ref_new: '👥 A friend joined using your link! You received +{amount}.',
    bot_withdraw_approved: '✅ Your withdrawal #{id} ({amount}) has been approved!',
    bot_withdraw_rejected: '❌ Your withdrawal #{id} ({amount}) was rejected. Funds returned to balance.',
    bot_video_approved: '🎬 Your promo video was approved! +{amount} credited.',
    bot_video_rejected: '❌ Your promo video did not pass moderation.',
    ui_balance: 'Balance',
    ui_play: 'Play',
    ui_promo_success: 'Promo code activated! +{amount}',
    ui_promo_invalid: 'Invalid or expired promo code',
    ui_promo_used: 'You have already used this promo code',
    ui_no_funds: 'Insufficient balance',
    ui_withdraw_created: 'Withdrawal request submitted for review'
  }
};

function getDB(env) {
  return env['dropspin-db'] || env.DB;
}

async function getKV(db, key, fallback) {
  const row = await db.prepare('SELECT value FROM kv_store WHERE key = ?').bind(key).first();
  if (!row) {
    await db.prepare('INSERT INTO kv_store (key, value) VALUES (?, ?)').bind(key, JSON.stringify(fallback)).run();
    return fallback;
  }
  return JSON.parse(row.value);
}

async function setKV(db, key, val) {
  await db.prepare('INSERT OR REPLACE INTO kv_store (key, value) VALUES (?, ?)').bind(key, JSON.stringify(val)).run();
}

function translate(locales, config, lang, key, vars = {}) {
  const dict = locales[lang] || locales[config.general.defaultLang] || locales.ru;
  let text = dict[key] || locales.ru[key] || key;
  for (const [k, v] of Object.entries(vars)) {
    text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
}

async function tgApi(token, method, body) {
  return fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then(r => r.json()).catch(() => null);
}

// Проверка подписи Telegram WebApp initData
async function verifyTelegramInitData(initData, botToken) {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');

  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const enc = new TextEncoder();
  const secretKeyData = await crypto.subtle.importKey('raw', enc.encode('WebAppData'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const secretKey = await crypto.subtle.sign('HMAC', secretKeyData, enc.encode(botToken));
  const hmacKey = await crypto.subtle.importKey('raw', secretKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', hmacKey, enc.encode(dataCheckString));
  const hex = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');

  if (hex !== hash) return null;
  try {
    return JSON.parse(params.get('user'));
  } catch {
    return null;
  }
}

async function ensureUser(db, env, tgUser, refId = null) {
  const config = await getKV(db, 'config', DEFAULT_CONFIG);
  const locales = await getKV(db, 'locales', DEFAULT_LOCALES);
  let user = await db.prepare('SELECT * FROM users WHERE tg_id = ?').bind(tgUser.id).first();

  if (!user) {
    const lang = locales[tgUser.language_code] ? tgUser.language_code : config.general.defaultLang;
    const validRef = refId && refId !== tgUser.id ? refId : null;
    const startBal = config.rewards.welcomeBonus + (validRef ? config.rewards.referralBonusInvited : 0);

    await db.prepare('INSERT INTO users (tg_id, username, first_name, lang, balance, ref_by) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(tgUser.id, tgUser.username || '', tgUser.first_name || 'Player', lang, startBal, validRef).run();

    if (startBal > 0) {
      await db.prepare('INSERT INTO transactions (tg_id, type, amount, details) VALUES (?, ?, ?, ?)')
        .bind(tgUser.id, 'bonus', startBal, 'Welcome / Referral').run();
    }

    if (validRef) {
      const inviter = await db.prepare('SELECT * FROM users WHERE tg_id = ?').bind(validRef).first();
      if (inviter && config.rewards.referralBonusInviter > 0) {
        const bonus = config.rewards.referralBonusInviter;
        await db.prepare('UPDATE users SET balance = balance + ? WHERE tg_id = ?').bind(bonus, validRef).run();
        await db.prepare('INSERT INTO transactions (tg_id, type, amount, details) VALUES (?, ?, ?, ?)')
          .bind(validRef, 'referral', bonus, `Ref ${tgUser.id}`).run();
        await tgApi(env.BOT_TOKEN, 'sendMessage', {
          chat_id: validRef,
          text: translate(locales, config, inviter.lang, 'bot_ref_new', { amount: bonus })
        });
      }
    }
    user = await db.prepare('SELECT * FROM users WHERE tg_id = ?').bind(tgUser.id).first();
    return { user, isNew: true, hasRef: Boolean(validRef) };
  }
  return { user, isNew: false, hasRef: false };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    }
  });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return json({ ok: true });

    const url = new URL(request.url);
    const db = getDB(env);
    const adminIds = (env.ADMIN_IDS || '').split(',').map(x => Number(x.trim())).filter(Boolean);

    // 1. Установка вебхука бота (открыть один раз в браузере: /setup-webhook)
    if (url.pathname === '/setup-webhook') {
      const webhookUrl = `${url.origin}/telegram-webhook`;
      const res = await tgApi(env.BOT_TOKEN, 'setWebhook', { url: webhookUrl });
      return json({ webhookUrl, telegramResponse: res });
    }

    // 2. Вебхук Telegram-бота
    if (url.pathname === '/telegram-webhook' && request.method === 'POST') {
      const update = await request.json();
      const config = await getKV(db, 'config', DEFAULT_CONFIG);
      const locales = await getKV(db, 'locales', DEFAULT_LOCALES);

      if (update.message?.text) {
        const msg = update.message;
        const text = msg.text.trim();
        if (text.startsWith('/start')) {
          const match = text.match(/ref_(\d+)/);
          const refId = match ? Number(match[1]) : null;
          const { user, isNew, hasRef } = await ensureUser(db, env, msg.from, refId);

          if (isNew && hasRef && config.rewards.referralBonusInvited > 0) {
            await tgApi(env.BOT_TOKEN, 'sendMessage', {
              chat_id: msg.chat.id,
              text: translate(locales, config, user.lang, 'bot_ref_invited', { amount: config.rewards.referralBonusInvited })
            });
          }

          await tgApi(env.BOT_TOKEN, 'sendMessage', {
            chat_id: msg.chat.id,
            text: translate(locales, config, user.lang, 'bot_welcome', { name: msg.from.first_name || 'Player' }),
            reply_markup: {
              inline_keyboard: [
                [{ text: translate(locales, config, user.lang, 'bot_btn_play'), web_app: { url: env.WEBAPP_URL || url.origin } }],
                [
                  { text: translate(locales, config, user.lang, 'bot_btn_channel'), url: config.general.channelUrl },
                  { text: translate(locales, config, user.lang, 'bot_btn_lang'), callback_data: 'open_langs' }
                ]
              ]
            }
          });
        }
      }

      if (update.callback_query) {
        const cb = update.callback_query;
        if (cb.data === 'open_langs') {
          const buttons = Object.entries(locales).map(([code, dict]) => ({
            text: dict._name || code.toUpperCase(),
            callback_data: `set_lang:${code}`
          }));
          await tgApi(env.BOT_TOKEN, 'answerCallbackQuery', { callback_query_id: cb.id });
          await tgApi(env.BOT_TOKEN, 'sendMessage', {
            chat_id: cb.message.chat.id,
            text: '🌐 Choose language / Выберите язык:',
            reply_markup: { inline_keyboard: [buttons] }
          });
        } else if (cb.data.startsWith('set_lang:')) {
          const lang = cb.data.split(':')[1];
          if (locales[lang]) {
            await db.prepare('UPDATE users SET lang = ? WHERE tg_id = ?').bind(lang, cb.from.id).run();
            await tgApi(env.BOT_TOKEN, 'answerCallbackQuery', { callback_query_id: cb.id, text: '✅ OK' });
            await tgApi(env.BOT_TOKEN, 'editMessageText', {
              chat_id: cb.message.chat.id,
              message_id: cb.message.message_id,
              text: translate(locales, config, lang, 'bot_welcome', { name: cb.from.first_name || 'Player' }),
              reply_markup: {
                inline_keyboard: [
                  [{ text: translate(locales, config, lang, 'bot_btn_play'), web_app: { url: env.WEBAPP_URL || url.origin } }],
                  [
                    { text: translate(locales, config, lang, 'bot_btn_channel'), url: config.general.channelUrl },
                    { text: translate(locales, config, lang, 'bot_btn_lang'), callback_data: 'open_langs' }
                  ]
                ]
              }
            });
          }
        }
      }
      return json({ ok: true });
    }

    // 3. Мини-админка (HTML страница)
    if (url.pathname === '/admin') {
      return new Response(ADMIN_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    // 4. API для Mini App и Админки
    if (url.pathname.startsWith('/api/')) {
      const authHeader = request.headers.get('Authorization') || '';
      const initData = authHeader.replace(/^tma\s+/i, '');
      const tgUser = await verifyTelegramInitData(initData, env.BOT_TOKEN);
      if (!tgUser) return json({ error: 'Unauthorized' }, 401);

      const { user } = await ensureUser(db, env, tgUser);
      if (user.is_banned) return json({ error: 'Account banned' }, 403);

      const config = await getKV(db, 'config', DEFAULT_CONFIG);
      const locales = await getKV(db, 'locales', DEFAULT_LOCALES);
      const isAdmin = adminIds.includes(user.tg_id);

      // Вход и получение состояния игрока
      if (url.pathname === '/api/auth' && request.method === 'POST') {
        const leaders = await db.prepare('SELECT tg_id, username, first_name, daily_points FROM users ORDER BY daily_points DESC LIMIT 10').all();
        return json({
          user,
          isAdmin,
          config: { general: config.general, rewards: config.rewards, games: config.games },
          texts: locales[user.lang] || locales.ru,
          availableLangs: Object.entries(locales).map(([code, d]) => ({ code, name: d._name || code })),
          leaders: leaders.results
        });
      }

      // Смена языка из Mini App
      if (url.pathname === '/api/lang' && request.method === 'POST') {
        const { lang } = await request.json();
        if (!locales[lang]) return json({ error: 'Unknown language' }, 400);
        await db.prepare('UPDATE users SET lang = ? WHERE tg_id = ?').bind(lang, user.tg_id).run();
        return json({ ok: true, texts: locales[lang] });
      }

      // Активация промокода
      if (url.pathname === '/api/promo' && request.method === 'POST') {
        const { code } = await request.json();
        const cleanCode = String(code || '').trim().toUpperCase();
        const promo = await db.prepare('SELECT * FROM promocodes WHERE code = ? AND is_active = 1').bind(cleanCode).first();
        if (!promo || promo.used_count >= promo.max_uses) {
          return json({ error: translate(locales, config, user.lang, 'ui_promo_invalid') }, 400);
        }
        const used = await db.prepare('SELECT 1 FROM promo_uses WHERE tg_id = ? AND code = ?').bind(user.tg_id, cleanCode).first();
        if (used) {
          return json({ error: translate(locales, config, user.lang, 'ui_promo_used') }, 400);
        }
        await db.prepare('INSERT INTO promo_uses (tg_id, code) VALUES (?, ?)').bind(user.tg_id, cleanCode).run();
        await db.prepare('UPDATE promocodes SET used_count = used_count + 1 WHERE code = ?').bind(cleanCode).run();
        await db.prepare('UPDATE users SET balance = balance + ? WHERE tg_id = ?').bind(promo.reward, user.tg_id).run();
        await db.prepare('INSERT INTO transactions (tg_id, type, amount, details) VALUES (?, ?, ?, ?)').bind(user.tg_id, 'promo', promo.reward, cleanCode).run();
        const updated = await db.prepare('SELECT balance FROM users WHERE tg_id = ?').bind(user.tg_id).first();
        return json({ ok: true, reward: promo.reward, balance: updated.balance });
      }

      // Игра: Колесо
      if (url.pathname === '/api/games/wheel' && request.method === 'POST') {
        const g = config.games.wheel;
        if (!g.enabled || config.general.maintenanceMode) return json({ error: 'Game disabled' }, 400);
        if (user.balance < g.spinCost) return json({ error: translate(locales, config, user.lang, 'ui_no_funds') }, 400);

        const totalWeight = g.weights.reduce((a, b) => a + b, 0);
        let rnd = Math.random() * totalWeight;
        let sectorIndex = 0;
        for (let i = 0; i < g.weights.length; i++) {
          if (rnd < g.weights[i]) { sectorIndex = i; break; }
          rnd -= g.weights[i];
        }
        const win = g.sectors[sectorIndex] || 0;
        const delta = win - g.spinCost;

        await db.prepare('UPDATE users SET balance = balance + ?, daily_points = daily_points + ? WHERE tg_id = ?')
          .bind(delta, g.spinCost, user.tg_id).run();
        await db.prepare('INSERT INTO transactions (tg_id, type, amount, details) VALUES (?, ?, ?, ?)')
          .bind(user.tg_id, 'wheel', delta, `Sector #${sectorIndex}`).run();
        const updated = await db.prepare('SELECT balance, daily_points FROM users WHERE tg_id = ?').bind(user.tg_id).first();
        return json({ ok: true, sectorIndex, win, balance: updated.balance, daily_points: updated.daily_points });
      }

      // Игра: Орёл и Решка
      if (url.pathname === '/api/games/coinflip' && request.method === 'POST') {
        const g = config.games.coinflip;
        const { bet, side } = await request.json();
        const b = Number(bet);
        if (!g.enabled || config.general.maintenanceMode) return json({ error: 'Game disabled' }, 400);
        if (b < g.minBet || b > g.maxBet || user.balance < b) return json({ error: 'Invalid bet' }, 400);

        const isWin = Math.random() * 100 < g.winChance;
        const resultSide = isWin ? side : (side === 'heads' ? 'tails' : 'heads');
        const win = isWin ? Number((b * g.multiplier).toFixed(2)) : 0;
        const delta = win - b;

        await db.prepare('UPDATE users SET balance = balance + ?, daily_points = daily_points + ? WHERE tg_id = ?')
          .bind(delta, b, user.tg_id).run();
        await db.prepare('INSERT INTO transactions (tg_id, type, amount, details) VALUES (?, ?, ?, ?)')
          .bind(user.tg_id, 'coinflip', delta, `${side} -> ${resultSide}`).run();
        const updated = await db.prepare('SELECT balance, daily_points FROM users WHERE tg_id = ?').bind(user.tg_id).first();
        return json({ ok: true, isWin, resultSide, win, balance: updated.balance, daily_points: updated.daily_points });
      }

      // Заявка на вывод
      if (url.pathname === '/api/withdraw' && request.method === 'POST') {
        const { amount, target } = await request.json();
        const amt = Number(amount);
        if (amt < config.rewards.minWithdraw || user.balance < amt || !target) {
          return json({ error: 'Invalid withdraw amount or target' }, 400);
        }
        await db.prepare('UPDATE users SET balance = balance - ? WHERE tg_id = ?').bind(amt, user.tg_id).run();
        const res = await db.prepare('INSERT INTO withdrawals (tg_id, amount, target) VALUES (?, ?, ?)').bind(user.tg_id, amt, String(target)).run();
        await db.prepare('INSERT INTO transactions (tg_id, type, amount, details) VALUES (?, ?, ?, ?)').bind(user.tg_id, 'withdraw_hold', -amt, String(target)).run();

        for (const aid of adminIds) {
          await tgApi(env.BOT_TOKEN, 'sendMessage', {
            chat_id: aid,
            text: `💸 Новая заявка на вывод #${res.meta.last_row_id}\nИгрок: ${user.first_name} (@${user.username || user.tg_id})\nСумма: ${amt}\nРеквизиты: ${target}`
          });
        }
        const updated = await db.prepare('SELECT balance FROM users WHERE tg_id = ?').bind(user.tg_id).first();
        return json({ ok: true, balance: updated.balance });
      }

      // Заявка на промо-видео
      if (url.pathname === '/api/video' && request.method === 'POST') {
        const { videoUrl } = await request.json();
        if (!videoUrl) return json({ error: 'URL required' }, 400);
        const res = await db.prepare('INSERT INTO promo_videos (tg_id, url, reward) VALUES (?, ?, ?)')
          .bind(user.tg_id, String(videoUrl), config.rewards.videoReward).run();
        for (const aid of adminIds) {
          await tgApi(env.BOT_TOKEN, 'sendMessage', {
            chat_id: aid,
            text: `🎬 Новое промо-видео #${res.meta.last_row_id}\nИгрок: ${user.first_name} (${user.tg_id})\nСсылка: ${videoUrl}`
          });
        }
        return json({ ok: true });
      }

      // === АДМИН API ===
      if (url.pathname.startsWith('/api/admin/')) {
        if (!isAdmin) return json({ error: 'Forbidden' }, 403);

        if (url.pathname === '/api/admin/overview' && request.method === 'GET') {
          const withdrawals = await db.prepare('SELECT * FROM withdrawals ORDER BY id DESC LIMIT 50').all();
          const videos = await db.prepare('SELECT * FROM promo_videos ORDER BY id DESC LIMIT 50').all();
          const promos = await db.prepare('SELECT * FROM promocodes').all();
          const stats = await db.prepare('SELECT COUNT(*) as usersCount, SUM(balance) as totalBalance FROM users').first();
          return json({ config, locales, withdrawals: withdrawals.results, videos: videos.results, promos: promos.results, stats });
        }

        if (url.pathname === '/api/admin/save-config' && request.method === 'POST') {
          const { newConfig, newLocales } = await request.json();
          if (newConfig) await setKV(db, 'config', newConfig);
          if (newLocales) await setKV(db, 'locales', newLocales);
          return json({ ok: true });
        }

        if (url.pathname === '/api/admin/promo' && request.method === 'POST') {
          const { code, reward, max_uses, is_active } = await request.json();
          await db.prepare('INSERT OR REPLACE INTO promocodes (code, reward, max_uses, is_active) VALUES (?, ?, ?, ?)')
            .bind(String(code).toUpperCase().trim(), Number(reward), Number(max_uses), is_active ? 1 : 0).run();
          return json({ ok: true });
        }

        if (url.pathname === '/api/admin/withdraw' && request.method === 'POST') {
          const { id, action } = await request.json();
          const w = await db.prepare('SELECT * FROM withdrawals WHERE id = ?').bind(id).first();
          if (!w || w.status !== 'pending') return json({ error: 'Not pending' }, 400);
          const targetUser = await db.prepare('SELECT * FROM users WHERE tg_id = ?').bind(w.tg_id).first();

          if (action === 'approve') {
            await db.prepare("UPDATE withdrawals SET status = 'approved' WHERE id = ?").bind(id).run();
            if (targetUser) {
              await tgApi(env.BOT_TOKEN, 'sendMessage', {
                chat_id: w.tg_id,
                text: translate(locales, config, targetUser.lang, 'bot_withdraw_approved', { id: w.id, amount: w.amount })
              });
            }
          } else {
            await db.prepare("UPDATE withdrawals SET status = 'rejected' WHERE id = ?").bind(id).run();
            await db.prepare('UPDATE users SET balance = balance + ? WHERE tg_id = ?').bind(w.amount, w.tg_id).run();
            if (targetUser) {
              await tgApi(env.BOT_TOKEN, 'sendMessage', {
                chat_id: w.tg_id,
                text: translate(locales, config, targetUser.lang, 'bot_withdraw_rejected', { id: w.id, amount: w.amount })
              });
            }
          }
          return json({ ok: true });
        }

        if (url.pathname === '/api/admin/video' && request.method === 'POST') {
          const { id, action } = await request.json();
          const v = await db.prepare('SELECT * FROM promo_videos WHERE id = ?').bind(id).first();
          if (!v || v.status !== 'pending') return json({ error: 'Not pending' }, 400);
          const targetUser = await db.prepare('SELECT * FROM users WHERE tg_id = ?').bind(v.tg_id).first();

          if (action === 'approve') {
            await db.prepare("UPDATE promo_videos SET status = 'approved' WHERE id = ?").bind(id).run();
            await db.prepare('UPDATE users SET balance = balance + ? WHERE tg_id = ?').bind(v.reward, v.tg_id).run();
            if (targetUser) {
              await tgApi(env.BOT_TOKEN, 'sendMessage', {
                chat_id: v.tg_id,
                text: translate(locales, config, targetUser.lang, 'bot_video_approved', { amount: v.reward })
              });
            }
          } else {
            await db.prepare("UPDATE promo_videos SET status = 'rejected' WHERE id = ?").bind(id).run();
            if (targetUser) {
              await tgApi(env.BOT_TOKEN, 'sendMessage', {
                chat_id: v.tg_id,
                text: translate(locales, config, targetUser.lang, 'bot_video_rejected')
              });
            }
          }
          return json({ ok: true });
        }

        if (url.pathname === '/api/admin/user' && request.method === 'POST') {
          const { tg_id, addBalance, is_banned } = await request.json();
          const target = await db.prepare('SELECT * FROM users WHERE tg_id = ?').bind(Number(tg_id)).first();
          if (!target) return json({ error: 'User not found' }, 404);
          if (addBalance) {
            await db.prepare('UPDATE users SET balance = balance + ? WHERE tg_id = ?').bind(Number(addBalance), target.tg_id).run();
          }
          if (typeof is_banned === 'boolean') {
            await db.prepare('UPDATE users SET is_banned = ? WHERE tg_id = ?').bind(is_banned ? 1 : 0, target.tg_id).run();
          }
          const updated = await db.prepare('SELECT * FROM users WHERE tg_id = ?').bind(target.tg_id).first();
          return json({ ok: true, user: updated });
        }
      }
    }

    return new Response('DropSpin Backend Running', { status: 200 });
  }
};

const ADMIN_HTML = `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DropSpin Admin</title>
  <script src="https://telegram.org/js/telegram-web-app.js"></script>
  <style>
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 16px; }
    .tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
    .tab { background: #1e293b; border: 1px solid #334155; color: #fff; padding: 8px 14px; border-radius: 8px; cursor: pointer; }
    .tab.active { background: #3b82f6; border-color: #3b82f6; }
    .card { background: #1e293b; border-radius: 12px; padding: 16px; margin-bottom: 16px; }
    input, textarea, select { width: 100%; box-sizing: border-box; background: #0f172a; color: #fff; border: 1px solid #334155; border-radius: 8px; padding: 8px; margin: 4px 0 12px; }
    button.btn { background: #22c55e; color: #000; font-weight: bold; border: none; padding: 10px 16px; border-radius: 8px; cursor: pointer; }
    button.danger { background: #ef4444; color: #fff; }
    .row { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #334155; padding: 8px 0; gap: 8px; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <h2>⚙️ Мини-админка DropSpin</h2>
  <div id="stats" class="card">Загрузка...</div>

  <div class="tabs">
    <button class="tab active" onclick="showTab('settings', this)">Настройки и Награды</button>
    <button class="tab" onclick="showTab('langs', this)">Тексты и Языки</button>
    <button class="tab" onclick="showTab('requests', this)">Выводы и Видео</button>
    <button class="tab" onclick="showTab('promos', this)">Промокоды и Игроки</button>
  </div>

  <div id="tab-settings" class="card">
    <h3>Основные настройки и награды</h3>
    <label>Техработы (вкл/выкл игр)</label>
    <select id="cfg-maint"><option value="false">Выключены (Игры работают)</option><option value="true">Включены (Пауза)</option></select>
    <label>Язык по умолчанию</label>
    <input id="cfg-lang" />
    <label>Ссылка на канал</label>
    <input id="cfg-channel" />
    <label>Стартовый бонус новичку</label>
    <input type="number" id="cfg-welcome" />
    <label>Бонус пригласившему (Рефереру)</label>
    <input type="number" id="cfg-ref-inviter" />
    <label>Бонус приглашённому другу</label>
    <input type="number" id="cfg-ref-invited" />
    <label>Награда за промо-видео</label>
    <input type="number" id="cfg-video" />
    <label>Минимальный вывод</label>
    <input type="number" id="cfg-min-w" />
    <label>Цена прокрута Колеса</label>
    <input type="number" id="cfg-wheel-cost" />
    <button class="btn" onclick="saveAll()">💾 Сохранить настройки</button>
  </div>

  <div id="tab-langs" class="card hidden">
    <h3>Переводы и тексты бота / приложения</h3>
    <div style="display:flex; gap:8px; margin-bottom:12px;">
      <select id="lang-select" onchange="renderLangEditor()"></select>
      <button class="tab" onclick="addNewLang()">+ Новый язык</button>
    </div>
    <div id="lang-fields"></div>
    <button class="btn" onclick="saveAll()">💾 Сохранить переводы</button>
  </div>

  <div id="tab-requests" class="card hidden">
    <h3>Заявки на вывод</h3>
    <div id="withdraw-list"></div>
    <h3>Промо-видео</h3>
    <div id="video-list"></div>
  </div>

  <div id="tab-promos" class="card hidden">
    <h3>Создать промокод</h3>
    <input id="promo-code" placeholder="Код (например START50)" />
    <input type="number" id="promo-reward" placeholder="Сумма награды" />
    <input type="number" id="promo-uses" placeholder="Макс. активаций" />
    <button class="btn" onclick="createPromo()">Создать промокод</button>
    <div id="promo-list" style="margin-top:12px;"></div>
    <hr style="border-color:#334155; margin:16px 0;" />
    <h3>Управление игроком</h3>
    <input type="number" id="usr-id" placeholder="Telegram ID игрока" />
    <input type="number" id="usr-bal" placeholder="Начислить/списать (например 50 или -20)" />
    <button class="btn" onclick="updateUser()">Применить к игроку</button>
  </div>

<script>
  const tg = window.Telegram?.WebApp;
  if (tg) tg.expand();
  const initData = tg?.initData || '';
  let state = {};

  async function api(path, method = 'GET', body = null) {
    const res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'tma ' + initData },
      body: body ? JSON.stringify(body) : null
    });
    return res.json();
  }

  function showTab(name, el) {
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
    el.classList.add('active');
    ['settings', 'langs', 'requests', 'promos'].forEach(t => {
      document.getElementById('tab-' + t).classList.toggle('hidden', t !== name);
    });
  }

  async function load() {
    const data = await api('/api/admin/overview');
    if (data.error) {
      document.getElementById('stats').innerHTML = '❌ Доступ запрещён (откройте админку внутри Telegram под аккаунтом админа)';
      return;
    }
    state = data;
    document.getElementById('stats').innerHTML = '👥 Игроков: <b>' + (data.stats?.usersCount || 0) + '</b> | 💰 Общий баланс: <b>' + (data.stats?.totalBalance || 0).toFixed(2) + '</b>';

    const c = data.config;
    document.getElementById('cfg-maint').value = String(c.general.maintenanceMode);
    document.getElementById('cfg-lang').value = c.general.defaultLang;
    document.getElementById('cfg-channel').value = c.general.channelUrl;
    document.getElementById('cfg-welcome').value = c.rewards.welcomeBonus;
    document.getElementById('cfg-ref-inviter').value = c.rewards.referralBonusInviter;
    document.getElementById('cfg-ref-invited').value = c.rewards.referralBonusInvited;
    document.getElementById('cfg-video').value = c.rewards.videoReward;
    document.getElementById('cfg-min-w').value = c.rewards.minWithdraw;
    document.getElementById('cfg-wheel-cost').value = c.games.wheel.spinCost;

    const sel = document.getElementById('lang-select');
    sel.innerHTML = Object.entries(data.locales).map(([k, v]) => '<option value="' + k + '">' + (v._name || k) + ' (' + k + ')</option>').join('');
    renderLangEditor();

    document.getElementById('withdraw-list').innerHTML = data.withdrawals.map(w =>
      '<div class="row"><div>#' + w.id + ' | ID:' + w.tg_id + ' | <b>' + w.amount + '</b> (' + w.target + ') [' + w.status + ']</div>' +
      (w.status === 'pending' ? '<div><button class="btn" onclick="modWithdraw(' + w.id + ',\\'approve\\')">✅</button> <button class="btn danger" onclick="modWithdraw(' + w.id + ',\\'reject\\')">❌</button></div>' : '') + '</div>'
    ).join('') || 'Нет заявок';

    document.getElementById('video-list').innerHTML = data.videos.map(v =>
      '<div class="row"><div>#' + v.id + ' | ID:' + v.tg_id + ' | <a href="' + v.url + '" target="_blank" style="color:#60a5fa">Видео</a> [' + v.status + ']</div>' +
      (v.status === 'pending' ? '<div><button class="btn" onclick="modVideo(' + v.id + ',\\'approve\\')">✅</button> <button class="btn danger" onclick="modVideo(' + v.id + ',\\'reject\\')">❌</button></div>' : '') + '</div>'
    ).join('') || 'Нет видео';

    document.getElementById('promo-list').innerHTML = data.promos.map(p =>
      '<div class="row"><div><b>' + p.code + '</b>: +' + p.reward + ' (' + p.used_count + '/' + p.max_uses + ')</div></div>'
    ).join('');
  }

  function renderLangEditor() {
    const lang = document.getElementById('lang-select').value;
    const dict = state.locales[lang] || {};
    const keys = Object.keys(state.locales.ru);
    document.getElementById('lang-fields').innerHTML = keys.map(k =>
      '<label>' + k + '</label><textarea rows="2" onchange="state.locales[\\'' + lang + '\\'][\\'' + k + '\\']=this.value">' + (dict[k] || '') + '</textarea>'
    ).join('');
  }

  function addNewLang() {
    const code = prompt('Код языка (например: uk, es, de):');
    if (!code) return;
    const clean = code.trim().toLowerCase();
    state.locales[clean] = { ...state.locales.en, _name: clean.toUpperCase() };
    load();
  }

  async function saveAll() {
    const c = state.config;
    c.general.maintenanceMode = document.getElementById('cfg-maint').value === 'true';
    c.general.defaultLang = document.getElementById('cfg-lang').value.trim();
    c.general.channelUrl = document.getElementById('cfg-channel').value.trim();
    c.rewards.welcomeBonus = Number(document.getElementById('cfg-welcome').value);
    c.rewards.referralBonusInviter = Number(document.getElementById('cfg-ref-inviter').value);
    c.rewards.referralBonusInvited = Number(document.getElementById('cfg-ref-invited').value);
    c.rewards.videoReward = Number(document.getElementById('cfg-video').value);
    c.rewards.minWithdraw = Number(document.getElementById('cfg-min-w').value);
    c.games.wheel.spinCost = Number(document.getElementById('cfg-wheel-cost').value);

    await api('/api/admin/save-config', 'POST', { newConfig: c, newLocales: state.locales });
    alert('✅ Сохранено!');
  }

  async function createPromo() {
    await api('/api/admin/promo', 'POST', {
      code: document.getElementById('promo-code').value,
      reward: document.getElementById('promo-reward').value,
      max_uses: document.getElementById('promo-uses').value,
      is_active: true
    });
    load();
  }

  async function modWithdraw(id, action) {
    await api('/api/admin/withdraw', 'POST', { id, action });
    load();
  }

  async function modVideo(id, action) {
    await api('/api/admin/video', 'POST', { id, action });
    load();
  }

  async function updateUser() {
    const res = await api('/api/admin/user', 'POST', {
      tg_id: document.getElementById('usr-id').value,
      addBalance: Number(document.getElementById('usr-bal').value)
    });
    alert(res.ok ? '✅ Новый баланс: ' + res.user.balance : '❌ ' + res.error);
  }

  load();
</script>
</body>
</html>`;
