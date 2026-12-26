const { pointGithub } = require('./github');

const MAX_SOURCE = 2200;

function compterElements(valeur) {
  if (valeur == null) return 0;
  if (Array.isArray(valeur)) return valeur.length;
  if (typeof valeur !== 'object') return 1;
  return Object.values(valeur).reduce((n, v) => n + (Array.isArray(v) ? v.length : 0), 0);
}

function setupBureau({ db, gmail, reseaux, drive, tiktok, estProprietaire }) {
  const depuis = (jours) => new Date(Date.now() - jours * 86400000).toISOString();
  const compter = (sql, ...p) => { try { return db.prepare(sql).get(...p)?.n ?? 0; } catch { return null; } };
  const lister = (sql, ...p) => { try { return db.prepare(sql).all(...p); } catch { return []; } };
  const un = (sql, ...p) => { try { return db.prepare(sql).get(...p) || null; } catch { return null; } };

  const caisse = () => {
    const paye = un("SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM payments WHERE status = 'paid' AND paid_at >= ?", depuis(7));
    return {
      paiements_7_jours: paye?.n ?? null,
      total_encaisse_7_jours_fcfa: paye?.total ?? null,
      paiements_par_moyen_7_jours: lister("SELECT provider AS moyen, COUNT(*) AS nombre FROM payments WHERE status = 'paid' AND paid_at >= ? GROUP BY provider", depuis(7)),
      paiements_en_attente: compter("SELECT COUNT(*) AS n FROM payments WHERE status = 'pending' AND created_at >= ?", depuis(2)),
      comptes_pro_actifs: compter("SELECT COUNT(*) AS n FROM users WHERE plan = 'pro' AND (pro_until IS NULL OR pro_until > ?)", new Date().toISOString()),
      commandes_en_attente: lister("SELECT type, libelle, montant, created_at AS quand FROM commandes WHERE statut = 'en_attente' ORDER BY created_at DESC LIMIT 8"),
      commissions_parrainage_dues_fcfa: un("SELECT COALESCE(SUM(montant), 0) AS n FROM commissions WHERE statut = 'due'")?.n ?? null
    };
  };

  const activite = () => ({
    nouveaux_comptes_24h: compter('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', depuis(1)),
    nouveaux_comptes_7_jours: compter('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', depuis(7)),
    sites_crees_7_jours: compter('SELECT COUNT(*) AS n FROM sites WHERE created_at >= ?', depuis(7)),
    demos_clients: lister('SELECT nom, secteur, ville, statut, vues, derniere_vue FROM prospects ORDER BY COALESCE(derniere_vue, updated_at) DESC LIMIT 8')
  });

  const whatsapp = () => ({
    messages_whatsapp_mande_ia_24h: compter('SELECT COUNT(*) AS n FROM whatsapp_inbound WHERE created_at >= ?', depuis(1)),
    messages_whatsapp_mande_ia_7_jours: compter('SELECT COUNT(*) AS n FROM whatsapp_inbound WHERE created_at >= ?', depuis(7))
  });

  const SOURCES = {
    courrier: { nom: 'Gmail', lire: async () => (gmail?.courrier ? gmail.courrier() : null) },
    reseaux: { nom: 'Facebook, Messenger et Instagram', lire: async () => (reseaux?.point ? reseaux.point() : null) },
    tiktok: { nom: 'TikTok (10 dernières vidéos)', lire: async () => (tiktok?.point ? tiktok.point() : null) },
    pubs: { nom: 'Publicités Meta, 7 jours', lire: async () => (reseaux?.pointPubs ? reseaux.pointPubs() : null) },
    whatsapp: { nom: 'WhatsApp Mande-IA', lire: async () => whatsapp() },
    caisse: { nom: 'Paiements et commandes Mande-IA', lire: async () => caisse() },
    activite: { nom: 'Activité Mande-IA', lire: async () => activite() },
    drive: { nom: 'Google Drive', lire: async () => (drive?.etat ? drive.etat() : null) },
    github: { nom: 'GitHub', lire: async () => pointGithub() }
  };

  const LU_MS = 90 * 1000;
  const lus = new Map();
  function lire(cle) {
    if (!['courrier', 'reseaux', 'tiktok', 'pubs'].includes(cle)) return lireSource(cle);
    const garde = lus.get(cle);
    if (garde && Date.now() - garde.quand < LU_MS) return garde.lecture;
    const lecture = lireSource(cle).then((resultat) => { if (!resultat.preuve.relie) lus.delete(cle); return resultat; });
    lus.set(cle, { quand: Date.now(), lecture });
    return lecture;
  }

  async function lireSource(cle) {
    const source = SOURCES[cle];
    const lu = new Date().toISOString();
    try {
      const valeur = await source.lire();
      if (valeur == null) return { cle, texte: `${source.nom} : non relié à Mande-IA pour le moment.`, preuve: { source: source.nom, lu_a: lu, relie: false, elements: 0 } };
      const json = JSON.stringify(valeur);
      return { cle, valeur, texte: `${source.nom} (lu à ${lu.slice(11, 16)}, heure du Mali) : ${json.length > MAX_SOURCE ? `${json.slice(0, MAX_SOURCE)}… (coupé, d’autres éléments existent)` : json}`, preuve: { source: source.nom, lu_a: lu, relie: true, elements: compterElements(valeur) } };
    } catch (error) {
      return { cle, texte: `${source.nom} : lecture impossible (${error.message || 'erreur'}${error.meta ? ` Détail Meta : ${error.meta}` : ''}).`, preuve: { source: source.nom, lu_a: lu, relie: false, erreur: true, elements: 0 } };
    }
  }

  async function lireSources(cles) {
    const parties = await Promise.all(cles.filter((c) => SOURCES[c]).map(lire));
    return { texte: parties.map((p) => p.texte).join('\n'), preuves: parties.map((p) => p.preuve) };
  }

  async function dossier() {
    const { texte } = await lireSources(['activite', 'caisse', 'whatsapp', 'courrier', 'reseaux', 'tiktok', 'pubs', 'drive']);
    return `${texte}\nLinkedIn et X : aucune connexion dans Mande-IA pour le moment.`;
  }

  return { autorise: (user) => Boolean(user && estProprietaire(user)), dossier, lireSources };
}

module.exports = { setupBureau, compterElements };
