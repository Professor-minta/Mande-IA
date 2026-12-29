const path = require('path');
const rateLimit = require('express-rate-limit');

const SCENE = path.join(__dirname, '..', 'public', 'scene.html');
const GRAPH = process.env.META_GRAPH_BASE_URL || 'https://graph.facebook.com';
const VERSION = process.env.META_GRAPH_API_VERSION || 'v26.0';
const DATA = process.env.DATA_URL || 'https://data.mintaservices.com';
const LIENS = [
  ['/tableau', 'Tableau de bord : toutes vos plateformes'],
  ['/agentconnector', 'Votre interface personnelle'],
  ['/scene', 'Mode scène des clients Pro'],
  ['/diagnostic', 'État de toutes les connexions'],
  ['/admin/stats', 'Comptes et utilisateurs'],
  ['/admin/paiements', 'Paiements'],
  ['/admin/commandes', 'Inscrits Academy et commandes'],
  ['https://mintaservices.com/developers/dashboard/#admin', 'Admin du Developer Dashboard'],
  [`${DATA}/admin`, 'Admin de Data-Collections']
];

const echapper = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const messageDe = (error) => (error?.status ? error.message : 'Le service ne répond pas pour le moment. Réessayez dans quelques minutes.');
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

function setupEspace(app, { getUser, bureau, tiktok, reseaux, gmail, drive, developpeurs }) {
  const utilisateur = (req) => (req.session?.userId ? getUser(req.session.userId) : null);
  const reserve = (suite) => (req, res, next) => {
    const user = utilisateur(req);
    res.set('Cache-Control', 'no-store');
    if (bureau.autorise(user)) return next();
    return res.redirect(user ? '/' : `/?connexion&suite=${suite}`);
  };

  async function whatsapp() {
    const jeton = process.env.WHATSAPP_ACCESS_TOKEN || process.env.WHATSAPP_ROOT_TOKEN;
    const numero = process.env.WHATSAPP_PHONE_NUMBER_ID;
    if (!jeton || !numero) return null;
    const response = await fetch(`${GRAPH}/${VERSION}/${numero}?fields=display_phone_number,verified_name`, { signal: AbortSignal.timeout(15000), headers: { authorization: `Bearer ${jeton}` } });
    const data = await response.json().catch(() => ({}));
    if (response.ok && !data.error) return `${data.display_phone_number || 'Numéro'} (${data.verified_name || 'sans nom'})`;
    const code = data.error?.code;
    console.error('Diagnostic WhatsApp :', code, data.error?.message);
    throw Object.assign(new Error(code === 190 ? 'Le jeton WhatsApp a expiré.' : `Meta refuse la lecture (code ${code || response.status}).`), { status: 502 });
  }

  const META_FAIRE = 'Créez un nouveau jeton dans Meta Business (Paramètres, Utilisateurs système, Générer un jeton), mettez-le dans .env (META_SYSTEM_TOKEN ou META_PAGE_TOKEN), puis redémarrez Mande-IA.';
  const essai = async (nom, lire, faire, lien) => {
    try {
      const detail = await lire();
      if (detail == null) return { nom, etat: 'absent', detail: 'Non relié à Mande-IA.', faire, lien };
      return { nom, etat: 'ok', detail };
    } catch (error) {
      return { nom, etat: 'erreur', detail: [messageDe(error), error.meta && `Détail : ${error.meta}`, error.code && error.status && `Code : ${error.code}`].filter(Boolean).join(' '), faire, lien };
    }
  };

  const RESEAUX = {
    tiktok: async () => [await essai('TikTok', async () => {
      const lu = await tiktok.verifier();
      if (!lu) return null;
      if (lu.erreurProfil) throw lu.erreurProfil;
      return `${lu.valeur.compte} : ${pluriel(lu.valeur.dernieres_videos.length, 'vidéo')} lues, ${lu.valeur.totaux_10_dernieres.vues} vues.`;
    }, 'Touchez « Relier » et acceptez chez TikTok.', '/api/tiktok/connecter')],
    meta: async () => Promise.all(reseaux.verifications().map(([nom, lire]) => essai(nom, lire, META_FAIRE))),
    whatsapp: async () => [await essai('WhatsApp', whatsapp, 'Créez un jeton permanent dans Meta Business, mettez-le dans .env (WHATSAPP_ACCESS_TOKEN), puis redémarrez Mande-IA.')],
    gmail: async () => [await essai('Gmail', async () => {
      const boite = await gmail.courrier();
      return boite && `${boite.boite_non_lus} non lus, ${boite.recus_24h} reçus en 24 heures.`;
    }, 'Touchez « Relier » et acceptez chez Google.', '/api/gmail/connecter')],
    drive: async () => [await essai('Google Drive', async () => ((await drive.point()) == null ? null : 'Le dossier de Mande-IA est lisible.'), 'Touchez « Relier » et acceptez chez Google.', '/api/drive/connecter')],
    developpeurs: async () => (await developpeurs.etats()).map((c) => ({ ...c, nom: `Développeurs : ${c.nom}` })),
    data: async () => [await essai('Data-Collections', async () => {
      const r = await fetch(`${DATA}/api/stats`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw Object.assign(new Error(`Le site répond avec le code ${r.status}.`), { status: r.status });
      const s = await r.json();
      return `${pluriel(s.inscrits, 'inscrit')}, ${s.enLigne} en ligne, ${s.voix} voix, ${pluriel(s.phrases, 'phrase')}.`;
    }, 'Dans aaPanel, redémarrez data_mintaservices_com.')]
  };

  const SIGNES = { ok: ['✅', 'Fonctionne'], erreur: ['❌', 'Problème'], absent: ['⚪', 'Non relié'] };
  const carte = ({ nom, etat, detail, faire, lien }) => `<li class="${etat}"><h2>${SIGNES[etat][0]} ${echapper(nom)} <span>${SIGNES[etat][1]}</span></h2><p>${echapper(detail)}</p>${etat === 'ok' ? '' : `<p class="faire"><b>À faire :</b> ${echapper(faire)}</p>${lien ? `<a class="bouton" href="${lien}">Relier</a>` : ''}`}</li>`;

  function rendre(cartes, hote, seul) {
    const pannes = cartes.filter((c) => c.etat !== 'ok').length;
    const heure = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Bamako', dateStyle: 'short', timeStyle: 'short' });
    return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Mande-IA · Diagnostic</title>
<link rel="icon" href="/icons/mande-ia.svg" type="image/svg+xml">
<style>
*{box-sizing:border-box}
body{margin:0;background:#07111f;color:#e8eef5;font:16px/1.5 system-ui,sans-serif;padding:24px 16px 48px}
main{max-width:680px;margin:0 auto}
h1{font-size:1.5rem;margin:0}
.resume{color:#a9b8c8;margin:4px 0 20px}
ul{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.etats li{background:#0e1c2e;border:1px solid #1f3349;border-radius:12px;padding:14px 16px}
.etats .erreur{border-color:#e5555a}
h2{font-size:1.05rem;margin:0;display:flex;gap:8px;align-items:baseline}
h2 span{margin-left:auto;font-size:.85rem;font-weight:400;color:#a9b8c8}
p{margin:6px 0 0;overflow-wrap:anywhere}
.faire{color:#fcd116}
.bouton{display:inline-block;margin-top:10px;background:#22d3e6;color:#04121c;font-weight:600;text-decoration:none;padding:10px 18px;border-radius:8px}
.titre{font-size:1.05rem;margin:28px 0 10px}
.liens a{color:#7fe3f0;overflow-wrap:anywhere}
.liens small{display:block;color:#a9b8c8;font-size:.9rem}
@media print{body{background:#fff;color:#000}.etats li{background:#fff}.resume,h2 span,.liens small,.liens a,.faire{color:#000}}
</style>
</head>
<body><main>
<h1>Diagnostic Mande-IA</h1>
<p class="resume">${pannes ? `${pannes} à vérifier sur ${cartes.length}` : 'Tout fonctionne'} · ${echapper(heure)}, heure du Mali</p>
<ul class="etats">${cartes.map(carte).join('')}</ul>
${seul ? '<p><a class="bouton" href="/diagnostic">Voir toutes les connexions</a></p>' : ''}
<h2 class="titre">Vos liens</h2>
<ul class="liens">${[...LIENS, ...Object.keys(RESEAUX).map((r) => [`/diagnostic/${r}`, `État de ${{ tiktok: 'TikTok', meta: 'Facebook, Messenger, Instagram et des publicités', whatsapp: 'WhatsApp', gmail: 'Gmail', drive: 'Google Drive', developpeurs: 'Developer Dashboard', data: 'Data-Collections' }[r]} seulement`])].map(([url, nom]) => `<li><small>${nom}</small><a href="${url}">${url.startsWith('/') ? echapper(hote) + url : url.slice(8)}</a></li>`).join('')}</ul>
</main></body></html>`;
  }

  const limite = rateLimit({ windowMs: 5 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: 'Trop de vérifications. Réessayez dans quelques minutes.' });

  app.get('/agentconnector', reserve('agentconnector'), (req, res) => res.sendFile(SCENE));
  app.get('/scene', (req, res, next) => (req.query.immersif === '1' && bureau.autorise(utilisateur(req)) ? res.redirect('/agentconnector') : next()));
  app.get(['/diagnostic', '/diagnostic/:reseau'], limite, reserve('diagnostic'), async (req, res, next) => {
    const choix = req.params.reseau;
    if (choix && !Object.hasOwn(RESEAUX, choix)) return res.redirect('/diagnostic');
    try {
      const cartes = (await Promise.all((choix ? [choix] : Object.keys(RESEAUX)).map((r) => RESEAUX[r]()))).flat();
      res.type('html').send(rendre(cartes, req.get('host'), Boolean(choix)));
    } catch (error) { next(error); }
  });
  return { essai, verifier: (nom) => RESEAUX[nom]() };
}

module.exports = { setupEspace };
