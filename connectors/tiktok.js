const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

const AUTH_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const API = (process.env.TIKTOK_API_URL || 'https://open.tiktokapis.com').replace(/\/+$/, '');
const CHAMPS_VIDEO = 'id,title,video_description,create_time,share_url,view_count,like_count,comment_count,share_count';
const CACHE_MS = 60 * 1000;

class TiktokError extends Error {
  constructor(message, status = 502, code = '') { super(message); this.status = status; this.code = code; }
}

const REMEDES = {
  invalid_client: 'TikTok refuse la clé de l’application. Vérifiez TIKTOK_CLIENT_KEY et TIKTOK_CLIENT_SECRET dans .env (copiés depuis developers.tiktok.com), puis redémarrez Mande-IA.',
  invalid_request: 'TikTok refuse la demande de jeton. Vérifiez TIKTOK_CLIENT_KEY et TIKTOK_CLIENT_SECRET dans .env, puis reliez TikTok à nouveau avec /api/tiktok/connecter.',
  unauthorized_client: 'L’application TikTok n’est pas autorisée. Vérifiez son état sur developers.tiktok.com.',
  scope_not_authorized: 'Une permission manque. Reliez TikTok à nouveau avec /api/tiktok/connecter et cochez toutes les cases.',
  scope_permission_missed: 'Une permission manque. Reliez TikTok à nouveau avec /api/tiktok/connecter et cochez toutes les cases.',
  access_token_invalid: 'Le jeton n’est plus valide. Reliez TikTok à nouveau avec /api/tiktok/connecter.',
  rate_limit_exceeded: 'TikTok limite les demandes. Réessayez dans quelques minutes.'
};
const erreurTiktok = (code, status = 502) => new TiktokError(REMEDES[code] || 'TikTok ne répond pas pour le moment.', status, code);

const court = (texte, max = 120) => { const t = String(texte || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
const nombre = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function setupTiktok(app, { db, getUser, now }) {
  db.exec('CREATE TABLE IF NOT EXISTS tiktok_compte (id INTEGER PRIMARY KEY CHECK (id = 1), jeton TEXT NOT NULL, open_id TEXT, scopes TEXT, connecte_le TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS drive_cle (id INTEGER PRIMARY KEY CHECK (id = 1), cle TEXT NOT NULL)');
  const cleStockee = () => {
    const ligne = db.prepare('SELECT cle FROM drive_cle WHERE id = 1').get();
    if (ligne) return ligne.cle;
    db.prepare('INSERT OR IGNORE INTO drive_cle (id, cle) VALUES (1, ?)').run(crypto.randomBytes(32).toString('hex'));
    return db.prepare('SELECT cle FROM drive_cle WHERE id = 1').get().cle;
  };
  const cle = crypto.createHash('sha256').update(`mande-ia-tiktok:${process.env.DRIVE_CLE || cleStockee()}`).digest();
  let acces = { jeton: '', expire: 0 };
  let cache = { quand: 0, valeur: null };
  let renouvellement = null;

  const proprietaire = () => String(process.env.TIKTOK_PROPRIETAIRE || process.env.GMAIL_PROPRIETAIRE || process.env.DRIVE_PROPRIETAIRE || process.env.META_PROPRIETAIRE || '').trim().toLowerCase();
  const scopes = () => String(process.env.TIKTOK_SCOPES || 'user.info.basic,video.list').replace(/\s+/g, '');
  const actif = () => process.env.TIKTOK_LECTURE !== 'false' && Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET && proprietaire());
  const utilisateur = (req) => (req.session.userId ? getUser(req.session.userId) : null);
  const estProprietaire = (user) => Boolean(user && actif() && String(user.email || '').toLowerCase() === proprietaire());
  const retour = () => `${String(process.env.PUBLIC_URL || 'https://ia.mintaservices.com').replace(/\/+$/, '')}/api/tiktok/retour`;
  const compte = () => db.prepare('SELECT jeton, open_id, scopes, connecte_le FROM tiktok_compte WHERE id = 1').get();
  const connecte = () => actif() && Boolean(compte());

  function chiffrer(texte) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', cle, iv);
    const donnees = Buffer.concat([c.update(texte, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), donnees]).toString('base64');
  }
  function dechiffrer(texte) {
    const brut = Buffer.from(texte, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', cle, brut.subarray(0, 12));
    d.setAuthTag(brut.subarray(12, 28));
    return Buffer.concat([d.update(brut.subarray(28)), d.final()]).toString('utf8');
  }
  function oublier() { db.prepare('DELETE FROM tiktok_compte WHERE id = 1').run(); acces = { jeton: '', expire: 0 }; cache = { quand: 0, valeur: null }; }

  async function jetonTiktok(params) {
    const response = await fetch(`${API}/v2/oauth/token/`, {
      method: 'POST',
      signal: AbortSignal.timeout(20000),
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'cache-control': 'no-cache' },
      body: new URLSearchParams({ client_key: process.env.TIKTOK_CLIENT_KEY, client_secret: process.env.TIKTOK_CLIENT_SECRET, ...params })
    });
    return { ok: response.ok, data: await response.json().catch(() => ({})) };
  }

  function garder(data) {
    if (data.refresh_token) db.prepare('INSERT INTO tiktok_compte (id, jeton, open_id, scopes, connecte_le) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET jeton = excluded.jeton, open_id = COALESCE(excluded.open_id, tiktok_compte.open_id), scopes = COALESCE(excluded.scopes, tiktok_compte.scopes)').run(chiffrer(data.refresh_token), data.open_id || null, data.scope || null, now());
    acces = { jeton: data.access_token || '', expire: data.access_token ? Date.now() + Math.max(60, (Number(data.expires_in) || 7200) - 120) * 1000 : 0 };
  }

  // TikTok change le jeton à chaque renouvellement : deux renouvellements en même temps s'annulent l'un l'autre.
  function jetonAcces() {
    if (acces.jeton && Date.now() < acces.expire) return Promise.resolve(acces.jeton);
    if (!renouvellement) renouvellement = renouveler().finally(() => { renouvellement = null; });
    return renouvellement;
  }

  async function renouveler() {
    const ligne = compte();
    if (!ligne) throw new TiktokError('TikTok n’est pas relié. Ouvrez /api/tiktok/connecter.', 409);
    let refresh;
    try { refresh = dechiffrer(ligne.jeton); } catch { oublier(); throw new TiktokError('TikTok doit être relié à nouveau.', 409); }
    const { ok, data } = await jetonTiktok({ grant_type: 'refresh_token', refresh_token: refresh });
    if (!ok || !data.access_token) {
      console.error('TikTok, jeton :', data.error, data.error_description);
      if (data.error === 'invalid_grant') { oublier(); throw new TiktokError('L’accès à TikTok a expiré. Reliez-le à nouveau avec /api/tiktok/connecter.', 409); }
      throw erreurTiktok(data.error);
    }
    garder(data);
    return acces.jeton;
  }

  async function tiktok(chemin, { methode = 'GET', corps, reprise = false } = {}) {
    const jeton = await jetonAcces();
    const response = await fetch(`${API}${chemin}`, {
      method: methode,
      signal: AbortSignal.timeout(20000),
      headers: { authorization: `Bearer ${jeton}`, ...(corps ? { 'content-type': 'application/json' } : {}) },
      body: corps ? JSON.stringify(corps) : undefined
    });
    const data = await response.json().catch(() => ({}));
    const code = data?.error?.code;
    if (!response.ok || (code && code !== 'ok')) {
      console.error('TikTok :', response.status, code, data?.error?.message);
      if (code === 'access_token_invalid') {
        if (acces.jeton === jeton) acces = { jeton: '', expire: 0 };
        if (!reprise) return tiktok(chemin, { methode, corps, reprise: true });
      }
      throw erreurTiktok(code || `http-${response.status}`, response.status === 429 ? 429 : response.status === 401 || response.status === 403 ? 409 : 502);
    }
    return data.data || {};
  }

  async function consulter() {
    if (cache.valeur && Date.now() - cache.quand < CACHE_MS) return cache.valeur;
    const avecStats = (compte()?.scopes || scopes()).split(',').includes('user.info.stats');
    const champsUser = ['display_name', ...(avecStats ? ['follower_count', 'likes_count', 'video_count'] : [])].join(',');
    let erreurProfil = null;
    const [profil, liste] = await Promise.all([
      tiktok(`/v2/user/info/?fields=${champsUser}`).catch((error) => { console.error('TikTok, profil :', error.message); erreurProfil = error; return {}; }),
      tiktok(`/v2/video/list/?fields=${CHAMPS_VIDEO}`, { methode: 'POST', corps: { max_count: 10 } })
    ]);
    const videos = (liste.videos || []).map((v) => ({
      titre: court(v.title || v.video_description, 90) || 'vidéo sans titre',
      date: v.create_time ? new Date(v.create_time * 1000).toISOString().slice(0, 10) : '',
      vues: nombre(v.view_count),
      jaime: nombre(v.like_count),
      commentaires: nombre(v.comment_count),
      partages: nombre(v.share_count)
    }));
    const total = (k) => videos.reduce((n, v) => n + v[k], 0);
    const u = profil.user || {};
    const valeur = {
      compte: u.display_name || 'compte TikTok',
      ...(avecStats && profil.user ? { abonnes: nombre(u.follower_count), jaime_total: nombre(u.likes_count), nombre_videos: nombre(u.video_count) } : {}),
      dernieres_videos: videos,
      totaux_10_dernieres: { vues: total('vues'), jaime: total('jaime'), commentaires: total('commentaires'), partages: total('partages') },
      note: 'TikTok donne le nombre de commentaires, pas leur texte.'
    };
    cache = { quand: Date.now(), valeur, erreurProfil };
    return valeur;
  }

  const decrireErreur = (titre, error) => [`❌ ${titre} : ${error instanceof TiktokError ? error.message : `connexion à TikTok impossible (${error.message})`}`, `Code TikTok : ${error.code || 'aucun'}`];
  const limite = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });

  app.get('/api/tiktok/etat', (req, res) => {
    const user = utilisateur(req);
    res.json(estProprietaire(user) ? { proprietaire: true, connecte: connecte() } : { proprietaire: false });
  });

  app.get('/api/tiktok/connecter', (req, res) => {
    if (!estProprietaire(utilisateur(req))) return res.redirect('/?tiktok=refuse');
    const etat = crypto.randomBytes(24).toString('hex');
    req.session.tiktokEtat = etat;
    const params = new URLSearchParams({ client_key: process.env.TIKTOK_CLIENT_KEY, response_type: 'code', scope: scopes(), redirect_uri: retour(), state: etat });
    req.session.save(() => res.redirect(`${AUTH_URL}?${params}`));
  });

  app.get('/api/tiktok/retour', async (req, res) => {
    const attendu = req.session.tiktokEtat;
    delete req.session.tiktokEtat;
    if (!estProprietaire(utilisateur(req)) || !attendu || req.query.state !== attendu) return res.redirect('/?tiktok=refuse');
    if (req.query.error || !req.query.code) return res.redirect('/?tiktok=annule');
    try {
      const { ok, data } = await jetonTiktok({ grant_type: 'authorization_code', code: String(req.query.code), redirect_uri: retour() });
      if (!ok || !data.refresh_token) { console.error('TikTok, autorisation :', data.error || 'pas de refresh_token', data.error_description || ''); return res.redirect('/?tiktok=erreur'); }
      if (!String(data.scope || '').split(',').includes('video.list')) return res.redirect('/?tiktok=annule');
      garder(data);
      cache = { quand: 0, valeur: null };
      console.log('TikTok relié à Mande-IA (lecture seule).');
      res.redirect('/?tiktok=ok');
    } catch (error) {
      console.error('TikTok, retour :', error.message);
      res.redirect('/?tiktok=erreur');
    }
  });

  app.post('/api/tiktok/deconnecter', async (req, res) => {
    if (!estProprietaire(utilisateur(req))) return res.status(403).json({ error: 'Réservé au propriétaire.' });
    if (compte()) {
      try {
        const jeton = await jetonAcces();
        await fetch(`${API}/v2/oauth/revoke/`, { method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_key: process.env.TIKTOK_CLIENT_KEY, client_secret: process.env.TIKTOK_CLIENT_SECRET, token: jeton }) });
      } catch {}
      oublier();
    }
    res.json({ success: true });
  });

  app.post('/api/tiktok/consulter', limite, async (req, res) => {
    if (!estProprietaire(utilisateur(req))) return res.status(403).json({ error: 'Réservé au propriétaire.' });
    try { res.json(await consulter()); }
    catch (error) { res.status(error.status || 502).json({ error: error instanceof TiktokError ? error.message : 'TikTok ne répond pas pour le moment.' }); }
  });

  app.get('/api/tiktok/diagnostic', limite, async (req, res) => {
    const coche = (ok) => (ok ? '✅' : '❌');
    const user = utilisateur(req);
    const lignes = ['Diagnostic TikTok de Mande-IA', ''];
    lignes.push(`${coche(process.env.TIKTOK_CLIENT_KEY)} TIKTOK_CLIENT_KEY`);
    lignes.push(`${coche(process.env.TIKTOK_CLIENT_SECRET)} TIKTOK_CLIENT_SECRET`);
    lignes.push(`${coche(proprietaire())} Propriétaire : TIKTOK_PROPRIETAIRE (ou GMAIL_PROPRIETAIRE)`);
    lignes.push(`Scopes demandés : ${scopes()}`);
    lignes.push(`Adresse de retour à déclarer chez TikTok (Login Kit → Redirect URI) : ${retour()}`);
    if (!actif()) lignes.push('', 'À faire : ajoutez les lignes manquantes dans .env, puis redémarrez le projet Node.');
    else if (!estProprietaire(user)) lignes.push('', 'À faire : connectez-vous à Mande-IA avec l’adresse du propriétaire.');
    else {
      lignes.push(`${coche(connecte())} TikTok relié${compte()?.connecte_le ? ` (depuis ${compte().connecte_le.slice(0, 10)})` : ''}`);
      if (!connecte()) lignes.push('', `À faire : ouvrez ${retour().replace(/retour$/, 'connecter')} et acceptez chez TikTok.`);
      else {
        try { const v = await consulter(); lignes.push(`✅ Lecture OK : ${v.compte}, ${v.dernieres_videos.length} vidéos lues, ${v.totaux_10_dernieres.vues} vues au total`); if (cache.erreurProfil) lignes.push(...decrireErreur('Profil', cache.erreurProfil)); }
        catch (error) { lignes.push(...decrireErreur('Lecture', error)); }
      }
    }
    res.type('text/plain; charset=utf-8').set('Cache-Control', 'no-store').send(lignes.join('\n'));
  });

  return { point: () => (connecte() ? consulter() : null), verifier: async () => (connecte() ? { valeur: await consulter(), erreurProfil: cache.erreurProfil } : null), connecte };
}

module.exports = { setupTiktok };
