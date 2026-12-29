const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tls = require('tls');
const rateLimit = require('express-rate-limit');

const RACINE = path.join(__dirname, '..');
const PAGE = path.join(__dirname, 'tableau.html');
const DATA = (process.env.DATA_URL || 'https://data.mintaservices.com').replace(/\/+$/, '');
const SITE = (process.env.SITE_URL || 'https://mintaservices.com').replace(/\/+$/, '');
const STUDIO = (process.env.STUDIO_URL || 'https://studio.mintaservices.com').replace(/\/+$/, '');
const RAW = (process.env.GITHUB_RAW_URL || 'https://raw.githubusercontent.com').replace(/\/+$/, '');
const API_GITHUB = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
const COMPTE = 'Professor-minta';
const VERSION_MS = 2 * 60 * 1000;
const JOURS_CERTIFICAT = 10;

const COMMANDES = {
  mandeia: 'cd /www/wwwroot/mande-ia-v2 && git pull --ff-only origin main && chown -R www:www .',
  data: '/bin/cp -af /www/wwwroot/mande-ia-v2/data-collections/. /www/wwwroot/data.mintaservices.com/',
  nginx: 'find /www/server/nginx/proxy_cache_dir -type f -delete; /etc/init.d/nginx reload',
  site: 'cd /www/wwwroot/minta-services-site && git pull --ff-only origin main && cp -a site/. /www/wwwroot/mintaservices.com/',
  academy: 'cd /www/wwwroot/minta-academy-site && git pull --ff-only origin main && cp -a site/. /www/wwwroot/mintaservices.com/academy/',
  emailsData: "M=/www/wwwroot/mande-ia-v2/.env; D=/www/wwwroot/data.mintaservices.com/.env; sed -i -E '/^(BREVO_API_KEY|MAIL_FROM)=/d' $D; (echo; grep -E '^(BREVO_API_KEY|MAIL_FROM)=' $M) >> $D; grep -oE '^(BREVO_API_KEY|MAIL_FROM)=.' $D | cut -d= -f1",
  jeton: "M=/www/wwwroot/mande-ia-v2/.env; sed -i '/^DATA_ADMIN_TOKEN=/d' $M; (echo; grep '^ADMIN_TOKEN=' /www/wwwroot/data.mintaservices.com/.env | sed 's/^/DATA_/') >> $M"
};

const probleme = (message, plus = {}) => { throw Object.assign(new Error(message), { status: 502, ...plus }); };
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

function revisionLocale(dossier = path.join(RACINE, '.git')) {
  try {
    const tete = fs.readFileSync(path.join(dossier, 'HEAD'), 'utf8').trim();
    if (!tete.startsWith('ref: ')) return tete;
    const ref = tete.slice(5);
    try { return fs.readFileSync(path.join(dossier, ref), 'utf8').trim(); } catch {}
    return fs.readFileSync(path.join(dossier, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`))?.split(' ')[0] || null;
  } catch { return null; }
}

async function lire(url, options = {}) {
  const reponse = await fetch(url, { signal: AbortSignal.timeout(12000), ...options, headers: { 'user-agent': 'Mande-IA', 'cache-control': 'no-cache', ...options.headers } });
  if (!reponse.ok) probleme(`Le service répond avec une erreur (code ${reponse.status}).`, { http: reponse.status });
  return reponse;
}
const texte = async (url, options) => (await lire(url, options)).text();

function joursCertificat(hote) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: hote, port: 443, servername: hote, timeout: 8000 }, () => {
      const fin = Date.parse(socket.getPeerCertificate().valid_to);
      socket.destroy();
      resolve(Math.floor((fin - Date.now()) / 86400000));
    });
    socket.on('timeout', () => socket.destroy(new Error('délai dépassé')));
    socket.on('error', reject);
  });
}

function setupTableau(app, { db, getUser, bureau, espace, developpeurs, stats }) {
  const demarree = revisionLocale();
  const { essai } = espace;
  const un = (sql, ...args) => { try { return db.prepare(sql).get(...args)?.n ?? 0; } catch { return 0; } };
  const tous = (sql, ...args) => { try { return db.prepare(sql).all(...args); } catch { return []; } };
  const utilisateur = (req) => (req.session?.userId ? getUser(req.session.userId) : null);
  const jeton = () => String(process.env.DATA_ADMIN_TOKEN || '').trim();

  const verifier = async (nom, fonction, faire, commande) => {
    let consigne = { faire, commande };
    const carte = await essai(nom, async () => {
      try { return await fonction(); } catch (error) {
        if (error.faire) consigne = { faire: error.faire, commande: error.commande };
        throw error;
      }
    }, faire);
    return carte.etat === 'ok' ? carte : { ...carte, ...consigne };
  };

  let versionGithub = { quand: 0 };
  async function derniereVersion() {
    if (Date.now() - versionGithub.quand < VERSION_MS) return versionGithub.sha;
    const headers = { accept: 'application/vnd.github.sha' };
    if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const sha = (await texte(`${API_GITHUB}/repos/${COMPTE}/Mande-IA/commits/main`, { headers })).trim();
    versionGithub = { quand: Date.now(), sha };
    return sha;
  }

  async function versionMandeIA() {
    const installee = revisionLocale();
    if (!installee) probleme('La version installée est illisible.');
    if (demarree && installee !== demarree) probleme('La mise à jour est installée, mais Mande-IA tourne encore sur l’ancienne version.', { faire: 'Dans aaPanel, Website, Node.js Project, touchez Restart sur mande_ia.' });
    let derniere;
    try { derniere = await derniereVersion(); } catch { return `Version ${installee.slice(0, 7)} en marche. GitHub ne répond pas, la comparaison attendra.`; }
    if (derniere !== installee) probleme('GitHub contient une version plus récente, pas encore installée.', { faire: 'Collez cette commande dans le Terminal d’aaPanel, puis Restart sur mande_ia.', commande: COMMANDES.mandeia });
    return `Dernière version en marche (${installee.slice(0, 7)}).`;
  }

  async function cleIA(url, headers) {
    try { await lire(url, { headers }); return 'La clé est acceptée. Le crédit restant se voit sur le site du service.'; } catch (error) {
      if ([400, 401, 403].includes(error.http)) probleme(`La clé est refusée (code ${error.http}).`);
      throw error;
    }
  }
  const moteurs = () => [
    process.env.ANTHROPIC_API_KEY && ['Claude (réponses)', 'ANTHROPIC_API_KEY', () => cleIA(`${process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com'}/v1/models?limit=1`, { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' })],
    process.env.OPENAI_API_KEY && ['OpenAI (appel vocal)', 'OPENAI_API_KEY', () => cleIA(`${process.env.OPENAI_BASE_URL || 'https://api.openai.com'}/v1/models`, { authorization: `Bearer ${process.env.OPENAI_API_KEY}` })],
    process.env.GEMINI_API_KEY && ['Gemini (photos et PDF)', 'GEMINI_API_KEY', () => cleIA(`${process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com'}/v1beta/models?pageSize=1`, { 'x-goog-api-key': process.env.GEMINI_API_KEY })]
  ].filter(Boolean).map(([nom, cle, fonction]) => verifier(nom, fonction, `Vérifiez ${cle} dans le .env de Mande-IA, puis Restart sur mande_ia.`));

  function memoire() {
    let libre = os.freemem();
    try { libre = Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'))[1]) * 1024; } catch {}
    const part = Math.round((1 - libre / os.totalmem()) * 100);
    if (part >= 92) probleme(`La mémoire du serveur est utilisée à ${part} %.`);
    return `Mémoire utilisée à ${part} %, Mande-IA en marche depuis ${process.uptime() < 86400 ? pluriel(Math.max(1, Math.round(process.uptime() / 3600)), 'heure') : pluriel(Math.floor(process.uptime() / 86400), 'jour')}.`;
  }

  let etatsDev = { quand: 0 };
  const lireDev = () => {
    if (Date.now() - etatsDev.quand > 15000) etatsDev = { quand: Date.now(), lecture: developpeurs.etats() };
    return etatsDev.lecture;
  };
  const DEV_SEULS = ['Compte admin', 'Base de données', 'Page du dashboard'];

  const normaliser = (html) => html.replace(/\r\n/g, '\n').trim();
  const ecran = (nom, url, depot, fichier, commande) => verifier(nom, async () => {
    const enLigne = normaliser(await texte(url));
    let attendu;
    try { attendu = normaliser(await texte(`${RAW}/${COMPTE}/${depot}/main/${fichier}`)); } catch { return 'La page est en ligne. GitHub ne répond pas, la comparaison attendra.'; }
    if (enLigne !== attendu) probleme('Le site est en ligne, mais ce n’est pas la dernière version de GitHub.', { faire: 'Collez cette commande dans le Terminal d’aaPanel. Si vous venez de fusionner, attendez 5 minutes puis actualisez.', commande });
    return 'La page est en ligne, à la dernière version.';
  }, 'Vérifiez dans aaPanel que le site est démarré.');

  async function versionData() {
    const attendu = normaliser(fs.readFileSync(path.join(RACINE, 'data-collections', 'public', 'index.html'), 'utf8'));
    const [normale, directe] = await Promise.all([texte(`${DATA}/`), texte(`${DATA}/?verif=${Date.now()}`)]);
    if (normaliser(directe) !== attendu) probleme('Data n’a pas reçu la dernière version de ses fichiers.', { faire: 'Collez cette commande dans le Terminal d’aaPanel, puis Restart sur data_mintaservices_com.', commande: COMMANDES.data });
    if (normaliser(normale) !== attendu) probleme('Data est à jour, mais Nginx montre encore une ancienne copie aux visiteurs.', { faire: 'Collez cette commande dans le Terminal d’aaPanel.', commande: COMMANDES.nginx });
    return 'La page est en ligne, à la dernière version.';
  }

  async function detailData() {
    if (!jeton()) return [{ nom: 'Diagnostic complet de Data', etat: 'absent', detail: 'Pas encore relié à ce tableau.', faire: 'Une seule fois, collez cette commande dans le Terminal d’aaPanel, puis Restart sur mande_ia.', commande: COMMANDES.jeton }];
    try {
      const { etats } = await (await lire(`${DATA}/api/admin/diagnostic`, { headers: { 'x-admin-token': jeton() } })).json();
      return etats.map((e) => (e.nom === 'E-mails' && /pas réglé/.test(e.detail) ? { ...e, faire: 'Collez cette commande dans le Terminal d’aaPanel, puis Restart sur data_mintaservices_com.', commande: COMMANDES.emailsData } : e));
    } catch (error) {
      const refus = error.http === 403;
      return [{ nom: 'Diagnostic complet de Data', etat: 'erreur', detail: refus ? 'Data refuse le code admin.' : 'Data ne répond pas.', faire: refus ? 'Le code a changé : collez cette commande dans le Terminal d’aaPanel, puis Restart sur mande_ia.' : 'Dans aaPanel, touchez Restart sur data_mintaservices_com.', ...(refus && { commande: COMMANDES.jeton }) }];
    }
  }

  const certificats = () => verifier('Certificats HTTPS', async () => {
    const hotes = [...new Set([SITE, DATA, STUDIO, `https://${process.env.IA_HOTE || 'ia.mintaservices.com'}`].filter((u) => u.startsWith('https://')).map((u) => new URL(u).hostname))];
    const jours = await Promise.all(hotes.map(async (hote) => ({ hote, reste: await joursCertificat(hote).catch(() => null) })));
    const malades = jours.filter((j) => j.reste == null || j.reste < JOURS_CERTIFICAT);
    if (malades.length) probleme(malades.map((j) => (j.reste == null ? `${j.hote} : certificat illisible` : `${j.hote} : expire dans ${pluriel(Math.max(0, j.reste), 'jour')}`)).join(', ') + '.');
    return `Le premier à renouveler expire dans ${Math.min(...jours.map((j) => j.reste))} jours.`;
  }, 'Dans aaPanel, ouvrez le site, onglet SSL, puis touchez Renew.');

  const GROUPES = {
    mandeia: async () => (await Promise.all([
      verifier('Version de Mande-IA', versionMandeIA, 'Dans aaPanel, vérifiez le dossier /www/wwwroot/mande-ia-v2.'),
      ...moteurs(),
      verifier('Serveur', memoire, 'Dans aaPanel, regardez quel programme prend la mémoire, puis redémarrez-le.'),
      lireDev().then((liste) => liste.filter((c) => !DEV_SEULS.includes(c.nom)))
    ])).flat(),
    developpeurs: async () => (await Promise.all([
      lireDev().then((liste) => liste.filter((c) => DEV_SEULS.slice(0, 2).includes(c.nom))),
      ecran('Page du dashboard', `${SITE}/developers/dashboard/`, 'Minta-services', 'site/developers/dashboard/index.html', COMMANDES.site)
    ])).flat(),
    data: async () => (await Promise.all([espace.verifier('data'), verifier('Version de Data', versionData, 'Dans aaPanel, touchez Restart sur data_mintaservices_com.'), detailData()])).flat(),
    sites: async () => Promise.all([
      ecran('Site Minta Services', `${SITE}/`, 'Minta-services', 'site/index.html', COMMANDES.site),
      ecran('Minta Academy', `${SITE}/academy/`, 'Minta-Academy', 'site/index.html', COMMANDES.academy),
      verifier('Studio', async () => { await lire(`${STUDIO}/`); return 'La page est en ligne.'; }, 'Dans aaPanel, Website, Node.js Project, démarrez le projet du studio (port 3004).'),
      certificats()
    ]),
    meta: () => espace.verifier('meta'),
    tiktok: () => espace.verifier('tiktok'),
    whatsapp: () => espace.verifier('whatsapp'),
    google: async () => (await Promise.all([espace.verifier('gmail'), espace.verifier('drive')])).flat()
  };

  function resume() {
    const { totaux } = stats.chiffres();
    const dev = developpeurs.chiffres();
    return {
      genere: new Date().toISOString(),
      chiffres: { ...totaux, developpeurs: dev.inscrits, developpeursAcces: dev.membres, developpeursEnLigne: dev.enLigne },
      attente: {
        paiements: un("SELECT COUNT(*) AS n FROM payments WHERE status = 'pending' AND provider = 'manuel'"),
        demandes: un("SELECT COUNT(*) AS n FROM demandes WHERE statut = 'nouvelle'"),
        commandes: un("SELECT COUNT(*) AS n FROM commandes WHERE statut = 'en_attente'")
      },
      payes: un("SELECT (SELECT COUNT(*) FROM commandes WHERE statut IN ('payee', 'livree')) + (SELECT COUNT(*) FROM demandes WHERE statut = 'payee') AS n"),
      comptes: tous('SELECT email, plan, created_at AS date FROM users ORDER BY created_at DESC LIMIT 200'),
      signalements: tous('SELECT s.reponse, s.raison, s.created_at AS date, u.email FROM signalements s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC LIMIT 10')
    };
  }

  const limite = rateLimit({ windowMs: 5 * 60 * 1000, limit: 200, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop de vérifications. Réessayez dans quelques minutes.' } });
  const reserve = (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    return bureau.autorise(utilisateur(req)) ? next() : res.status(404).json({ error: 'Introuvable.' });
  };
  const page = (req, res, next) => {
    const user = utilisateur(req);
    res.set('Cache-Control', 'no-store');
    return bureau.autorise(user) ? next() : res.redirect(user ? '/' : '/?connexion&suite=tableau');
  };

  app.get('/tableau', limite, page, (req, res) => res.sendFile(PAGE));
  app.get('/tableau/data', limite, page, (req, res) => {
    if (!jeton()) return res.redirect(`${DATA}/admin`);
    const fin = Date.now() + 60 * 1000;
    const billet = `${fin}.${crypto.randomBytes(9).toString('base64url')}`;
    const sceau = crypto.createHmac('sha256', jeton()).update(`entree:${billet}`).digest('base64url');
    res.set('Referrer-Policy', 'no-referrer').redirect(`${DATA}/admin/entrer?billet=${billet}&sceau=${sceau}`);
  });
  app.get('/api/tableau', limite, reserve, (req, res, next) => { try { res.json(resume()); } catch (error) { next(error); } });
  app.get('/api/tableau/etats/:groupe', limite, reserve, async (req, res, next) => {
    if (!Object.hasOwn(GROUPES, req.params.groupe)) return res.status(404).json({ error: 'Introuvable.' });
    try { res.json({ etats: await GROUPES[req.params.groupe]() }); } catch (error) { next(error); }
  });
}

module.exports = { setupTableau, revisionLocale };
