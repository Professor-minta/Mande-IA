const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

function expediteur() {
  const brut = String(process.env.MAIL_FROM || '').trim();
  const match = brut.match(/^(.*)<([^>]+)>$/);
  if (match) return { name: match[1].trim().replace(/^"|"$/g, '') || 'Mande-IA', email: match[2].trim() };
  return brut ? { name: 'Mande-IA', email: brut } : null;
}

function mailActif() { return Boolean(process.env.BREVO_API_KEY && expediteur()); }

async function envoyerEmail({ a, sujet, texte, html, nom }) {
  if (!mailActif()) { const error = new Error('Envoi d’e-mails non configuré.'); error.status = 503; throw error; }
  const response = await fetch(BREVO_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { ...expediteur(), ...(nom && { name: nom }) }, to: [{ email: a }], subject: sujet, textContent: texte, htmlContent: html })
  });
  if (!response.ok) { const data = await response.json().catch(() => ({})); console.error('Brevo :', response.status, data?.code || '', data?.message || ''); const error = new Error('L’e-mail n’a pas pu partir.'); error.status = 502; throw error; }
}

module.exports = { mailActif, envoyerEmail };
