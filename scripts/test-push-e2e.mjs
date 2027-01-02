/**
 * End-to-end check of phone notifications and the daily round against a pretend delivery service.
 * What arrives is decrypted with the phone's own keys, as a real phone would.
 * Run:  npm run test:push   (starts its own API on port 3092; touches no real data)
 */
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import ece from 'http_ece';
import { startServer } from './test-server.mjs';

const DATA = path.join(os.tmpdir(), 'pulse-push-e2e-data');
const FILE = path.join(DATA, 'pulse-db.json');
const got = [];
const phones = {};
const gone = new Set();
const service = http.createServer((req, res) => {
  const parts = [];
  req.on('data', (d) => parts.push(d));
  req.on('end', () => {
    const name = req.url.slice(1);
    if (gone.has(name)) { res.writeHead(410).end(); return; }
    const p = phones[name];
    const text = ece.decrypt(Buffer.concat(parts), { version: 'aes128gcm', privateKey: p.ecdh, authSecret: p.auth }).toString();
    got.push({ to: name, auth: req.headers.authorization, ttl: +req.headers.ttl, ...JSON.parse(text) });
    res.writeHead(201).end();
  });
});
await new Promise((r) => service.listen(4012, r));

const env = { ...process.env, PORT: '3092', DATA_DIR: DATA, NODE_ENV: 'development', PUSH_TEST_HOST: 'localhost:4012', NOTIFY_QUIET_HOURS: 'off', OUTBOX_INTERVAL_MS: '400', PULSE_SESSION_SECRET: 'e2e-secret-e2e-secret' };
delete env.DATABASE_URL; delete env.WHATSAPP_TOKEN; delete env.VAPID_PUBLIC_KEY; delete env.VAPID_PRIVATE_KEY;
fs.rmSync(DATA, { recursive: true, force: true });
let srv = await startServer(env);
const B = 'http://localhost:3092';
let pass = 0, fail = 0;
const t = (name, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  ' + extra)); cond ? pass++ : fail++; };
const J = async (p, o = {}) => { const r = await fetch(B + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const post = (p, body, tok) => J(p, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) });
const act = (action, args, tok) => post('/api/pulse/action', { action, args }, tok);
const demo = async (id) => (await post('/api/auth/demo', { userId: id })).b.token;
const until = async (fn, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (fn()) return true; await new Promise((r) => setTimeout(r, 60)); } return false; };
const settle = () => new Promise((r) => setTimeout(r, 1200));
const phone = (name) => {
  const ecdh = crypto.createECDH('prime256v1');
  const pub = ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  phones[name] = { ecdh, auth };
  return { endpoint: `http://localhost:4012/${name}`, keys: { p256dh: pub.toString('base64url'), auth: auth.toString('base64url') } };
};
const db = () => JSON.parse(fs.readFileSync(FILE, 'utf8'));
const award = (tok, title) => act('awardPoints', { familyId: 'fam-bennett', studentId: 'stu-leo', categoryId: 'projects', title, points: 5 }, tok);

try {
  const [admin, teacher, parent, student] = await Promise.all(['user-admin-shaw', 'user-teacher-reed', 'user-parent-bennett', 'user-student-leo'].map(demo));
  t('keys need a sign-in', (await J('/api/notifications/push')).s === 401);
  const key = (await J('/api/notifications/push', { headers: { authorization: 'Bearer ' + parent } })).b.publicKey;
  t('the server made its own keys', typeof key === 'string' && key.length > 80);
  t('the private key never leaves the server', !JSON.stringify((await J('/api/pulse/bootstrap', { headers: { authorization: 'Bearer ' + admin } })).b).includes(db().pushKeys.privateKey));

  const bad = phone('bad');
  for (const endpoint of ['http://localhost:3092/api/health', 'http://169.254.169.254/latest', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com:8443/x', 'file:///etc/passwd', '']) {
    t(`refuses the address ${endpoint || '(empty)'}`, (await post('/api/notifications/push', { subscription: { ...bad, endpoint } }, parent)).s === 400);
  }
  for (const [name, tok] of [['parent', parent], ['student', student], ['teacher', teacher]]) t(`${name} phone connects`, (await post('/api/notifications/push', { subscription: phone(name) }, tok)).b.ok === true);

  await post('/api/notifications/push/test', {}, parent);
  t('the sample notification arrives', await until(() => got.some((g) => g.to === 'parent' && g.title === 'Notifications are on')));
  got.length = 0;

  await award(teacher, 'Great homework');
  t('an award reaches parent and child', await until(() => got.length >= 2), JSON.stringify(got));
  const [p, s] = ['parent', 'student'].map((n) => got.find((g) => g.to === n));
  t('worded for the parent', p?.title === 'Good news about Leo' && p.body.includes('5 points: Great homework'), JSON.stringify(p));
  t('worded for the pupil', s?.title === 'Yes! +5 points', JSON.stringify(s));
  t('signed for the delivery service', /^vapid t=.+k=/.test(p?.auth || ''));
  await settle();
  t('each sent once, none to the teacher', got.length === 2, JSON.stringify(got.map((g) => g.to)));
  got.length = 0;

  await act('setNotificationPrefs', { awardAlerts: 'day_end' }, parent);
  await award(teacher, 'Tidy desk');
  await until(() => got.length >= 1);
  await settle();
  t('a parent who waits for the evening is not disturbed', got.length === 1 && got[0].to === 'student', JSON.stringify(got));
  got.length = 0;

  await act('sendMessage', { title: 'Staff meeting', body: 'At 3', targetAudience: 'staff' }, admin);
  t('a staff message reaches the teacher only', (await until(() => got.length >= 1)) && got.every((g) => g.to === 'teacher') && got[0].title === 'From the school office', JSON.stringify(got));
  got.length = 0;

  // Have Your Say and certificates through the real server
  await act('updateSettings', { patch: { pollsOpen: true, certificatesOpen: true } }, admin);
  await until(() => got.length >= 2);
  t('certificates are announced to parent and child', got.length === 2 && got.every((g) => g.open === 'certificates' && g.to !== 'teacher'), JSON.stringify(got));
  got.length = 0;
  const poll = (await act('savePoll', { title: 'Open Day', points: 6, questions: [{ kind: 'rating', text: 'Rate us' }] }, admin)).b.data.id;
  await act('setPollStatus', { id: poll, open: true }, admin);
  await until(() => got.length >= 1); await settle();
  t('a new poll is announced to parents only', got.length === 1 && got[0].to === 'parent' && got[0].open === 'voice', JSON.stringify(got));
  got.length = 0;
  await post('/api/notifications/push', { subscription: phone('admin') }, admin);
  const many = await Promise.all([...Array(8)].map(() => act('answerPoll', { pollId: poll, answers: { q1: 4 } }, parent)));
  t('eight taps at once count once', many.every((r) => r.b.ok) && many.filter((r) => r.b.data.points === 6).length === 1 && db().pollAnswers.length === 1, JSON.stringify(many.map((r) => r.b.message)));
  t('the state sent back shows it as answered', many[0].b.state.polls[0].answered === true);
  const wrote = await act('sendVoice', { kind: 'complaint', text: 'A private matter about the bus.', studentId: 'stu-leo' }, parent);
  t('a parent’s message is saved', wrote.b.ok && db().voices.length === 1, wrote.b.message);
  t('the admin’s phone hears of it without the text', (await until(() => got.some((g) => g.to === 'admin' && g.open === 'voice'))) && !JSON.stringify(got).includes('private matter'), JSON.stringify(got));
  for (const [who, tok] of [['teacher', teacher], ['student', student]]) t(`the ${who} never receives it`, !JSON.stringify((await J('/api/pulse/bootstrap', { headers: { authorization: 'Bearer ' + tok } })).b).includes('private matter'));
  got.length = 0;
  await act('answerVoice', { id: wrote.b.data.id, reply: 'We are looking into it.' }, admin);
  await until(() => got.length >= 1); await settle();
  t('the reply goes to that parent', got.length === 1 && got[0].to === 'parent', JSON.stringify(got));
  const certs = await Promise.all([...Array(6)].map(() => act('requestCertificate', { for: 'student', id: 'stu-leo' }, parent)));
  t('one certificate however often it is requested', certs.every((r) => r.b.ok) && db().certificates.length === 1 && db().certificates[0].areaId === 'attendance_punctuality', JSON.stringify(db().certificates));
  await post('/api/notifications/push/off', { endpoint: 'http://localhost:4012/admin' }, admin);
  got.length = 0;

  const ev = await act('saveEvent', { title: 'Open Day', startsOn: '2031-05-06' }, admin);
  t('the calendar is saved and shown to the parent', ev.b.ok && (await J('/api/pulse/bootstrap', { headers: { authorization: 'Bearer ' + parent } })).b.calendar.some((e) => e.title === 'Open Day'));
  t('a teacher cannot change it', (await act('saveEvent', { title: 'x', startsOn: '2031-05-06' }, teacher)).b.ok === false);

  // the server was asleep for four days: families still get their summaries, once
  srv.stop();
  await new Promise((r) => setTimeout(r, 400));
  const asleep = db();
  const back = (n) => new Date(Date.now() + 3600000 - n * 86400000).toISOString().slice(0, 10);
  asleep.daily = { morning: back(4), teachers: back(4), dayEnd: back(5) };
  fs.writeFileSync(FILE, JSON.stringify(asleep));
  srv = await startServer(env);
  t('summaries are caught up after a sleep', await until(() => got.some((g) => g.to === 'parent' && /summary/.test(g.title))), JSON.stringify(got));
  t('the keys survive a restart', (await J('/api/notifications/push', { headers: { authorization: 'Bearer ' + parent } })).b.publicKey === key);
  await settle();
  const summaries = got.filter((g) => g.to === 'parent' && /summary/.test(g.title)).map((g) => g.title);
  t('each day only once', new Set(summaries).size === summaries.length && summaries.length <= 4, summaries.join());
  t('administrators have the list of quiet teachers', db().messages.some((m) => m.automatedType === 'quiet_teachers'));
  t('the teacher never sees it', !(await J('/api/pulse/bootstrap', { headers: { authorization: 'Bearer ' + teacher } })).b.messages.some((m) => m.automatedType === 'quiet_teachers'));
  got.length = 0;

  // A class teacher writes to parents: each approver's phone rings in turn, and the parent's only at the end
  await act('setupSchoolClasses', {}, admin);
  await act('addLeader', { name: 'Mrs. Ngozi Bello', email: 'ngozi@example.com', role: 'executive', title: 'Head of Schools' }, admin);
  await act('addLeader', { name: 'Mr. Musa Danladi', email: 'musa@example.com', role: 'executive', title: 'Managing Director' }, admin);
  await act('addLeader', { name: 'Mrs. Rita Obi', email: 'rita@example.com', role: 'section_admin', section: 'Secondary School' }, admin);
  await act('setTeaching', { teacherId: db().teachers.find((x) => x.name.includes('Reed')).id, classTeacherOf: ['Year 10 Alpha'], teaching: [] }, admin);
  await act('updateStudent', { id: 'stu-leo', className: 'Year 10 Alpha', yearGroup: 'Year 10' }, admin);
  const [hos, md, head] = await Promise.all(['ngozi', 'musa', 'rita'].map((n) => demo(db().users.find((u) => u.email === `${n}@example.com`).id)));
  for (const [name, tok] of [['hos', hos], ['md', md], ['head', head], ['admin', admin]]) await post('/api/notifications/push', { subscription: phone(name) }, tok);
  await settle();
  got.length = 0;
  const rang = async () => { await until(() => got.length >= 1); await settle(); const r = got.map((g) => `${g.to}: ${g.title}`).sort().join(' | '); got.length = 0; return r; };
  const letter = async () => (await act('writeToParents', { className: 'Year 10 Alpha', title: 'A talk', body: 'Secret words' }, teacher)).b.data.id;
  const first = await letter();
  let heard = await rang();
  t('the head of the section is alerted first, alone', heard === 'head: A message needs your approval', heard);
  await act('decideClassMessage', { id: first, approve: true }, head);
  heard = await rang();
  t('then the Head of Schools, alone', heard === 'hos: A message needs your approval', heard);
  await act('decideClassMessage', { id: first, approve: true }, hos);
  heard = await rang();
  t('then the parent, and the teacher hears it was approved', /^parent: .+ \| teacher: Your message was approved$/.test(heard), heard);
  const second = await letter();
  await rang();
  await act('decideClassMessage', { id: second, approve: false, reason: 'Not now' }, head);
  heard = await rang();
  t('when declined only the teacher is told', heard === 'teacher: Your message was not approved', heard);

  // The Super Admin's record
  const record = async (kind, tok, more = '') => J(`/api/record?kind=${kind}${more}`, { headers: { authorization: 'Bearer ' + tok } });
  for (const [who, tok] of [['Head of Schools', hos], ['Managing Director', md], ['section head', head], ['teacher', teacher], ['parent', parent], ['student', student]]) t(`the record is closed to the ${who}`, (await record('alerts', tok)).s === 403);
  t('the record needs a sign-in', (await J('/api/record?kind=signins')).s === 401);
  const alerts = (await record('alerts', admin)).b;
  t('the admin sees each alert, to whom, and that it arrived', alerts.items.some((i) => i.name === 'Mrs. Ngozi Bello' && i.role === 'Head of Schools' && i.title === 'A message needs your approval' && i.status === 'sent'), JSON.stringify(alerts.items.slice(0, 3)));
  const before = (await record('signins', admin)).b.total;
  await demo('user-student-leo'); await demo('user-student-leo');
  const signs = (await record('signins', admin)).b;
  t('every sign-in is listed, not only the last', signs.total === before + 2 && signs.items[0].name === signs.items[1].name, JSON.stringify(signs.items.slice(0, 2)));
  const acts = (await record('actions', admin, '&q=approve%20class')).b;
  t('actions can be searched', acts.total === 2 && acts.items.every((i) => i.title === 'APPROVE_CLASS_MESSAGE'), JSON.stringify(acts.total));

  // What the Super Admin switches off
  const may = (args, tok = admin) => act('setAccess', args, tok);
  const boot = async (tok) => J('/api/pulse/bootstrap', { headers: { authorization: 'Bearer ' + tok } });
  await rang();
  t('a leader cannot change who sees what', (await may({ group: 'parent', feature: 'points', allowed: false }, hos)).b.ok === false);
  await may({ group: 'parent', feature: 'points', allowed: false });
  const hidden = (await boot(parent)).b;
  t('points switched off for parents are not sent to them', hidden.activities.length === 0 && hidden.user.off.includes('points'), JSON.stringify(hidden.user.off));
  await award(teacher, 'Neat work');
  heard = await rang();
  t('and they get no alert about points', !heard.includes('parent:'), heard);
  await may({ group: 'parent', feature: 'points', allowed: true });
  t('switched on again they are back', (await boot(parent)).b.activities.length > 0);
  const sid = (await boot(student)).b.user.id;
  const pic = () => J('/api/avatars/student:' + (hidden.students[0] || {}).id, { method: 'DELETE', headers: { authorization: 'Bearer ' + student } });
  await may({ userId: sid, feature: 'changePhotos', allowed: false });
  t('a photo cannot be changed when that is switched off', (await pic()).s === 403);
  await may({ userId: sid, feature: 'changePhotos', allowed: true });
  const mdId = (await boot(md)).b.user.id;
  await may({ userId: mdId, viewOnly: true });
  t('someone who can only look still opens PULSE but sends nothing', (await boot(md)).s === 200 && /only look/.test((await act('sendMessage', { title: 'x', body: 'y', priority: 'general', targetAudience: 'all' }, md)).b.message));
  await may({ userId: mdId, viewOnly: false });
  await act('setAccountActive', { userId: mdId, active: false }, admin);
  t('someone locked out is out at once', (await boot(md)).s === 401);
  await act('setAccountActive', { userId: mdId, active: true }, admin);
  await rang();
  got.length = 0;

  gone.add('student');
  await award(teacher, 'Kind words');
  t('a phone that removed the app is forgotten', await until(() => !db().devices.some((d) => d.endpoint.endsWith('/student'))));
  await post('/api/notifications/push', { subscription: { ...phone('parent') } }, teacher);
  t('a phone belongs to whoever signed in last', db().devices.filter((d) => d.endpoint.endsWith('/parent')).length === 1 && db().devices.find((d) => d.endpoint.endsWith('/parent')).userId === 'user-teacher-reed');
  await post('/api/auth/logout', { endpoint: 'http://localhost:4012/parent' }, teacher);
  t('signing out stops the notifications', !db().devices.some((d) => d.endpoint.endsWith('/parent')));
} catch (e) {
  t('the run finished', false, e.stack);
} finally {
  srv.stop();
  service.close();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
