/** FIHERA STUDIO - session.js : instans akun bawaan aplikasi (IndexedDB 'kope-auth'; pembatas percobaan disimpan sebagai preferensi kecil).
 *  Dibuat di lapisan UI supaya core/auth.js tetap murni (tanpa penyimpanan peramban/DOM) dan dapat diuji di Node. */
import { createAuth, idbStore } from '../core/auth.js';
import { prefGet, prefSet } from './widgets.js';
export const Auth = createAuth({ store: idbStore(), guardIO: { load: () => prefGet('auth.guard', null), save: (s) => prefSet('auth.guard', s) } });
