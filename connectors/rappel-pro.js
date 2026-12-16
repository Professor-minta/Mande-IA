const { mailActif, envoyerEmail } = require('./mail');

const JOUR = 24 * 60 * 60 * 1000;
const echapper = (texte) => String(texte).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const dateFr = (iso) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Bamako', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS pro_reminders (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, pro_until TEXT NOT NULL, kind TEXT NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY (user_id, pro_until, kind))');
}

function messageRappel({ nom, fin, lien, dernierJour }) {
  const bonjour = nom ? `Bonjour ${nom},` : 'Bonjour,';
  const quand = dernierJour ? 'se termine dans moins de 24 heures' : 'se termine bientôt';
  const phrase = `Votre abonnement Mande-IA Pro ${quand}, le ${dateFr(fin)} (heure du Mali).`;
  const suite = 'Renouvelez-le pour garder les appels en direct, m-v4 et vos questions sans limite. Paiement par Orange Money, Moov Money ou Wave.';
  const texte = `${bonjour}\n\n${phrase}\n${suite}\n\nRenouveler : ${lien}\n\nMande-IA, Minta Services`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1f1d1a"><h2 style="margin:0 0 12px">Mande-IA Pro</h2><p>${echapper(bonjour)}</p><p>${echapper(phrase)}</p><p>${echapper(suite)}</p><p style="margin:24px 0"><a href="${echapper(lien)}" style="background:#e8b339;color:#1f1a0a;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Renouveler mon Pro</a></p><p style="color:#6b665c;font-size:13px">Mande-IA, Minta Services</p></div>`;
  return { sujet: dernierJour ? 'Votre Mande-IA Pro se termine dans moins de 24 heures' : 'Votre Mande-IA Pro se termine bientôt', texte, html };
}

function setupRappelPro({ db, now }) {
  migrate(db);
  const base = () => String(process.env.APP_URL || 'https://ia.mintaservices.com').replace(/\/+$/, '');
  let enCours = false;
  async function verifier() {
    if (enCours || !mailActif() || process.env.RAPPEL_PRO === 'false') return;
    enCours = true;
    try {
      const maintenant = Date.now();
      const debut = new Date(maintenant).toISOString();
      const limite = new Date(maintenant + 3 * JOUR).toISOString();
      const comptes = db.prepare("SELECT id, email, name, pro_until FROM users WHERE plan = 'pro' AND pro_until IS NOT NULL AND pro_until > ? AND pro_until <= ?").all(debut, limite);
      const dejaEnvoye = db.prepare('SELECT 1 FROM pro_reminders WHERE user_id = ? AND pro_until = ? AND kind = ?');
      const noter = db.prepare('INSERT OR IGNORE INTO pro_reminders (user_id, pro_until, kind, sent_at) VALUES (?, ?, ?, ?)');
      for (const compte of comptes) {
        const dernierJour = new Date(compte.pro_until).getTime() - maintenant <= JOUR;
        const kind = dernierJour ? 'j0' : 'j3';
        if (dejaEnvoye.get(compte.id, compte.pro_until, kind)) continue;
        if (!dernierJour && dejaEnvoye.get(compte.id, compte.pro_until, 'j0')) continue;
        const { sujet, texte, html } = messageRappel({ nom: compte.name || '', fin: compte.pro_until, lien: `${base()}/app?mode=pro`, dernierJour });
        try { await envoyerEmail({ a: compte.email, sujet, texte, html }); noter.run(compte.id, compte.pro_until, kind, now()); console.log(`Rappel Pro envoyé (${kind}).`); }
        catch (error) { console.error('Rappel Pro non envoyé :', error.message); }
      }
    } finally { enCours = false; }
  }
  setTimeout(verifier, 60 * 1000).unref();
  setInterval(verifier, 60 * 60 * 1000).unref();
  return { verifier };
}

module.exports = { setupRappelPro };
