const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = process.env.PORT || 8787;
const HOST = '0.0.0.0';
const PASS = process.env.TK_ADMIN_PASS || 'tk2026';
const PUBLIC_DIR = path.join(__dirname, 'public');
const PUB = fs.existsSync(path.join(PUBLIC_DIR, 'index.html')) ? PUBLIC_DIR : __dirname;
const DATA_DIR = path.join(__dirname, 'data');
const DB = process.env.TK_DATA_FILE ? path.resolve(process.env.TK_DATA_FILE) : path.join(DATA_DIR, 'store.json');
const APK_CANDIDATES = [
  process.env.TK_APK_PATH,
  path.join(__dirname, 'Papoca3D-CriadorTK.apk'),
  path.join(__dirname, 'public', 'Papoca3D-CriadorTK.apk'),
  path.resolve(__dirname, '..', 'Papoca3D-CriadorTK.apk'),
  '/home/user/Papoca3D-CriadorTK.apk'
].filter(Boolean);
const APK = APK_CANDIDATES.find(p => fs.existsSync(p)) || APK_CANDIDATES[0];

function loadStore(){
  try { return JSON.parse(fs.readFileSync(DB, 'utf8')); }
  catch { return { events: [], visitors: {}, counts: { open: 0, download: 0, install: 0 } }; }
}
let store = loadStore();
function saveStore(){
  fs.mkdirSync(path.dirname(DB), { recursive: true });
  const tmp = DB + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, DB);
}
function hash16(s){ return crypto.createHash('sha256').update(String(s || '')).digest('hex').slice(0, 16); }
function clientIP(req){
  const xf = req.headers['x-forwarded-for'];
  if (xf) return String(xf).split(',')[0].trim();
  return req.socket.remoteAddress || '';
}
function record(type, req, body){
  body = body || {};
  const device = String(body.deviceId || body.device || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  const ua = String(req.headers['user-agent'] || body.ua || '').slice(0, 180);
  const ev = {
    t: Date.now(),
    type,
    device: device || undefined,
    ipHash: hash16(clientIP(req)),
    uaHash: hash16(ua),
    ua: ua.slice(0, 120),
    path: String(body.path || '').slice(0, 120),
    referrer: String(body.referrer || '').slice(0, 180)
  };
  ev.visitor = device ? 'd:' + device : 'h:' + ev.ipHash + '-' + ev.uaHash;
  store.counts[type] = (store.counts[type] || 0) + 1;
  const v = store.visitors[ev.visitor] || { first: ev.t, last: ev.t, opens: 0, downloads: 0 };
  v.last = ev.t;
  if (type === 'open') v.opens++;
  if (type === 'download') v.downloads++;
  store.visitors[ev.visitor] = v;
  store.events.push(ev);
  if (store.events.length > 1000) store.events = store.events.slice(-1000);
  saveStore();
  return ev;
}
function computeStats(){
  const visitors = Object.values(store.visitors || {});
  const days = {};
  for (const e of store.events || []){
    const d = new Date(e.t).toISOString().slice(0, 10);
    days[d] = days[d] || { date: d, opens: 0, downloads: 0, visitorSet: new Set() };
    if (e.type === 'open') days[d].opens++;
    if (e.type === 'download') days[d].downloads++;
    days[d].visitorSet.add(e.visitor);
  }
  const byDay = Object.values(days)
    .sort((a,b) => a.date.localeCompare(b.date))
    .slice(-14)
    .map(x => ({ date: x.date, opens: x.opens, downloads: x.downloads, uniqueVisitors: x.visitorSet.size }));
  return {
    ok: true,
    counts: {
      opens: store.counts.open || 0,
      downloads: store.counts.download || 0,
      installs: store.counts.install || 0,
      totalEvents: (store.events || []).length
    },
    uniqueVisitors: visitors.length,
    uniqueDownloaders: visitors.filter(v => v.downloads > 0).length,
    firstSeen: store.events && store.events[0] ? store.events[0].t : null,
    lastSeen: store.events && store.events.length ? store.events[store.events.length - 1].t : null,
    byDay,
    recent: [...(store.events || [])].slice(-25).reverse().map(e => ({
      t: e.t, type: e.type, device: e.device ? e.device.slice(0, 8) : '', visitor: String(e.visitor || '').slice(0, 20), ua: e.ua || ''
    }))
  };
}
function sendJSON(res, code, obj){
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-TK-Pass',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}
function readBody(req){
  return new Promise(resolve => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 65536) req.destroy();
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}
function authed(req, url){
  const h = String(req.headers.authorization || '');
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  return token === PASS || req.headers['x-tk-pass'] === PASS || url.searchParams.get('pass') === PASS;
}
function serveFile(req, res, file, contentType, opts){
  opts = opts || {};
  fs.stat(file, (err, st) => {
    if (err) { res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'}); res.end('Não achei esse arquivo.'); return; }
    const headers = {
      'Content-Type': contentType,
      'Content-Length': st.size,
      'Cache-Control': opts.noCache ? 'no-store' : 'public, max-age=60',
      'Access-Control-Allow-Origin': '*'
    };
    if (opts.download) headers['Content-Disposition'] = 'attachment; filename="Papoca3D-CriadorTK.apk"';
    const range = req.headers.range;
    let counted = false;
    if (range && !counted){
      const m = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (m){
        const start = parseInt(m[1], 10);
        const end = m[2] ? parseInt(m[2], 10) : st.size - 1;
        if (!isNaN(start) && start < st.size){
          headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + st.size;
          headers['Content-Length'] = end - start + 1;
          res.writeHead(206, headers);
          if (opts.countDownload && start === 0) record('download', req, {});
          fs.createReadStream(file, { start, end }).pipe(res);
          return;
        }
      }
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    if (opts.countDownload) record('download', req, {});
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (req.method === 'OPTIONS') { sendJSON(res, 204, {}); return; }
  if (p === '/api/health') { sendJSON(res, 200, { ok: true, service: 'criador-tk-papoca3d' }); return; }
  if (p === '/api/track' && req.method === 'POST'){
    const body = await readBody(req);
    const type = ['open','download','install'].includes(body.type) ? body.type : 'open';
    record(type, req, body);
    sendJSON(res, 200, { ok: true });
    return;
  }
  if (p === '/api/stats'){
    if (!authed(req, url)) { sendJSON(res, 401, { ok: false, error: 'senha incorreta' }); return; }
    sendJSON(res, 200, computeStats());
    return;
  }
  if (p === '/' || p === '/jogo'){
    if (req.method === 'GET' || req.method === 'HEAD') serveFile(req, res, path.join(PUB, 'index.html'), 'text/html; charset=utf-8', { noCache: true });
    else { res.writeHead(405); res.end(); }
    return;
  }
  if (p === '/baixar'){
    serveFile(req, res, path.join(PUB, 'baixar.html'), 'text/html; charset=utf-8', { noCache: true });
    return;
  }
  if (p === '/baixar/Papoca3D-CriadorTK.apk' || p === '/download' || p === '/apk'){
    if (req.method === 'GET' || req.method === 'HEAD') serveFile(req, res, APK, 'application/vnd.android.package-archive', { download: true, countDownload: true });
    else { res.writeHead(405); res.end(); }
    return;
  }
  if (p === '/painel'){
    serveFile(req, res, path.join(PUB, 'painel.html'), 'text/html; charset=utf-8', { noCache: true });
    return;
  }
  res.writeHead(404, {'Content-Type':'text/plain; charset=utf-8'});
  res.end('404 — não achei essa rota.');
});

server.listen(PORT, HOST, () => {
  console.log('Criador TK servidor rodando em http://' + HOST + ':' + PORT);
  console.log('APK:', APK);
  console.log('Dados:', DB);
});
