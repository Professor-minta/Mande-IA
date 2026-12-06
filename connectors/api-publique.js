const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

const MAX_CLES = 5;
const PREFIXE = 'mia_';
const hacher = (cle) => crypto.createHash('sha256').update(cle).digest('hex');
const nouvelleCle = () => PREFIXE + crypto.randomBytes(24).toString('base64url');

function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, prefix TEXT NOT NULL, hash TEXT UNIQUE NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT, revoked_at TEXT); CREATE INDEX IF NOT EXISTS api_keys_user ON api_keys(user_id);`);
}

function erreurApi(res, status, message, type = 'invalid_request_error') {
  return res.status(status).json({ error: { message, type } });
}

function setupApiPublique(app, deps) {
  const { db, getUser, now, id, isPro, countFor, addCount, limites, catalogueModeles, reglagesModele, sourcesPour, parseMessages, ollama } = deps;
  migrate(db);

  const identite = (user) => `user:${user.id}`;
  const quota = (user) => { const used = countFor(identite(user)); const limit = isPro(user) ? limites.pro : limites.free; return { used, limit, remaining: Math.max(0, limit - used), plan: isPro(user) ? 'pro' : 'free' }; };

  const requireSession = (req, res, next) => { const user = req.session.userId ? getUser(req.session.userId) : null; if (!user) return res.status(401).json({ error: 'Connectez-vous pour gérer vos clés API.' }); req.user = user; next(); };
  const listeCles = (userId) => db.prepare('SELECT id, name, prefix, created_at, last_used_at FROM api_keys WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC').all(userId);

  app.get('/api/cles', requireSession, (req, res) => res.set('Cache-Control', 'no-store').json({ cles: listeCles(req.user.id), quota: quota(req.user), max: MAX_CLES }));
  app.post('/api/cles', requireSession, (req, res) => {
    if (listeCles(req.user.id).length >= MAX_CLES) return res.status(400).json({ error: `Maximum ${MAX_CLES} clés actives. Révoquez-en une d’abord.` });
    const nom = String(req.body?.nom || '').trim().slice(0, 40) || 'Ma clé';
    const cle = nouvelleCle();
    const ligne = { id: id(), name: nom, prefix: `${cle.slice(0, 8)}…${cle.slice(-4)}`, created_at: now(), last_used_at: null };
    db.prepare('INSERT INTO api_keys (id, user_id, name, prefix, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(ligne.id, req.user.id, ligne.name, ligne.prefix, hacher(cle), ligne.created_at);
    res.set('Cache-Control', 'no-store').status(201).json({ cle, ...ligne });
  });
  app.delete('/api/cles/:id', requireSession, (req, res) => {
    const r = db.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL').run(now(), req.params.id, req.user.id);
    if (!r.changes) return res.status(404).json({ error: 'Clé introuvable.' });
    res.json({ ok: true });
  });

  app.use('/api/v1', (req, res, next) => {
    res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-API-Key', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'cross-origin' });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const authentifier = (req, res, next) => {
    const entete = String(req.get('authorization') || '');
    const cle = entete.startsWith('Bearer ') ? entete.slice(7).trim() : String(req.get('x-api-key') || '').trim();
    if (!cle.startsWith(PREFIXE)) return erreurApi(res, 401, 'Clé API manquante. Ajoutez l’en-tête « Authorization: Bearer mia_… ». Créez une clé sur https://ia.mintaservices.com/api', 'authentication_error');
    const ligne = db.prepare('SELECT id, user_id FROM api_keys WHERE hash = ? AND revoked_at IS NULL').get(hacher(cle));
    const user = ligne ? getUser(ligne.user_id) : null;
    if (!user) return erreurApi(res, 401, 'Clé API invalide ou révoquée.', 'authentication_error');
    db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(now(), ligne.id);
    req.apiUser = user; req.apiKeyId = ligne.id;
    next();
  };
  const parCle = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.apiKeyId, handler: (req, res) => erreurApi(res, 429, 'Trop de requêtes : 20 par minute maximum par clé.', 'rate_limit_error') });

  const modelesPour = (user) => catalogueModeles({ ollama, pro: isPro(user) }).filter((s) => s.id !== 'design').flatMap((s) => s.modeles).filter((m) => !m.verrouille);

  app.get('/api/v1/models', authentifier, parCle, (req, res) => {
    res.json({ object: 'list', data: modelesPour(req.apiUser).map((m) => ({ id: m.id, object: 'model', owned_by: 'mande-ia', name: m.nom, description: m.detail })) });
  });

  app.get('/api/v1/usage', authentifier, parCle, (req, res) => res.json(quota(req.apiUser)));

  app.post('/api/v1/chat/completions', authentifier, parCle, async (req, res) => {
    const user = req.apiUser;
    const modele = String(req.body?.model || 'mande-ia-v3');
    if (!modelesPour(user).some((m) => m.id === modele)) return erreurApi(res, 400, `Modèle inconnu ou réservé au plan Pro : ${modele}. Voir GET /api/v1/models.`);
    const messages = parseMessages(req.body?.messages);
    if (!messages) return erreurApi(res, 400, 'messages doit être une liste de { role: "user" | "assistant", content: "…" } qui finit par un message user.');
    const q = quota(user);
    if (q.remaining <= 0) return erreurApi(res, 429, `Quota du jour atteint (${q.limit} requêtes, plan ${q.plan}). Revenez demain ou passez Pro : https://ia.mintaservices.com/paiement`, 'quota_exceeded');
    addCount(identite(user), 1);
    const preference = ['auto', 'bm', 'fr', 'en'].includes(req.body?.language) ? req.body.language : 'auto';
    const reglages = reglagesModele(modele, { pro: isPro(user) });
    const flux = req.body?.stream === true;
    const ident = `chatcmpl-${crypto.randomBytes(12).toString('hex')}`;
    const cree = Math.floor(Date.now() / 1000);
    const controller = new AbortController();
    res.on('close', () => { if (!res.writableFinished) controller.abort(); });
    const morceau = (delta, fin = null) => ({ id: ident, object: 'chat.completion.chunk', created: cree, model: reglages.id, choices: [{ index: 0, delta, finish_reason: fin }] });
    if (flux) {
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no', connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(morceau({ role: 'assistant', content: '' }))}\n\n`);
    }
    let texte = '';
    try {
      const sources = sourcesPour(reglages, null);
      let premiere = null;
      for (const [i, source] of sources.entries()) {
        try {
          for await (const t of source({ messages, preference, file: null, signal: controller.signal, reglages })) { texte += t; if (flux && !res.writableEnded) res.write(`data: ${JSON.stringify(morceau({ content: t }))}\n\n`); }
          break;
        } catch (error) {
          premiere = premiere || error;
          if (texte || controller.signal.aborted || i === sources.length - 1) throw premiere;
        }
      }
      if (!texte.trim()) throw Object.assign(new Error('Réponse vide. Reformulez la question.'), { status: 502 });
      if (flux) { res.write(`data: ${JSON.stringify(morceau({}, 'stop'))}\n\n`); res.write('data: [DONE]\n\n'); return res.end(); }
      return res.json({ id: ident, object: 'chat.completion', created: cree, model: reglages.id, choices: [{ index: 0, message: { role: 'assistant', content: texte }, finish_reason: 'stop' }], usage: { requests_today: q.used + 1, daily_limit: q.limit } });
    } catch (error) {
      if (!texte.trim() || !flux) addCount(identite(user), -1);
      if (controller.signal.aborted) return res.end();
      const message = error.status ? error.message : 'Mande-IA est momentanément indisponible. Réessayez.';
      if (!error.status) console.error('API v1:', error.message);
      if (flux) { if (!res.writableEnded) { res.write(`data: ${JSON.stringify({ error: { message, type: 'api_error' } })}\n\n`); res.end(); } return; }
      return erreurApi(res, error.status && error.status < 600 ? error.status : 502, message, 'api_error');
    }
  });

  app.use('/api/v1', (req, res) => erreurApi(res, 404, `Route inconnue : ${req.method} ${req.originalUrl}. Documentation : https://ia.mintaservices.com/api`));
}

module.exports = { setupApiPublique };
