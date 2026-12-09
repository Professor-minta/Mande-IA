const MAX_SOURCE = 2200;

function setupBureau({ db, gmail, reseaux, drive, estProprietaire }) {
  const depuis = (jours) => new Date(Date.now() - jours * 86400000).toISOString();
  const compter = (sql, ...p) => { try { return db.prepare(sql).get(...p)?.n ?? 0; } catch { return null; } };
  const lister = (sql, ...p) => { try { return db.prepare(sql).all(...p); } catch { return []; } };

  async function source(nom, travail) {
    try {
      const valeur = await travail();
      if (valeur == null) return `${nom} : non relié à Mande-IA pour le moment.`;
      const texte = JSON.stringify(valeur);
      return `${nom} : ${texte.length > MAX_SOURCE ? `${texte.slice(0, MAX_SOURCE)}… (coupé, d’autres éléments existent)` : texte}`;
    } catch (error) {
      return `${nom} : lecture impossible (${error.message || 'erreur'}).`;
    }
  }

  function interne() {
    return {
      nouveaux_comptes_24h: compter('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', depuis(1)),
      comptes_pro: compter("SELECT COUNT(*) AS n FROM users WHERE plan = 'pro' AND (pro_until IS NULL OR pro_until > ?)", new Date().toISOString()),
      messages_whatsapp_recus_24h: compter('SELECT COUNT(*) AS n FROM whatsapp_inbound WHERE created_at >= ?', depuis(1)),
      paiements_7_jours: lister("SELECT plan, amount AS montant, provider AS moyen, paid_at AS quand FROM payments WHERE status = 'paid' AND paid_at >= ? ORDER BY paid_at DESC LIMIT 10", depuis(7)),
      commandes_en_attente: lister("SELECT reference, type, libelle, montant, created_at AS quand FROM commandes WHERE statut = 'en_attente' ORDER BY created_at DESC LIMIT 8"),
      demos_clients: lister('SELECT nom, secteur, ville, statut, vues, derniere_vue FROM prospects ORDER BY COALESCE(derniere_vue, updated_at) DESC LIMIT 10'),
      sites_crees_7_jours: compter('SELECT COUNT(*) AS n FROM sites WHERE created_at >= ?', depuis(7))
    };
  }

  async function dossier() {
    const parties = await Promise.all([
      source('Activité Mande-IA (comptes, paiements, commandes, démos clients)', async () => interne()),
      source('Gmail, e-mails des 2 derniers jours', async () => (gmail?.point ? gmail.point() : null)),
      source('Facebook, Messenger et Instagram, dernières 24 h', async () => (reseaux?.point ? reseaux.point() : null)),
      source('Publicités Meta, 7 derniers jours', async () => (reseaux?.pointPubs ? reseaux.pointPubs() : null)),
      source('Google Drive', async () => (drive?.etat ? drive.etat() : null))
    ]);
    parties.push('TikTok : aucune connexion à TikTok dans Mande-IA pour le moment (ni commentaires, ni vues).');
    return parties.join('\n');
  }

  return { autorise: (user) => Boolean(user && estProprietaire(user)), dossier };
}

module.exports = { setupBureau };
