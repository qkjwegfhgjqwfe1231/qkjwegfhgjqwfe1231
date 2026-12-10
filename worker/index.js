const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const METHODS = new Set(['BANK', 'USDT_TRC20', 'ETH', 'BTC']);
const DEFAULT_CONFIG = {
  exchangeCoinsPerUsd: 5,
  withdrawalMinCoins: 10000,
  withdrawalFeeCoins: 0,
  dailySpins: 5,
  dailyRewardCoins: 4,
  videoRewardCoins: 10000,
  wheelOutcomes: []
};

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
function json(data, status = 200, headers = {}) { return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } }); }
function randomId() { return crypto.randomUUID(); }
function b64(bytes) { let s = ''; for (const x of new Uint8Array(bytes)) s += String.fromCharCode(x); return btoa(s).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_'); }
function unb64(value) { const s = value.replace(/-/g, '+').replace(/_/g, '/'); const raw = atob(s + '='.repeat((4 - s.length % 4) % 4)); return Uint8Array.from(raw, c => c.charCodeAt(0)); }
async function hmac(secret, text) { const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))); }
async function signSession(env, payload) { const body = b64(new TextEncoder().encode(JSON.stringify(payload))); return `${body}.${b64(await hmac(env.SESSION_SECRET, body))}`; }
async function verifySession(env, token, type) {
  if (!token || !env.SESSION_SECRET) throw new HttpError(401, 'Требуется авторизация');
  const [body, signature] = token.split('.'); if (!body || !signature) throw new HttpError(401, 'Недействительная сессия');
  const expected = await hmac(env.SESSION_SECRET, body); const actual = unb64(signature);
  if (actual.length !== expected.length || !crypto.subtle.timingSafeEqual) {
    let diff = actual.length ^ expected.length; for (let i=0;i<Math.max(actual.length,expected.length);i++) diff |= (actual[i]||0) ^ (expected[i]||0);
    if (diff) throw new HttpError(401, 'Недействительная сессия');
  } else if (!crypto.subtle.timingSafeEqual(actual, expected)) throw new HttpError(401, 'Недействительная сессия');
  let p; try { p = JSON.parse(new TextDecoder().decode(unb64(body))); } catch { throw new HttpError(401, 'Недействительная сессия'); }
  if (p.type !== type || p.exp < Date.now()) throw new HttpError(401, 'Сессия истекла');
  return p;
}
function cookie(request, key) { return (request.headers.get('Cookie') || '').split(';').map(x => x.trim()).find(x => x.startsWith(`${key}=`))?.slice(key.length + 1); }
function sessionCookie(key, token, maxAge) { return `${key}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`; }
async function bodyJson(request) { try { return await request.json(); } catch { throw new HttpError(400, 'Ожидался JSON'); } }
async function requireUser(request, env) { const p = await verifySession(env, cookie(request, 'ds_user'), 'user'); return String(p.sub); }
async function requireAdmin(request, env) { return verifySession(env, cookie(request, 'ds_admin'), 'admin'); }
function dayKey() { return new Date().toISOString().slice(0, 10); }
async function config(env) { const row = await env.DB.prepare("SELECT value_json FROM app_settings WHERE key='public_config'").first(); try { return { ...DEFAULT_CONFIG, ...(row ? JSON.parse(row.value_json) : {}) }; } catch { return DEFAULT_CONFIG; } }
async function userState(env, id) { return env.DB.prepare('SELECT u.telegram_id,u.username,u.first_name,u.balance,s.daily_claim_day,s.streak,s.spins_day,s.spins_used,s.total_earned FROM users u JOIN user_state s ON s.telegram_id=u.telegram_id WHERE u.telegram_id=?').bind(id).first(); }
async function credit(env, id, amount, reason, ref = null) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new HttpError(400, 'Некорректная награда');
  const id1 = randomId();
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE users SET balance=balance+?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE telegram_id=?").bind(amount,id),
    env.DB.prepare("UPDATE user_state SET total_earned=total_earned+?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE telegram_id=?").bind(amount,id),
    env.DB.prepare('INSERT INTO ledger(id,telegram_id,delta,reason,reference_id) VALUES(?,?,?,?,?)').bind(id1,id,amount,reason,ref)
  ]);
  return results;
}
async function telegramUser(env, initData) {
  if (!env.TELEGRAM_BOT_TOKEN || !initData) throw new HttpError(401, 'Откройте приложение через Telegram');
  const params = new URLSearchParams(initData); const hash = params.get('hash'); if (!hash) throw new HttpError(401, 'Нет подписи Telegram');
  params.delete('hash'); params.delete('signature');
  const check = [...params.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join('\n');
  const secret = await hmac('WebAppData', env.TELEGRAM_BOT_TOKEN);
  const key = await crypto.subtle.importKey('raw', secret, { name:'HMAC', hash:'SHA-256' }, false, ['sign']);
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(check)));
  const expected = [...digest].map(x=>x.toString(16).padStart(2,'0')).join('');
  if (expected.length !== hash.length || [...expected].reduce((n,c,i)=>n | (c.charCodeAt(0)^hash.toLowerCase().charCodeAt(i)),0)) throw new HttpError(401, 'Подпись Telegram не прошла проверку');
  const authDate = Number(params.get('auth_date')); if (!Number.isFinite(authDate) || Date.now()/1000-authDate > 86400 || authDate > Date.now()/1000+60) throw new HttpError(401, 'Данные запуска устарели');
  let user; try { user = JSON.parse(params.get('user') || 'null'); } catch { throw new HttpError(401, 'Неверные данные Telegram'); }
  if (!user?.id) throw new HttpError(401, 'В данных Telegram нет пользователя');
  return user;
}
async function encryptPayout(env, value) {
  if (!env.PAYOUT_ENCRYPTION_KEY) throw new HttpError(503, 'Сервер выплат не настроен');
  const raw = Uint8Array.from(atob(env.PAYOUT_ENCRYPTION_KEY), c=>c.charCodeAt(0)); if(raw.length!==32) throw new HttpError(500,'Неверный ключ шифрования выплат');
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']); const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(value)));
  return `${b64(iv)}.${b64(cipher)}`;
}
async function decryptPayout(env, value) {
  const raw=Uint8Array.from(atob(env.PAYOUT_ENCRYPTION_KEY),c=>c.charCodeAt(0)); const [iv,cipher]=value.split('.');
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv)},key,unb64(cipher))));
}
function weightedOutcome(outcomes) { const total=outcomes.reduce((s,x)=>s+Math.max(0,Number(x.weight)||0),0); if(!total) throw new HttpError(503,'Колесо не настроено'); let n=Math.random()*total; for(let i=0;i<outcomes.length;i++){n-=Math.max(0,Number(outcomes[i].weight)||0);if(n<0)return { ...outcomes[i], index:i };} return { ...outcomes[outcomes.length-1], index:outcomes.length-1 }; }
function requireAdminEnv(env) { if(!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD_HASH || !env.SESSION_SECRET) throw new HttpError(503,'Не настроена авторизация администратора'); }
async function verifyPassword(password, encoded) {
  const [kind, iterationsText, saltText, hashText] = encoded.split('$'); if(kind!=='pbkdf2'||!iterationsText||!saltText||!hashText) return false;
  const iterations=Number(iterationsText); if(iterations<100000||iterations>2000000) return false;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const bits=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:unb64(saltText),iterations},key,256));
  const expected=unb64(hashText); if(bits.length!==expected.length)return false; let diff=0; for(let i=0;i<bits.length;i++)diff|=bits[i]^expected[i]; return diff===0;
}
async function adminRoute(request, env, url) {
  const path=url.pathname; const method=request.method;
  if(path==='/api/admin/login' && method==='POST'){
    requireAdminEnv(env); const b=await bodyJson(request); if(String(b.username||'')!==env.ADMIN_USERNAME || !(await verifyPassword(String(b.password||''),env.ADMIN_PASSWORD_HASH))) throw new HttpError(401,'Неверный логин или пароль');
    const token=await signSession(env,{type:'admin',sub:env.ADMIN_USERNAME,exp:Date.now()+8*60*60*1000}); return json({ok:true},{headers:{'set-cookie':sessionCookie('ds_admin',token,28800)}});
  }
  if(path==='/api/admin/logout' && method==='POST') return json({ok:true},{headers:{'set-cookie':sessionCookie('ds_admin','',0)}});
  const admin=await requireAdmin(request,env);
  if(path==='/api/admin/me') return json({username:admin.sub});
  if(path==='/api/admin/config' && method==='GET') return json(await config(env));
  if(path==='/api/admin/config' && method==='PUT') { const c=await bodyJson(request); if(!Number.isInteger(c.exchangeCoinsPerUsd)||c.exchangeCoinsPerUsd<1||!Number.isInteger(c.withdrawalMinCoins)||c.withdrawalMinCoins<1||c.withdrawalFeeCoins!==0||!Number.isInteger(c.dailySpins)||c.dailySpins<0||!Array.isArray(c.wheelOutcomes)) throw new HttpError(400,'Проверьте значения настроек; комиссия должна быть 0'); await env.DB.prepare("INSERT INTO app_settings(key,value_json) VALUES('public_config',?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(JSON.stringify(c)).run(); return json({ok:true}); }
  if(path==='/api/admin/withdrawals' && method==='GET') { const rows=await env.DB.prepare('SELECT w.*,u.username,u.first_name FROM withdrawals w JOIN users u ON u.telegram_id=w.telegram_id ORDER BY w.created_at DESC LIMIT 200').all(); const items=await Promise.all(rows.results.map(async r=>({...r,payoutDetails:await decryptPayout(env,r.payout_ciphertext)}))); return json({items}); }
  const wr=path.match(/^\/api\/admin\/withdrawals\/([^/]+)\/review$/); if(wr && method==='POST'){const b=await bodyJson(request); if(!['reviewing','approved','rejected','paid'].includes(b.status)) throw new HttpError(400,'Неверный статус'); const r=await env.DB.prepare("UPDATE withdrawals SET status=?,admin_note=?,transaction_reference=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status!='paid'").bind(b.status,String(b.note||'').slice(0,1000),String(b.transactionReference||'').slice(0,300),wr[1]).run(); if(!r.meta.changes) throw new HttpError(404,'Заявка не найдена или уже оплачена'); if(b.status==='rejected'){const w=await env.DB.prepare('SELECT telegram_id,coins FROM withdrawals WHERE id=?').bind(wr[1]).first(); if(w){await credit(env,w.telegram_id,w.coins,'withdrawal_refund',wr[1]);}} return json({ok:true});}
  if(path==='/api/admin/videos' && method==='GET'){const rows=await env.DB.prepare('SELECT v.*,u.username,u.first_name FROM video_submissions v JOIN users u ON u.telegram_id=v.telegram_id ORDER BY CASE status WHEN \'pending\' THEN 0 ELSE 1 END,created_at DESC LIMIT 200').all();return json({items:rows.results});}
  const vr=path.match(/^\/api\/admin\/videos\/([^/]+)\/review$/); if(vr&&method==='POST'){const b=await bodyJson(request);if(!['approved','rejected'].includes(b.status))throw new HttpError(400,'Неверный статус');const v=await env.DB.prepare("SELECT id,telegram_id,reward,status FROM video_submissions WHERE id=?").bind(vr[1]).first();if(!v||v.status!=='pending')throw new HttpError(404,'Заявка не найдена или обработана');const results=await env.DB.batch([env.DB.prepare("UPDATE video_submissions SET status=?,admin_note=?,reviewed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='pending'").bind(b.status,String(b.note||'').slice(0,1000),v.id),...(b.status==='approved'?[env.DB.prepare('UPDATE users SET balance=balance+? WHERE telegram_id=?').bind(v.reward,v.telegram_id),env.DB.prepare('UPDATE user_state SET total_earned=total_earned+? WHERE telegram_id=?').bind(v.reward,v.telegram_id),env.DB.prepare("INSERT INTO ledger(id,telegram_id,delta,reason,reference_id) VALUES(?,?,?,'video_reward',?)").bind(randomId(),v.telegram_id,v.reward,v.id)]:[])]);return json({ok:true});}
  if(path==='/api/admin/tasks'&&method==='GET'){return json({items:(await env.DB.prepare('SELECT * FROM daily_tasks ORDER BY created_at DESC').all()).results});}
  if(path==='/api/admin/tasks'&&method==='POST'){const b=await bodyJson(request);if(!String(b.title||'').trim()||!Number.isSafeInteger(b.reward)||b.reward<0)throw new HttpError(400,'Укажите название и целую награду');const id=randomId();await env.DB.prepare('INSERT INTO daily_tasks(id,title,description,reward,active,url) VALUES(?,?,?,?,?,?)').bind(id,String(b.title).slice(0,120),String(b.description||'').slice(0,500),b.reward,b.active===false?0:1,b.url?String(b.url).slice(0,500):null).run();return json({id});}
  const tr=path.match(/^\/api\/admin\/tasks\/([^/]+)$/);if(tr&&method==='PUT'){const b=await bodyJson(request);if(!String(b.title||'').trim()||!Number.isSafeInteger(b.reward)||b.reward<0)throw new HttpError(400,'Неверные поля');await env.DB.prepare('UPDATE daily_tasks SET title=?,description=?,reward=?,active=?,url=? WHERE id=?').bind(String(b.title).slice(0,120),String(b.description||'').slice(0,500),b.reward,b.active?1:0,b.url?String(b.url).slice(0,500):null,tr[1]).run();return json({ok:true});}
  if(path==='/api/admin/promos'&&method==='GET')return json({items:(await env.DB.prepare('SELECT * FROM promo_codes ORDER BY created_at DESC').all()).results});
  if(path==='/api/admin/promos'&&method==='POST'){const b=await bodyJson(request);const code=String(b.code||'').trim().toUpperCase().replace(/[^A-Z0-9_-]/g,'').slice(0,32);if(!code||!Number.isSafeInteger(b.reward)||b.reward<1)throw new HttpError(400,'Неверный промокод или награда');await env.DB.prepare('INSERT INTO promo_codes(code,reward,max_uses,expires_at) VALUES(?,?,?,?)').bind(code,b.reward,b.maxUses?Number(b.maxUses):null,b.expiresAt||null).run();return json({ok:true});}
  throw new HttpError(404,'Маршрут не найден');
}
async function appRoute(request, env, url) {
  const p=url.pathname, m=request.method;
  if(p==='/api/health') return json({ok:true});
  if(p==='/api/auth/telegram'&&m==='POST'){const b=await bodyJson(request);const t=await telegramUser(env,b.initData);const id=String(t.id);await env.DB.batch([env.DB.prepare('INSERT INTO users(telegram_id,username,first_name) VALUES(?,?,?) ON CONFLICT(telegram_id) DO UPDATE SET username=excluded.username,first_name=excluded.first_name,updated_at=strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\')').bind(id,t.username||null,t.first_name||null),env.DB.prepare('INSERT OR IGNORE INTO user_state(telegram_id) VALUES(?)').bind(id)]);const token=await signSession(env,{type:'user',sub:id,exp:Date.now()+7*86400000});return json({ok:true},{headers:{'set-cookie':sessionCookie('ds_user',token,604800)}});}
  if(p==='/api/config')return json(await config(env));
  const id=await requireUser(request,env);
  if(p==='/api/me'){const s=await userState(env,id);return json({user:{id:s.telegram_id,username:s.username,firstName:s.first_name},balance:s.balance,daily:{day:s.daily_claim_day,streak:s.streak,spinsDay:s.spins_day,spinsUsed:s.spins_used,totalEarned:s.total_earned}});}
  if(p==='/api/daily/claim'&&m==='POST'){const c=await config(env);const today=dayKey();const s=await userState(env,id);if(s.daily_claim_day===today)throw new HttpError(409,'Ежедневная награда уже получена');const streak=s.daily_claim_day===new Date(Date.now()-86400000).toISOString().slice(0,10)?s.streak+1:1;await env.DB.batch([env.DB.prepare('UPDATE users SET balance=balance+?,updated_at=strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\') WHERE telegram_id=?').bind(c.dailyRewardCoins,id),env.DB.prepare('UPDATE user_state SET daily_claim_day=?,streak=?,total_earned=total_earned+?,updated_at=strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\') WHERE telegram_id=?').bind(today,streak,c.dailyRewardCoins,id),env.DB.prepare("INSERT INTO ledger(id,telegram_id,delta,reason) VALUES(?,?,?,'daily_claim')").bind(randomId(),id,c.dailyRewardCoins)]);return json({ok:true,reward:c.dailyRewardCoins,balance:s.balance+c.dailyRewardCoins,streak});}
  if(p==='/api/wheel/spin'&&m==='POST'){const c=await config(env);const today=dayKey();const s=await userState(env,id);let used=s.spins_day===today?s.spins_used:0;if(used>=c.dailySpins)throw new HttpError(429,'Попытки на сегодня закончились');const outcome=weightedOutcome(c.wheelOutcomes);if(outcome.type==='coin'&&outcome.amount>0)await credit(env,id,outcome.amount,'wheel_spin');const r=await env.DB.prepare("UPDATE user_state SET spins_day=?,spins_used=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE telegram_id=? AND (spins_day IS NULL OR spins_day!=? OR spins_used<?)").bind(today,used+1,id,today,c.dailySpins).run();if(!r.meta.changes)throw new HttpError(409,'Попытка уже использована');return json({outcome:{type:outcome.type,amount:outcome.amount||0,gameIndex:outcome.gameIndex,index:outcome.index},spinsUsed:used+1,spinsLeft:c.dailySpins-used-1});}
  if(p==='/api/videos'&&m==='POST'){const b=await bodyJson(request);let u;try{u=new URL(String(b.url||''));}catch{throw new HttpError(400,'Нужна корректная ссылка на видео');}if(!['https:'].includes(u.protocol)||!['tiktok.com','www.tiktok.com','youtube.com','www.youtube.com','youtu.be','www.youtube.com'].includes(u.hostname))throw new HttpError(400,'Поддерживаются ссылки TikTok и YouTube');const c=await config(env);const id1=randomId();await env.DB.prepare("INSERT INTO video_submissions(id,telegram_id,url,platform,reward) VALUES(?,?,?,?,?)").bind(id1,id,u.href,u.hostname.includes('youtube')||u.hostname==='youtu.be'?'youtube':'tiktok',c.videoRewardCoins).run();return json({ok:true,id:id1,status:'pending'});}
  if(p==='/api/withdrawals'&&m==='POST'){const b=await bodyJson(request);const coins=Number(b.coins);const c=await config(env);if(!Number.isSafeInteger(coins)||coins<c.withdrawalMinCoins||coins%c.exchangeCoinsPerUsd!==0)throw new HttpError(400,`Минимум ${c.withdrawalMinCoins} монет; сумма должна делиться на ${c.exchangeCoinsPerUsd}`);if(!METHODS.has(b.method))throw new HttpError(400,'Способ выплаты не поддерживается');if(!b.payoutDetails||typeof b.payoutDetails!=='object')throw new HttpError(400,'Заполните реквизиты');const plain=JSON.stringify(b.payoutDetails);if(plain.length>2000)throw new HttpError(400,'Слишком длинные реквизиты');const encrypted=await encryptPayout(env,b.payoutDetails);const wid=randomId();const results=await env.DB.batch([env.DB.prepare('UPDATE users SET balance=balance-?,updated_at=strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\') WHERE telegram_id=? AND balance>=?').bind(coins,id,coins),env.DB.prepare("INSERT INTO withdrawals(id,telegram_id,coins,usd_amount,method,payout_ciphertext) SELECT ?,?,?,?, ?,? WHERE changes()=1").bind(wid,id,coins,coins/c.exchangeCoinsPerUsd,b.method,encrypted),env.DB.prepare("INSERT INTO ledger(id,telegram_id,delta,reason,reference_id) SELECT ?,?,?,'withdrawal_request',? WHERE EXISTS(SELECT 1 FROM withdrawals WHERE id=?)").bind(randomId(),id,-coins,wid,wid)]);if(!results[0].meta.changes||!results[1].meta.changes)throw new HttpError(400,'Недостаточно монет или заявка не создана');return json({ok:true,id:wid,usdAmount:coins/c.exchangeCoinsPerUsd,status:'pending'});}
  if(p==='/api/withdrawals'&&m==='GET'){const r=await env.DB.prepare('SELECT id,coins,usd_amount,method,status,admin_note,transaction_reference,created_at,updated_at FROM withdrawals WHERE telegram_id=? ORDER BY created_at DESC LIMIT 100').bind(id).all();return json({items:r.results});}
  if(p==='/api/promo/redeem'&&m==='POST'){const b=await bodyJson(request);const code=String(b.code||'').trim().toUpperCase();if(!code)throw new HttpError(400,'Введите промокод');const promo=await env.DB.prepare("SELECT * FROM promo_codes WHERE code=? AND active=1 AND (expires_at IS NULL OR expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND (max_uses IS NULL OR uses<max_uses)").bind(code).first();if(!promo)throw new HttpError(404,'Промокод не найден или недействителен');const res=await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO promo_redemptions(code,telegram_id) VALUES(?,?)').bind(code,id),env.DB.prepare('UPDATE promo_codes SET uses=uses+1 WHERE code=? AND changes()=1').bind(code),env.DB.prepare('UPDATE users SET balance=balance+? WHERE telegram_id=? AND changes()=1').bind(promo.reward,id),env.DB.prepare('UPDATE user_state SET total_earned=total_earned+? WHERE telegram_id=? AND EXISTS(SELECT 1 FROM promo_redemptions WHERE code=? AND telegram_id=?)').bind(promo.reward,id,code,id),env.DB.prepare("INSERT INTO ledger(id,telegram_id,delta,reason,reference_id) SELECT ?,?,?, 'promo',? WHERE EXISTS(SELECT 1 FROM promo_redemptions WHERE code=? AND telegram_id=?)").bind(randomId(),id,promo.reward,code,code,id)]);if(!res[0].meta.changes)throw new HttpError(409,'Промокод уже активирован');return json({ok:true,reward:promo.reward});}
  if(p==='/api/tasks'&&m==='GET'){const rows=await env.DB.prepare("SELECT t.id,t.title,t.description,t.reward,t.url,tc.status FROM daily_tasks t LEFT JOIN task_claims tc ON tc.task_id=t.id AND tc.telegram_id=? AND tc.claim_day=? WHERE t.active=1 ORDER BY t.created_at DESC").bind(id,dayKey()).all();return json({items:rows.results});}
  const task= p.match(/^\/api\/tasks\/([^/]+)\/submit$/);if(task&&m==='POST'){const body=await bodyJson(request);const t=await env.DB.prepare('SELECT * FROM daily_tasks WHERE id=? AND active=1').bind(task[1]).first();if(!t)throw new HttpError(404,'Задание недоступно');const r=await env.DB.prepare("INSERT OR IGNORE INTO task_claims(task_id,telegram_id,claim_day,status) VALUES(?,?,?,'pending')").bind(t.id,id,dayKey()).run();if(!r.meta.changes)throw new HttpError(409,'Задание уже отправлено сегодня');return json({ok:true,status:'pending'});}
  throw new HttpError(404,'Маршрут не найден');
}
export default {
  async fetch(request, env) {
    try {
      const url=new URL(request.url);
      if(!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
      const response=url.pathname.startsWith('/api/admin/')?await adminRoute(request,env,url):await appRoute(request,env,url);
      return response instanceof Response?response:json(response);
    } catch(e) { return json({error:e instanceof HttpError?e.message:'Внутренняя ошибка сервера'},e instanceof HttpError?e.status:500); }
  }
};
