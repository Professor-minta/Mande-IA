const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const SITE = 'https://data.mintaservices.com';
const CONTACT = 'contact@mintaservices.com';
const DELAI_MS = 24 * 60 * 60 * 1000;
const envoisRecents = new Map();

const echapper = (texte) => String(texte).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function expediteur() {
  const brut = String(process.env.MAIL_FROM || '').trim();
  const email = (brut.match(/<([^>]+)>$/)?.[1] || brut).trim();
  return email ? { name: 'Minta Services', email } : null;
}

const mailActif = () => Boolean(process.env.BREVO_API_KEY && expediteur());

function lireEmail(valeur) {
  const email = String(valeur ?? '').trim().toLowerCase();
  if (!email) return { email: null };
  if (email.length > 254 || !/^[^\s@<>"',;:\\]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email)) return { erreur: 'Adresse e-mail invalide. Corrigez-la ou laissez la case vide.' };
  return { email };
}

function messageBienvenue(pseudo) {
  const bonjour = `I ni ce ${pseudo},`;
  const merci = 'Merci d’avoir créé votre compte sur Data-Collections. Minta Services vous remercie de donner votre voix et vos mots au bambara.';
  const suite = 'Votre compte est prêt. Vous pouvez lire une phrase à voix haute, en écrire une ou en traduire une : chaque contribution aide Mande-IA à mieux comprendre le bambara.';
  const lien = `${SITE}/#contribuer/voix`;
  const note = `Vous restez connecté sur ce navigateur. Ailleurs, touchez « Me connecter » et entrez cet e-mail pour recevoir un code. Votre adresse e-mail reste privée. Vous pouvez tout supprimer depuis la page Compte. Si vous n’avez pas créé ce compte, écrivez-nous à ${CONTACT} et nous retirerons votre adresse.`;
  const texte = `${bonjour}\n\n${merci}\n\n${suite}\n\nCommencer : ${lien}\n\n${note}\n\nData-Collections, Minta Services`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#1f1d1a"><p style="margin:0 0 12px"><img src="${SITE}/icon-192.png" alt="Data-Collections" width="64" height="64" style="display:block;border:0"></p><h2 style="margin:0 0 12px">Bienvenue sur Data-Collections</h2><p>${echapper(bonjour)}</p><p>${merci}</p><p>${suite}</p><p style="margin:24px 0"><a href="${lien}" style="background:#0f766e;color:#ffffff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Commencer à contribuer</a></p><p style="color:#6b665c;font-size:14px">${note}</p><p style="color:#6b665c;font-size:13px">Data-Collections, Minta Services</p></div>`;
  return { sujet: 'Merci d’avoir créé votre compte sur Data-Collections', texte, html };
}

function messageCode(pseudo, code) {
  const lignes = [`I ni ce ${pseudo},`, 'Voici votre code pour rouvrir votre compte Data-Collections :', code, 'Il est valable 10 minutes. Si vous n’avez rien demandé, ignorez cet e-mail et ne donnez ce code à personne.'];
  return {
    sujet: `${code} : votre code Data-Collections`,
    texte: `${lignes.join('\n\n')}\n\nData-Collections, Minta Services`,
    html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f2557"><p>${echapper(lignes[0])}</p><p>${lignes[1]}</p><p style="font-size:32px;font-weight:bold;letter-spacing:6px;margin:20px 0">${code}</p><p style="color:#52607a">${lignes[3]}</p><p style="color:#52607a;font-size:13px">Data-Collections, Minta Services</p></div>`
  };
}

async function envoyer(email, { sujet, texte, html }) {
  const response = await fetch(BREVO_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: expediteur(), replyTo: { email: CONTACT, name: 'Minta Services' }, to: [{ email }], subject: sujet, textContent: texte, htmlContent: html })
  });
  if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(`Brevo ${response.status} ${data?.code || ''} ${data?.message || ''}`.trim()); }
}

function creerBienvenue(db, now) {
  const lire = db.prepare('SELECT pseudo, email, welcome_at FROM contributors WHERE id = ?');
  const dejaAccueilli = db.prepare('SELECT 1 FROM contributors WHERE email = ? AND welcome_at IS NOT NULL');
  const marquer = db.prepare('UPDATE contributors SET welcome_at = ? WHERE id = ? AND email = ?');
  return function accueillir(id) {
    const c = lire.get(id);
    if (!mailActif() || !c?.email || c.welcome_at || dejaAccueilli.get(c.email)) return false;
    const limite = Date.now() - DELAI_MS;
    for (const [adresse, date] of envoisRecents) if (date < limite) envoisRecents.delete(adresse);
    if (envoisRecents.has(c.email)) return false;
    envoisRecents.set(c.email, Date.now());
    envoyer(c.email, messageBienvenue(c.pseudo))
      .then(() => { marquer.run(now(), id, c.email); console.log('E-mail de bienvenue envoyé.'); })
      .catch((error) => { envoisRecents.delete(c.email); console.error('E-mail de bienvenue non envoyé :', error.message); });
    return true;
  };
}

// Brevo peut refuser le test pour l’absence de destinataire avant de regarder l’expéditeur.
// On vérifie donc aussi dans la liste des expéditeurs que l’adresse de MAIL_FROM y est active.
async function verifierExpediteur() {
  const ok = { etat: 'ok', detail: 'Brevo accepte la clé pour envoyer des e-mails.' };
  const email = expediteur().email.toLowerCase();
  const domaine = email.split('@')[1] || '';
  let liste;
  try {
    const r = await fetch(`https://api.brevo.com/v3/senders?domain=${encodeURIComponent(domaine)}`, {
      signal: AbortSignal.timeout(10000),
      headers: { 'api-key': process.env.BREVO_API_KEY, accept: 'application/json' }
    });
    if (!r.ok) return ok;
    liste = (await r.json())?.senders;
  } catch { return ok; }
  if (!Array.isArray(liste)) return ok;
  const trouve = liste.find((s) => String(s?.email || '').toLowerCase() === email);
  const faire = 'Sur la page Expéditeurs de Brevo, ajoutez ou activez cette adresse. Sinon, mettez dans MAIL_FROM une adresse déjà active dans le .env de Data, puis redémarrez.';
  if (!trouve) return { etat: 'erreur', detail: `L’adresse d’envoi ${email} n’est pas dans vos expéditeurs Brevo : les e-mails ne partiront pas.`, faire };
  if (trouve.active === false) return { etat: 'erreur', detail: `L’adresse d’envoi ${email} n’est pas encore activée dans Brevo : les e-mails ne partiront pas.`, faire };
  return { etat: 'ok', detail: `Brevo accepte la clé, et ${email} est un expéditeur actif.` };
}

async function verifierMail() {
  if (!mailActif()) return { etat: 'erreur', detail: 'L’envoi d’e-mails n’est pas réglé.' };
  let r, data;
  try {
    r = await fetch(BREVO_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: expediteur(), subject: 'Vérification', textContent: 'Vérification' })
    });
    data = await r.json().catch(() => ({}));
  } catch { return { etat: 'erreur', detail: 'Brevo ne répond pas. Réessayez dans quelques minutes.' }; }
  const raison = String(data?.message || '').slice(0, 200);
  const suite = raison ? ` Réponse de Brevo : ${raison}` : '';
  // Le test n’a pas de destinataire : Brevo doit répondre 400 « to is missing », et rien d’autre.
  // Toute autre erreur 400 (expéditeur non validé, paramètre refusé) veut dire que les vrais envois échouent.
  if (r.status === 400 && /\bsender\b/i.test(raison)) return { etat: 'erreur', detail: `Brevo refuse l’adresse d’envoi (MAIL_FROM).${suite}`, faire: 'Sur la page Expéditeurs de Brevo, vérifiez que l’adresse de MAIL_FROM est active. Sinon, mettez dans MAIL_FROM une adresse déjà validée dans le .env de Data, puis redémarrez.' };
  if (r.ok || (r.status === 400 && /\bto\b[^.]*\b(missing|required)\b/i.test(raison))) return verifierExpediteur();
  if (r.status === 401 && /\bip\b/i.test(raison)) return { etat: 'erreur', detail: `Brevo bloque l’adresse de votre serveur.${suite}`, faire: 'Dans Brevo, ouvrez Sécurité, Adresses IP autorisées, puis ajoutez l’adresse de votre serveur.' };
  if (r.status === 402) return { etat: 'erreur', detail: `Il n’y a plus de crédit d’envoi dans Brevo.${suite}`, faire: 'Attendez le crédit du lendemain ou rechargez le compte Brevo.' };
  if (r.status === 429 || r.status >= 500) return { etat: 'erreur', detail: `Brevo est occupé (code ${r.status}).`, faire: 'Réessayez dans quelques minutes.' };
  return { etat: 'erreur', detail: `Brevo refuse l’envoi avec cette clé (code ${r.status}).${suite}` };
}

module.exports = { mailActif, envoyer, messageCode, verifierMail, creerBienvenue, lireEmail, messageBienvenue };
