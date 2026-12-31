/**
 * End-to-end check of CSV import, automatic usernames/passwords and username changes.
 * Run:  npm run test:accounts   (starts its own API on port 3091; touches no real data)
 */
import os from 'os';
import path from 'path';
import fs from 'fs';
import { startServer } from './test-server.mjs';
const DATA = path.join(os.tmpdir(), 'pulse-accounts-e2e');
const env = { ...process.env, PORT: '3091', DATA_DIR: DATA, NODE_ENV: 'development' };
delete env.DATABASE_URL;
fs.rmSync(DATA, { recursive: true, force: true });
const srv = await startServer(env);
const B = 'http://localhost:3091';
let pass = 0, fail = 0;
const t = (name, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); cond ? pass++ : fail++; };
const J = async (p, o = {}) => { const r = await fetch(B + p, o); let b = null; try { b = await r.json(); } catch {} return { s: r.status, b }; };
const post = (p, body, tok) => J(p, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) });
const act = (tok, action, args) => post('/api/pulse/action', { action, args }, tok);
try {
  const ta = (await post('/api/auth/demo', { userId: 'user-admin-shaw' })).b.token;

  // students
  const st = await act(ta, 'importStudents', { createAccounts: true, rows: [
    { name: 'Ada Okoro', className: '5A', family: 'The Okoro Family' },
    { name: 'Tobi Okoro', className: '5A', family: 'The Okoro Family' },
    { name: 'Chidi Eze', className: 'ZZ', family: 'The Eze Family' },
    { name: 'Ada Okoro', className: '5A', family: 'The Okoro Family' }
  ] });
  t('students imported, bad class and duplicate reported', st.b.data.added === 2 && st.b.data.errors.length === 2, JSON.stringify(st.b.data));
  const sc = st.b.credentials || [];
  t('each student got a username and a one-time password', sc.length === 2 && sc.every((c) => c.username && c.tempPassword.length >= 12 && c.role === 'student'), JSON.stringify(sc));
  t('usernames are made from the name', sc[0].username === 'ada.okoro' && sc[1].username === 'tobi.okoro', sc.map((c) => c.username).join());

  // parents: by family, by child, bad family
  const pr = await act(ta, 'importParents', { rows: [
    { name: 'Ngozi Okoro', family: 'The Okoro Family', email: 'ngozi.okoro@example.com', phone: '0803 123 4567' },
    { name: 'Emeka Okoro', child: 'Ada Okoro', className: '5A' },
    { name: 'Nobody', family: 'The Missing Family' },
    { name: 'Bad Phone', family: 'The Okoro Family', phone: '123' },
    { name: 'Ngozi Okoro', family: 'The Okoro Family' }
  ] });
  t('parents linked by family and by child; 3 problems reported', pr.b.data.added === 2 && pr.b.data.errors.length === 3, JSON.stringify(pr.b.data));
  const pc = pr.b.credentials || [];
  t('parents got sign-ins, even without an email', pc.length === 2 && pc.every((c) => c.username && c.detail === 'The Okoro Family'), JSON.stringify(pc));

  // teachers
  const te = await act(ta, 'importTeachers', { rows: [
    { name: 'Funke Adeyemi', classes: '5A; ZZ' },
    { name: 'Bayo Lawal', email: 'bayo@example.com' }
  ] });
  t('teachers imported; unknown class reported', te.b.data.added === 2 && te.b.data.errors.length === 1, JSON.stringify(te.b.data));
  const tc = te.b.credentials || [];

  // one login, several jobs
  const tj = await act(ta, 'importTeachers', { rows: [
    { name: 'Phil Fizz', email: 'phil@example.com', classTeacher: 'Year 12 Alpha', subject: 'Physics', classes: 'Year 7 to 12' },
    { name: 'Phil Fizz', subject: 'Maths', classes: 'Year 9 Alpha' }
  ] });
  const phil = (tj.b.credentials || [])[0];
  t('two rows of one teacher make one login', tj.b.data.added === 1 && tj.b.data.updated === 1 && tj.b.credentials.length === 1, JSON.stringify(tj.b.data));
  const li = await post('/api/auth/login', { email: phil?.username, password: phil?.tempPassword });
  const le = li.b.user?.linkedEntities || {};
  t('the teacher signs in with both subjects and their class', le.classTeacherOf?.[0] === 'Year 12 Alpha' && le.teaching?.length === 13, JSON.stringify(le).slice(0, 200));
  const boss = (await act(ta, 'setTeaching', { userId: 'user-admin-shaw', classTeacherOf: ['Year 11 Alpha'], teaching: [{ subject: 'Physics', className: 'Year 7 Alpha' }] })).b;
  t('the super admin also teaches, on the same login', boss.ok === true && boss.state.user.role === 'admin' && boss.state.user.linkedEntities.taughtClasses.length === 2, JSON.stringify(boss.state?.user?.linkedEntities || boss));

  // limits and permissions
  t('more than 100 rows at once is refused', (await act(ta, 'importStudents', { rows: new Array(101).fill({ name: 'X', className: '5A', family: 'F' }) })).b.ok === false);
  const tReed = (await post('/api/auth/demo', { userId: 'user-teacher-reed' })).b.token;
  t('a teacher cannot import', (await act(tReed, 'importParents', { rows: [{ name: 'A B', family: 'The Okoro Family' }] })).b.ok === false);
  t('passwords are not stored in the clear', !fs.readFileSync(path.join(DATA, 'pulse-db.json'), 'utf8').includes(sc[0].tempPassword));

  // sign in with the generated details
  const login = (who, pw) => post('/api/auth/login', { identifier: who, password: pw });
  const ln = await login('ada.okoro', sc[0].tempPassword);
  t('student signs in with username and temporary password and must change it', ln.s === 200 && ln.b.user.mustChangePassword === true, JSON.stringify(ln.b).slice(0, 150));
  t('username is not case sensitive', (await login('ADA.Okoro', sc[0].tempPassword)).s === 200);
  t('wrong password refused', (await login('ada.okoro', 'not-the-password')).s === 401);
  const pn = pc.find((c) => c.name === 'Ngozi Okoro');
  const pl = await login('ngozi.okoro@example.com', pn.tempPassword);
  t('email still works for people who have one', pl.s === 200);
  const boot = await J('/api/pulse/bootstrap', { headers: { authorization: 'Bearer ' + pl.b.token } });
  const kids = boot.b.state?.students || boot.b.students || [];
  t('the parent sees only their own children', Array.isArray(kids) && kids.length === 2 && kids.every((k) => /Okoro/.test(k.name)), JSON.stringify(kids.map((k) => k.name)));
  const tl = await login(tc.find((c) => c.name === 'Funke Adeyemi').username, tc.find((c) => c.name === 'Funke Adeyemi').tempPassword);
  const tboot = await J('/api/pulse/bootstrap', { headers: { authorization: 'Bearer ' + tl.b.token } });
  const tkids = (tboot.b.state?.students || tboot.b.students || []).map((k) => k.name);
  t('the teacher sees students of their class only', tkids.includes('Ada Okoro') && !tkids.some((n) => /Sophie/.test(n)), JSON.stringify(tkids));

  // change own username
  const tokA = ln.b.token;
  t('a bad username is refused', (await act(tokA, 'setUsername', { username: 'a b' })).b.ok === false);
  t('a taken username is refused', (await act(tokA, 'setUsername', { username: 'tobi.okoro' })).b.ok === false);
  t('student changes their own username', (await act(tokA, 'setUsername', { username: 'ada_star' })).b.ok === true);
  t('old username stops working, new one works', (await login('ada.okoro', sc[0].tempPassword)).s === 401 && (await login('ada_star', sc[0].tempPassword)).s === 200);

  // office resets
  const accounts = (await act(ta, 'resetUsername', { userId: 'none' })).b.state.accounts;
  const adaId = accounts.find((a) => a.name === 'Ada Okoro').id;
  t('a student cannot reset someone else', (await act(tokA, 'resetUsername', { userId: adaId })).b.ok === false);
  const ru = await act(ta, 'resetUsername', { userId: adaId });
  t('office resets a username back to an automatic one', ru.b.ok === true && ru.b.data.username === 'ada.okoro', JSON.stringify(ru.b.data));
  const rp = await act(ta, 'resetPassword', { userId: adaId });
  t('office resets the password and shows a username with it', rp.b.credentials?.[0]?.username === 'ada.okoro' && !!rp.b.credentials[0].tempPassword, JSON.stringify(rp.b.credentials));
  t('the old password no longer works', (await login('ada.okoro', sc[0].tempPassword)).s === 401);
  const clash = await act(ta, 'importStudents', { createAccounts: true, rows: [{ name: 'Ada Okoro', className: '5B', family: 'Another Family' }] });
  t('a second Ada Okoro gets a different username', clash.b.credentials?.[0]?.username === 'ada.okoro2', JSON.stringify(clash.b.credentials));
  const ns = await act(ta, 'importStudents', { createAccounts: false, rows: [
    { firstName: 'Ife', surname: 'Bello', section: 'Secondary School', className: 'Year 7', arm: 'Beta' },
    { firstName: 'Sade', otherNames: 'Ruth', surname: 'BELLO', className: 'Grade 2' },
    { firstName: 'Femi', surname: 'Bello', className: 'Year 8' }
  ] });
  t('Seaside-format rows import; a missing arm is reported', ns.b.data.added === 2 && ns.b.data.errors.length === 1 && /arm/.test(ns.b.data.errors[0]), JSON.stringify(ns.b.data));
  const stt = ns.b.state;
  t('classes were created with their section', stt.classes.some((c) => c.name === 'Year 7 Beta' && c.section === 'Secondary School') && stt.classes.some((c) => c.name === 'Grade 2'));
  const bello = stt.families.filter((f) => f.displayTitle === 'The Bello Family');
  t('brother and sister share one family named after the surname', bello.length === 1 && bello[0].children.length === 2, JSON.stringify(bello.map((f) => f.children.map((c) => c.name))));
  // surname families: review, split, and parents only see their own child
  const ok2 = await act(ta, 'importStudents', { createAccounts: false, rows: [
    { firstName: 'Ada', surname: 'Okafor', className: 'Year 7', arm: 'Alpha' },
    { firstName: 'Chike', surname: 'Okafor', className: 'Year 9', arm: 'Beta' }
  ] });
  const okFam = ok2.b.state.families.find((f) => f.displayTitle === 'The Okafor Family');
  t('the office can see a surname family is waiting for review', okFam?.autoFromSurname === true && okFam?.reviewed === false, JSON.stringify(okFam && { a: okFam.autoFromSurname, r: okFam.reviewed }));
  const blockedP = await act(ta, 'importParents', { rows: [{ name: 'Ngozi Okafor', surname: 'Okafor' }] });
  t('no parent can be linked before the family is checked', blockedP.b.data.added === 0 && /not been checked/.test(blockedP.b.data.errors[0]), JSON.stringify(blockedP.b.data));
  const chike = ok2.b.state.students.find((x) => x.name === 'Chike Okafor');
  const mv = await act(ta, 'moveStudent', { studentId: chike.id, newFamilyTitle: 'The Okafor Family (Chike)' });
  t('the office splits the two families', mv.b.ok === true, JSON.stringify(mv.b.message));
  const okP = await act(ta, 'importParents', { rows: [{ name: 'Ngozi Okafor', child: 'Ada Okafor', className: 'Year 7 Alpha' }] });
  t('now the parent can be linked', okP.b.data.added === 1, JSON.stringify(okP.b.data));
  const okl = await login(okP.b.credentials[0].username, okP.b.credentials[0].tempPassword);
  const okb = await J('/api/pulse/bootstrap', { headers: { authorization: 'Bearer ' + okl.b.token } });
  const okKids = (okb.b.state?.students || okb.b.students || []).map((k) => k.name);
  t('that parent sees Ada only, never Chike', okKids.length === 1 && okKids[0] === 'Ada Okafor', JSON.stringify(okKids));
  const again = await act(ta, 'importStudents', { rows: [{ firstName: 'Dayo', surname: 'Okafor', className: 'Year 8', arm: 'Alpha' }] });
  t('a new Okafor is not dropped into a family that has parents', again.b.data.added === 1 || /already has parents/.test(again.b.data.errors[0] || ''), JSON.stringify(again.b.data));

  // clear the sample data
  t('clearing needs the word CLEAR', (await act(ta, 'clearSampleData', { confirm: 'nope' })).b.ok === false);
  const clr = await act(ta, 'clearSampleData', { confirm: 'CLEAR' });
  t('sample data cleared', clr.b.ok === true && clr.b.state.families.length === 0 && clr.b.state.students.length === 0, JSON.stringify(clr.b.message));
  t('a removed parent is signed out', (await J('/api/pulse/bootstrap', { headers: { authorization: 'Bearer ' + okl.b.token } })).s === 401);
  t('the administrator still works and the real classes remain', (await J('/api/pulse/bootstrap', { headers: { authorization: 'Bearer ' + ta } })).s === 200 && clr.b.state.classes.some((c) => c.name === 'Year 7 Beta'));
} catch (e) {
  console.log('TEST ERROR', e);
  fail++;
} finally {
  srv.stop();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
