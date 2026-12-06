const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

function googleClientId() {
  return String(process.env.GOOGLE_CLIENT_ID || '').trim();
}

async function verifyGoogleCredential(credential) {
  const clientId = googleClientId();
  if (!clientId) { const error = new Error('La connexion Google n’est pas encore activée.'); error.status = 503; throw error; }
  const token = String(credential || '');
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || token.length > 4096) { const error = new Error('Connexion Google refusée.'); error.status = 400; throw error; }
  let response;
  try { response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(10000) }); }
  catch { const error = new Error('Google ne répond pas. Réessayez dans un instant.'); error.status = 502; throw error; }
  const data = await response.json().catch(() => ({}));
  const valid = response.ok && data.aud === clientId && ISSUERS.has(data.iss) && Number(data.exp) * 1000 > Date.now() && (data.email_verified === true || data.email_verified === 'true') && data.sub && data.email;
  if (!valid) { const error = new Error('Connexion Google refusée. Réessayez.'); error.status = 401; throw error; }
  return { sub: String(data.sub), email: String(data.email).trim().toLowerCase(), name: String(data.name || data.given_name || '').trim().slice(0, 80) };
}

module.exports = { googleClientId, verifyGoogleCredential };
