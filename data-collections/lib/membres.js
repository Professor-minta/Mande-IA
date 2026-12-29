const crypto = require('crypto');

const EN_LIGNE_MS = 5 * 60 * 1000;
const NOTE_MS = 60 * 1000;
const LEGACY = 'premiere-collecte';
const COMPTES = `SELECT c.id, c.pseudo, c.region, c.age_range, c.gender, c.email, c.created_at, c.last_seen,
  COUNT(i.id) AS contributions, COALESCE(SUM(i.kind = 'voix'), 0) AS voix, COALESCE(SUM(i.kind = 'phrase'), 0) AS phrases,
  COALESCE(SUM(i.kind = 'traduction'), 0) AS traductions, COALESCE(SUM(i.status = 'validee'), 0) AS validees,
  (SELECT COUNT(*) FROM votes v WHERE v.contributor_id = c.id) AS votes
  FROM contributors c LEFT JOIN items i ON i.contributor_id = c.id WHERE c.id != ?
  GROUP BY c.id ORDER BY COALESCE(c.last_seen, c.created_at) DESC`;

function creerMembres(db, { secret, masquer, legacyId = LEGACY }) {
  const seuil = () => new Date(Date.now() - EN_LIGNE_MS).toISOString();
  const noter = db.prepare('UPDATE contributors SET last_seen = ? WHERE id = ?');
  const code = (id) => crypto.createHmac('sha256', secret).update(`membre:${id}`).digest('base64url').slice(0, 12);

  function vu(c) {
    if (c.last_seen && Date.now() - Date.parse(c.last_seen) < NOTE_MS) return;
    noter.run(new Date().toISOString(), c.id);
  }
  function totaux() {
    const r = db.prepare('SELECT COUNT(*) AS inscrits, COALESCE(SUM(last_seen > ?), 0) AS enLigne FROM contributors WHERE id != ?').get(seuil(), legacyId);
    return { inscrits: r.inscrits, enLigne: r.enLigne };
  }
  function publics(moi) {
    const limite = seuil();
    return db.prepare(`${COMPTES} LIMIT 300`).all(legacyId).map((c) => ({
      code: code(c.id), moi: c.id === moi, pseudo: masquer(c.pseudo), region: c.region, depuis: c.created_at.slice(0, 10), enLigne: Boolean(c.last_seen && c.last_seen > limite),
      contributions: c.contributions, voix: c.voix, phrases: c.phrases, traductions: c.traductions, validees: c.validees, votes: c.votes
    }));
  }
  function complets() {
    const limite = seuil();
    return db.prepare(COMPTES).all(legacyId).map(({ id, ...c }) => ({ code: code(id), ...c, enLigne: Boolean(c.last_seen && c.last_seen > limite) }));
  }
  const parCode = (cherche) => db.prepare('SELECT * FROM contributors WHERE id != ?').all(legacyId).find((c) => code(c.id) === cherche) || null;
  return { vu, totaux, publics, complets, parCode };
}

module.exports = { creerMembres };
