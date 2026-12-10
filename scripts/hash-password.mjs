import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

const rl = createInterface({ input: stdin, output: stdout });
try {
  const password = await rl.question('Введите новый пароль администратора (ввод виден в терминале): ');
  if (password.length < 14) throw new Error('Используйте пароль не короче 14 символов.');
  const salt = randomBytes(16);
  const iterations = 310000;
  const derived = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  console.log(`\nADMIN_PASSWORD_HASH=pbkdf2$${iterations}$${salt.toString('base64url')}$${derived.toString('base64url')}`);
  console.log('Передайте только строку выше в Cloudflare secret put ADMIN_PASSWORD_HASH. Не сохраняйте её в Git.');
} finally { rl.close(); }
