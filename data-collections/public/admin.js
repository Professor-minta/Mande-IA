(() => {
  const $ = (s) => document.querySelector(s);
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const quand = (iso) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Bamako', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  let membres = [];

  async function api(url, body) {
    const res = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Le serveur ne répond pas. Réessayez dans un instant.'), { status: res.status });
    return data;
  }
  function effacer(m) {
    const bouton = el('button', { type: 'button', className: 'admin-effacer', textContent: 'Supprimer ce membre' });
    let pret = false;
    bouton.addEventListener('click', async () => {
      if (!pret) { pret = true; bouton.textContent = 'Toucher encore : ses contributions seront effacées'; setTimeout(() => { pret = false; bouton.textContent = 'Supprimer ce membre'; }, 5000); return; }
      bouton.disabled = true;
      try { await api('/api/admin/membres/supprimer', { code: m.code }); await charger(); diagnostic(); } catch (e) { bouton.disabled = false; bouton.textContent = e.message; }
    });
    return bouton;
  }
  async function diagnostic() {
    try {
      const { etats, journal } = await api('/api/admin/diagnostic');
      const pannes = etats.filter((e) => e.etat !== 'ok').length;
      $('#d-resume').textContent = `${pannes ? `${pannes} à vérifier sur ${etats.length}` : 'Tout fonctionne'}, ${quand(new Date().toISOString())}`;
      $('#d-etats').replaceChildren(...etats.map((e) => el('li', { className: e.etat }, el('strong', { textContent: e.nom }), el('span', { textContent: e.etat === 'ok' ? 'Fonctionne' : 'Problème' }), el('p', { textContent: e.detail }), ...(e.faire ? [el('p', { className: 'faire', textContent: `À faire : ${e.faire}` })] : []))));
      $('#d-journal').replaceChildren(...(journal.length ? journal.map((j) => el('li', { className: j.alerte ? 'alerte' : '' }, el('time', { textContent: quand(j.date) }), el('span', { textContent: j.detail }))) : [el('li', { textContent: 'Rien pour le moment.' })]));
    } catch (e) { if (e.status !== 403) $('#d-resume').textContent = e.message; }
  }
  function lister() {
    const q = $('#q').value.trim().toLowerCase();
    const liste = membres.filter((m) => !q || `${m.pseudo} ${m.email || ''} ${m.region || ''}`.toLowerCase().includes(q)).sort((a, b) => b.enLigne - a.enLigne);
    $('#liste').replaceChildren(...liste.map((m) => el('li', {},
      el('header', {}, el('strong', { textContent: m.pseudo }), el('span', { className: `presence${m.enLigne ? ' on' : ''}`, textContent: m.enLigne ? 'En ligne' : 'Hors ligne' })),
      el('p', {}, m.email ? el('a', { href: `mailto:${m.email}`, textContent: m.email }) : 'Pas d’e-mail'),
      el('p', { textContent: [m.region, m.age_range && `${m.age_range} ans`, m.gender].filter(Boolean).join(', ') || 'Région, âge et genre non donnés' }),
      el('p', { textContent: `Voix ${m.voix}, phrases ${m.phrases}, traductions ${m.traductions}, validées ${m.validees}, votes ${m.votes}` }),
      el('p', { textContent: `Inscription : ${quand(m.created_at)}` }),
      el('p', { textContent: m.last_seen ? `Dernière visite : ${quand(m.last_seen)}` : 'Dernière visite : pas encore connue' }),
      effacer(m))));
    $('#vide').hidden = liste.length > 0;
    $('#vide').textContent = q ? 'Aucun membre ne correspond.' : 'Aucun membre pour le moment.';
  }
  async function charger() {
    try {
      const data = await api('/api/admin/membres');
      membres = data.membres;
      $('#total').textContent = `${data.inscrits} inscrit${data.inscrits > 1 ? 's' : ''}, ${data.enLigne} en ligne, ${membres.filter((m) => m.email).length} avec e-mail`;
      $('#entree').hidden = true; $('#tableau').hidden = false; $('#sortir').hidden = false;
      if ($('#diagnostic').hidden) { $('#diagnostic').hidden = false; diagnostic(); }
      lister();
    } catch (e) {
      if (e.status === 403) { membres = []; $('#liste').replaceChildren(); $('#tableau').hidden = true; $('#diagnostic').hidden = true; $('#sortir').hidden = true; $('#entree').hidden = false; }
      else if ($('#tableau').hidden) { $('#entree').hidden = false; $('#e-status').textContent = e.message; }
    }
  }
  $('#f-entree').addEventListener('submit', async (event) => {
    event.preventDefault();
    $('#e-status').textContent = '';
    try { await api('/api/admin/entrer', { code: $('#code').value }); $('#code').value = ''; charger(); }
    catch (e) { $('#e-status').textContent = e.message; $('#e-status').className = 'status err'; }
  });
  $('#sortir').addEventListener('click', async () => { await api('/api/admin/sortir', {}).catch(() => {}); charger(); });
  $('#q').addEventListener('input', lister);
  setInterval(() => { if (!document.hidden && !$('#tableau').hidden) charger(); }, 60 * 1000);
  charger();
})();
