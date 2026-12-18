// Gives the admin side a new password and signs every admin out, for a first sign-in or a
// lost password. `npm run deploy:admin` runs it on the AWS server with ADMIN_HASH, a hash made
// on your own machine, so the password itself never reaches the server or any log. Without
// ADMIN_HASH (`npm run admin:password`, for a local server) it makes a random password and
// prints it here. Either way the dashboard then asks for a password of your own.
import { Store } from './db.ts';
import { hashPassword } from './auth.ts';
import { generatedPassword } from './admin.ts';

const HASH = /^scrypt\$\d+\$\d+\$\d+\$[\w-]+\$[\w-]+$/;

const given = process.env.ADMIN_HASH;
if (given !== undefined && !HASH.test(given)) {
  console.error('ADMIN_HASH is not a password hash.');
  process.exit(1);
}
const password = given === undefined ? generatedPassword() : null;
const store = new Store(process.env.DATABASE ?? 'data/solstice.db');
store.setAdminPassword(given ?? (await hashPassword(password!)), true);
store.db.close();
console.log(
  password
    ? `New admin password: ${password}\nEvery admin sign-in has ended. Sign in at /admin/login and change it.`
    : 'The admin password is set, and every admin sign-in has ended.',
);
