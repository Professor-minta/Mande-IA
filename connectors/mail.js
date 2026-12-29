const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

function expediteur() {
  const brut = String(process.env.MAIL_FROM || '').trim();
  const match = brut.match(/^(.*)<([^>]+)>$/);
  if (match) return { name: match[1].trim().replace(/^"|"$/g, '') || 'Mande-IA', email: match[2].trim() };
  return brut ? { name: 'Mande-IA', email: brut } : null;
}

// Adresse qui reçoit les réponses des utilisateurs (no-reply@ n'est pas lue).
function adresseReponse() {
  const brut = String(process.env.MAIL_REPLY_TO || 'Minta Services <contact@mintaservices.com>').trim();
  const match = brut.match(/^(.*)<([^>]+)>$/);
  if (match) return { name: match[1].trim().replace(/^"|"$/g, '') || 'Minta Services', email: match[2].trim() };
  return { name: 'Minta Services', email: brut };
}

function mailActif() { return Boolean(process.env.BREVO_API_KEY && expediteur()); }

async function envoyerEmail({ a, sujet, texte, html, nom }) {
  if (!mailActif()) { const error = new Error('Envoi d’e-mails non configuré.'); error.status = 503; throw error; }
  const response = await fetch(BREVO_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { ...expediteur(), ...(nom && { name: nom }) }, replyTo: adresseReponse(), to: [{ email: a }], subject: sujet, textContent: texte, htmlContent: html })
  });
  if (!response.ok) { const data = await response.json().catch(() => ({})); console.error('Brevo :', response.status, data?.code || '', data?.message || ''); const error = new Error('L’e-mail n’a pas pu partir.'); error.status = 502; throw error; }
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
  const faire = 'Sur la page Expéditeurs de Brevo, ajoutez ou activez cette adresse. Sinon, mettez dans MAIL_FROM une adresse déjà active dans le .env de Mande-IA, puis redémarrez.';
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
  if (r.status === 400 && /\bsender\b/i.test(raison)) return { etat: 'erreur', detail: `Brevo refuse l’adresse d’envoi (MAIL_FROM).${suite}`, faire: 'Sur la page Expéditeurs de Brevo, vérifiez que l’adresse de MAIL_FROM est active. Sinon, mettez dans MAIL_FROM une adresse déjà validée dans le .env de Mande-IA, puis redémarrez.' };
  if (r.ok || (r.status === 400 && /\bto\b[^.]*\b(missing|required)\b/i.test(raison))) return verifierExpediteur();
  if (r.status === 401 && /\bip\b/i.test(raison)) return { etat: 'erreur', detail: `Brevo bloque l’adresse de votre serveur.${suite}`, faire: 'Dans Brevo, ouvrez Sécurité, Adresses IP autorisées, puis ajoutez l’adresse de votre serveur.' };
  if (r.status === 402) return { etat: 'erreur', detail: `Il n’y a plus de crédit d’envoi dans Brevo.${suite}`, faire: 'Attendez le crédit du lendemain ou rechargez le compte Brevo.' };
  if (r.status === 429 || r.status >= 500) return { etat: 'erreur', detail: `Brevo est occupé (code ${r.status}).`, faire: 'Réessayez dans quelques minutes.' };
  return { etat: 'erreur', detail: `Brevo refuse l’envoi avec cette clé (code ${r.status}).${suite}` };
}

module.exports = { mailActif, envoyerEmail, verifierMail };
