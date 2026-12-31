const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MIN_MS = 300;
const MAX_MS = 30000;
const refus = (message, status = 400) => Object.assign(new Error(message), { status });

function dureeWav(buffer) {
  if (buffer.length < 44 || buffer.toString('latin1', 0, 4) !== 'RIFF' || buffer.toString('latin1', 8, 12) !== 'WAVE') return null;
  let debit = 0;
  for (let i = 12; i + 8 <= buffer.length;) {
    const nom = buffer.toString('latin1', i, i + 4); const taille = buffer.readUInt32LE(i + 4);
    if (nom === 'fmt ' && i + 20 <= buffer.length) debit = buffer.readUInt32LE(i + 16);
    if (nom === 'data') return debit ? Math.round((Math.min(taille, buffer.length - i - 8) / debit) * 1000) : null;
    i += 8 + taille + (taille % 2);
  }
  return null;
}

// L'identifiant d'une personne du terrain est tiré au hasard : il ne doit pas se déduire de son code visible,
// sinon le code « locuteur » de l'export public permettrait de la retrouver sur le site.
const nouvelId = () => `terrain-${crypto.randomBytes(12).toString('hex')}`;
const ancienId = (pseudo) => `terrain-${crypto.createHash('sha256').update(pseudo.toLowerCase()).digest('hex').slice(0, 24)}`;

// Les personnes enregistrées avant ce changement gardaient un identifiant calculé depuis leur code : on le remplace.
function rendreOpaques(db) {
  const anciens = db.prepare("SELECT id, pseudo FROM contributors WHERE id LIKE 'terrain-%'").all().filter((c) => c.id === ancienId(c.pseudo));
  if (!anciens.length) return 0;
  const colonnes = db.pragma('table_info(contributors)').map((c) => c.name).filter((n) => n !== 'id');
  const copier = db.prepare(`INSERT INTO contributors (id, ${colonnes.join(', ')}) SELECT ?, ${colonnes.join(', ')} FROM contributors WHERE id = ?`);
  db.transaction(() => {
    for (const { id } of anciens) {
      const neuf = nouvelId();
      copier.run(neuf, id);
      db.prepare('UPDATE items SET contributor_id = ? WHERE contributor_id = ?').run(neuf, id);
      db.prepare('UPDATE votes SET contributor_id = ? WHERE contributor_id = ?').run(neuf, id);
      db.prepare('DELETE FROM contributors WHERE id = ?').run(id);
    }
  })();
  return anciens.length;
}

function creerTerrain(db, { now, dossier }) {
  rendreOpaques(db);
  const idDe = (pseudo) => {
    const cle = pseudo.toLowerCase();
    const existant = db.prepare("SELECT id, pseudo FROM contributors WHERE id LIKE 'terrain-%' ORDER BY created_at").all().find((c) => c.pseudo.toLowerCase() === cle);
    return existant ? existant.id : nouvelId();
  };

  return function ajouter({ pseudo, region, age, genre, publication, bm, fr, buffer }) {
    const duree = dureeWav(buffer);
    if (duree === null) throw refus('Ce fichier n’est pas un WAV lisible. Dans Audacity, exportez au format WAV.');
    if (duree < MIN_MS || duree > MAX_MS) throw refus('Un extrait doit durer entre 0,3 et 30 secondes. Découpez-le dans Audacity.');
    const hash = crypto.createHash('sha1').update(buffer).digest('hex');
    if (db.prepare('SELECT 1 FROM imports m JOIN items i ON i.id = m.item_id WHERE m.hash = ?').get(hash)) throw refus('Déjà envoyé.', 409);
    const id = idDe(pseudo); const date = now();
    const nom = `${date.slice(0, 10)}-${crypto.randomBytes(9).toString('hex')}.wav`;
    const fichier = path.join(dossier, nom);
    fs.writeFileSync(fichier, buffer);
    try {
      db.transaction(() => {
        db.prepare('INSERT OR IGNORE INTO contributors (id, pseudo, consent_at, created_at) VALUES (?, ?, ?, ?)').run(id, pseudo, date, date);
        db.prepare('UPDATE contributors SET region = COALESCE(?, region), age_range = COALESCE(?, age_range), gender = COALESCE(?, gender), publication_at = CASE WHEN ? THEN COALESCE(publication_at, ?) END WHERE id = ?').run(region, age, genre, publication ? 1 : 0, date, id);
        const item = db.prepare("INSERT INTO items (kind, contributor_id, bm, fr, audio_file, duration_ms, created_at) VALUES ('voix', ?, ?, ?, ?, ?, ?)").run(id, bm, fr || null, nom, duree, date).lastInsertRowid;
        db.prepare('INSERT OR REPLACE INTO imports (hash, item_id, created_at) VALUES (?, ?, ?)').run(hash, item, date);
      })();
    } catch (error) { fs.rmSync(fichier, { force: true }); throw error; }
    return { duree };
  };
}

module.exports = { creerTerrain, dureeWav, rendreOpaques };
