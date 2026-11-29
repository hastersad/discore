const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000;
const FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const UI = path.join(__dirname, '..', 'renderer');
const TYPES = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.js': 'text/javascript; charset=utf-8' };
let S = { users: {}, chats: {} }, pool = null, timer = null;

// Хранилище: файл (локально) или Postgres, если задан DATABASE_URL (бесплатно, например Neon)
async function load() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
    await pool.query('create table if not exists kv(k text primary key, v jsonb)');
    const r = await pool.query("select v from kv where k='state'");
    if (r.rows[0]) S = r.rows[0].v;
  } else if (fs.existsSync(FILE)) S = JSON.parse(fs.readFileSync(FILE, 'utf8'));
}
function save() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      if (pool) await pool.query("insert into kv values('state',$1) on conflict(k) do update set v=$1", [JSON.stringify(S)]);
      else fs.writeFileSync(FILE, JSON.stringify(S));
    } catch (e) { console.error('save failed', e.message); }
  }, 500);
}

const server = http.createServer((req, res) => {
  let p = req.url.split('?')[0];
  if (p === '/health') { res.writeHead(200); return res.end('ok'); }
  if (p === '/') p = '/index.html';
  const f = path.join(UI, path.normalize(p));
  if (!f.startsWith(UI) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain' });
  fs.createReadStream(f).pipe(res);
});

const wss = new WebSocketServer({ server });
const online = new Map();
const U = id => S.users[id];
const key = (a, b) => [a, b].sort().join('|');
const out = (c, o) => c && c.ws.readyState === 1 && c.ws.send(JSON.stringify(o));
const hash = (p, s) => crypto.scryptSync(p, s, 32).toString('hex');
const view = u => ({
  t: 'state',
  friends: u.friends.map(f => ({ name: U(f).name, online: online.has(f), avatar: U(f).avatar || '' })),
  inc: u.inc.map(f => U(f).name), out: u.out.map(f => U(f).name)
});
const push = id => online.has(id) && out(online.get(id), view(U(id)));
function link(a, b) {
  for (const [x, y] of [[a, b], [b, a]]) {
    const u = U(x);
    u.inc = u.inc.filter(i => i !== y); u.out = u.out.filter(i => i !== y);
    if (!u.friends.includes(y)) u.friends.push(y);
    push(x);
  }
  save();
}

function auth(c, m, err) {
  const id = String(m.user || '').trim().toLowerCase(), A = { auth: true };
  let u = U(id);
  if (m.mode === 'register') {
    if (!/^[a-zа-яё0-9_]{3,20}$/i.test(id)) return err('Имя: 3–20 символов, буквы, цифры или _', A);
    if (u) return err('Это имя уже занято', A);
    if (String(m.pass || '').length < 4) return err('Пароль слишком короткий (минимум 4 символа)', A);
    const salt = crypto.randomBytes(16).toString('hex');
    u = S.users[id] = { name: String(m.user).trim(), salt, hash: hash(m.pass, salt), tokens: [], friends: [], inc: [], out: [] };
  } else if (m.mode === 'token') {
    if (!u || !u.tokens.includes(m.token)) return err('Войди заново', A);
  } else if (!u || !crypto.timingSafeEqual(Buffer.from(hash(String(m.pass || ''), u.salt)), Buffer.from(u.hash))) {
    return err('Неверное имя или пароль', A);
  }
  const old = online.get(id);
  if (old && old !== c) { old.id = null; old.ws.close(); }
  let token = m.mode === 'token' ? m.token : crypto.randomBytes(24).toString('hex');
  if (m.mode !== 'token') u.tokens = [...u.tokens, token].slice(-5);
  c.id = id; online.set(id, c); save();
  out(c, { t: 'authed', name: u.name, token });
  push(id); u.friends.forEach(push);
}

wss.on('connection', ws => {
  const c = { ws, id: null };
  ws.isAlive = true; ws.on('pong', () => ws.isAlive = true);
  const err = (text, x = {}) => out(c, { t: 'err', text, ...x });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'auth') return auth(c, m, err);
    if (!c.id) return;
    const me = U(c.id), to = String(m.to || m.user || m.with || '').toLowerCase(), peer = U(to);
    switch (m.t) {
      case 'addfriend':
        if (!peer) return err('Пользователь не найден');
        if (to === c.id) return err('Это ты сам');
        if (me.friends.includes(to)) return err('Вы уже друзья');
        if (me.inc.includes(to)) return link(c.id, to);
        if (!me.out.includes(to)) { me.out.push(to); peer.inc.push(c.id); }
        push(c.id); push(to); save(); break;
      case 'accept': if (me.inc.includes(to)) link(c.id, to); break;
      case 'decline':
        me.inc = me.inc.filter(x => x !== to); me.out = me.out.filter(x => x !== to);
        if (peer) { peer.out = peer.out.filter(x => x !== c.id); peer.inc = peer.inc.filter(x => x !== c.id); }
        push(c.id); push(to); save(); break;
      case 'history':
        if (peer && me.friends.includes(to)) out(c, { t: 'hist', with: peer.name, msgs: S.chats[key(c.id, to)] || [] });
        break;
      case 'dm': {
        const text = String(m.text || '').trim().slice(0, 2000);
        if (!text || !peer || !me.friends.includes(to)) break;
        const now = Date.now(); c.hits = (c.hits || []).filter(t => now - t < 10000);
        if (c.hits.length >= 8) return err('Слишком часто, подожди несколько секунд');
        c.hits.push(now);
        const msg = { id: crypto.randomUUID(), from: me.name, text, ts: now, replyTo: m.replyTo || null, react: {} };
        const k = key(c.id, to), a = S.chats[k] = S.chats[k] || [];
        a.push(msg); if (a.length > 300) a.shift(); save();
        out(c, { t: 'dm', peer: peer.name, msg }); out(online.get(to), { t: 'dm', peer: me.name, msg });
        break;
      }
      case 'edit': case 'delete': case 'react': {
        if (!peer || !me.friends.includes(to)) break;
        const a = S.chats[key(c.id, to)] || [], i = a.findIndex(x => x.id === m.id), msg = a[i];
        if (!msg) break;
        if (m.t === 'react') {
          const em = String(m.emoji || '').slice(0, 8); if (!em) break;
          msg.react = msg.react || {}; const u = msg.react[em] = msg.react[em] || [];
          const j = u.indexOf(me.name); if (j < 0) u.push(me.name); else u.splice(j, 1);
          if (!u.length) delete msg.react[em];
        } else if (msg.from !== me.name) break;
        else if (m.t === 'edit') { const text = String(m.text || '').trim().slice(0, 2000); if (!text) break; msg.text = text; msg.edited = true; }
        else a.splice(i, 1);
        save();
        const ev = m.t === 'delete' ? { t: 'del', id: m.id } : { t: 'upd', msg };
        out(c, { ...ev, peer: peer.name }); out(online.get(to), { ...ev, peer: me.name });
        break;
      }
      case 'avatar': {
        const d = String(m.data || '');
        if (!/^data:image\/(jpeg|png);base64,/.test(d) || d.length > 40000) return err('Картинка слишком большая');
        me.avatar = d; save(); push(c.id); me.friends.forEach(push); break;
      }
      case 'call': case 'answer': case 'sig': case 'hangup': {
        if (!peer || !me.friends.includes(to)) break;
        const target = online.get(to);
        if (!target) { if (m.t === 'call') err('Друг сейчас не в сети', { call: true }); break; }
        out(target, { t: { call: 'ring', answer: 'answered', sig: 'sig', hangup: 'hangup' }[m.t], from: me.name, ok: m.ok, d: m.d });
      }
    }
  });
  ws.on('close', () => {
    if (c.id && online.get(c.id) === c) { online.delete(c.id); U(c.id).friends.forEach(push); }
  });
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; ws.ping(); }), 30000);

load().then(() => server.listen(PORT, () => console.log('Discore server: http://localhost:' + PORT)));
