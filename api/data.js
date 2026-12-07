import { put, list, del } from '@vercel/blob';

// PIN guru: atur lewat Environment Variable TEACHER_PIN di Vercel
const PIN = process.env.TEACHER_PIN || 'guru123';
const opt = { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 };
const clean = (s) => String(s || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 40);
const save = (path, obj) => put(path, JSON.stringify(obj), opt);

async function find(path) {
  const r = await list({ prefix: path });
  return r.blobs.find((b) => b.pathname === path);
}
async function read(path) {
  const b = await find(path);
  if (!b) return null;
  const x = await fetch(b.url + '?t=' + Date.now());
  return x.json();
}
async function all(prefix) {
  const out = [];
  let cursor;
  do {
    const r = await list({ prefix, cursor });
    const items = await Promise.all(
      r.blobs.map((b) => fetch(b.url + '?t=' + Date.now()).then((x) => x.json()).catch(() => null))
    );
    out.push(...items.filter(Boolean));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}

export default async function handler(req, res) {
  try {
    const guru = (req.headers['x-pin'] || '') === PIN;

    if (req.method === 'GET') {
      const quizzes = await all('quizzes/');
      if (!guru) {
        // siswa tidak menerima kunci jawaban
        const safe = quizzes.map((q) => ({ ...q, qs: q.qs.map(({ k, ...x }) => x) }));
        return res.status(200).json({ quizzes: safe, results: [] });
      }
      return res.status(200).json({ quizzes, results: await all('results/') });
    }

    const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

    if (b.type === 'result') {
      const it = b.item || {};
      const id = clean(it.id);
      const quizId = clean(it.quizId);
      const q = await read(`quizzes/${quizId}.json`);
      if (!id || !q) return res.status(400).json({ error: 'Kuis tidak ditemukan' });
      const ans = Array.isArray(it.ans) ? it.ans.slice(0, q.qs.length) : [];
      const ben = q.qs.reduce((n, x, i) => n + (x.t === 'mc' && ans[i] === x.k ? 1 : 0), 0);
      const r = { id, quizId, name: String(it.name || '').slice(0, 80), kelas: String(it.kelas || '').slice(0, 40), ans, es: {}, ts: Date.now(), ben };
      await save(`results/${id}.json`, r);
      return res.status(200).json({ ok: 1, ben });
    }

    if (!guru) return res.status(401).json({ error: 'PIN salah' });

    if (b.type === 'login') return res.status(200).json({ ok: 1 });

    if (b.type === 'quiz') {
      const it = b.item || {};
      const id = clean(it.id);
      if (!id) return res.status(400).json({ error: 'ID kosong' });
      await save(`quizzes/${id}.json`, { id, title: String(it.title || 'Kuis').slice(0, 120), qs: it.qs || [] });
      return res.status(200).json({ ok: 1 });
    }

    if (b.type === 'es') {
      const path = `results/${clean(b.id)}.json`;
      const r = await read(path);
      if (!r) return res.status(404).json({ error: 'Hasil tidak ada' });
      r.es = r.es || {};
      r.es[b.i] = Math.max(0, Math.min(10, Number(b.v) || 0));
      await save(path, r);
      return res.status(200).json({ ok: 1 });
    }

    if (b.type === 'del') {
      const folder = b.kind === 'quiz' ? 'quizzes' : 'results';
      const f = await find(`${folder}/${clean(b.id)}.json`);
      if (f) await del(f.url);
      return res.status(200).json({ ok: 1 });
    }

    return res.status(400).json({ error: 'Perintah tidak dikenal' });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}
