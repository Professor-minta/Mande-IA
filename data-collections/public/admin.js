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
      $('#entree').hidden = true; $('#tableau').hidden = false; $('#terrain').hidden = false; $('#sortir').hidden = false; remplirChoix();
      if ($('#diagnostic').hidden) { $('#diagnostic').hidden = false; diagnostic(); }
      lister();
    } catch (e) {
      if (e.status === 403) { membres = []; $('#liste').replaceChildren(); $('#tableau').hidden = true; $('#terrain').hidden = true; $('#diagnostic').hidden = true; $('#sortir').hidden = true; $('#entree').hidden = false; }
      else if ($('#tableau').hidden) { $('#entree').hidden = false; $('#e-status').textContent = e.message; }
    }
  }
  let choixPrets = false;
  async function remplirChoix() {
    if (choixPrets) return;
    choixPrets = true;
    try {
      const o = await api('/api/options');
      for (const [id, liste] of [['#te-region', o.regions], ['#te-age', o.ages], ['#te-genre', o.genres]]) $(id).append(...liste.map((v) => new Option(v, v)));
    } catch { choixPrets = false; }
  }
  function lireCsv(texte) {
    const t = texte.replace(/^\uFEFF/, '');
    const entete = t.split(/\r?\n/, 1)[0];
    const sep = [',', ';', '\t'].sort((a, b) => entete.split(b).length - entete.split(a).length)[0];
    const lignes = [[]]; let mot = ''; let dedans = false;
    for (let i = 0; i < t.length; i += 1) {
      const c = t[i];
      if (dedans) { if (c !== '"') mot += c; else if (t[i + 1] === '"') { mot += '"'; i += 1; } else dedans = false; }
      else if (c === '"') dedans = true;
      else if (c === sep) { lignes.at(-1).push(mot); mot = ''; }
      else if (c === '\n') { lignes.at(-1).push(mot); mot = ''; lignes.push([]); }
      else if (c !== '\r') mot += c;
    }
    lignes.at(-1).push(mot);
    const tete = lignes.shift().map((n) => n.trim().toLowerCase());
    return lignes.map((l) => Object.fromEntries(tete.map((n, i) => [n, (l[i] || '').trim()])));
  }
  let extraits = [];
  let textes = new Map();
  const cle = (nom) => nom.split(/[\\/]/).pop().replace(/\.wav$/i, '').toLowerCase();
  const direTerrain = (texte, type = '') => { $('#te-status').textContent = texte; $('#te-status').className = `status ${type}`; };
  function montrerExtraits() {
    $('#te-liste').replaceChildren(...extraits.map((x) => x.ligne));
    $('#te-envoyer').disabled = !extraits.some((x) => !x.envoye);
  }
  function completer() {
    let trouves = 0;
    for (const x of extraits) {
      const t = textes.get(cle(x.fichier.name));
      if (!t) continue;
      trouves += 1;
      if (!x.bm.value) x.bm.value = t.bambara || '';
      if (!x.fr.value) x.fr.value = t.francais || '';
    }
    if (textes.size && extraits.length) direTerrain(`${trouves} texte${trouves > 1 ? 's' : ''} trouvé${trouves > 1 ? 's' : ''} dans le tableau pour ${extraits.length} extrait${extraits.length > 1 ? 's' : ''}.`, trouves === extraits.length ? 'ok' : 'err');
  }
  $('#te-sons').addEventListener('change', () => {
    for (const x of extraits) URL.revokeObjectURL(x.url);
    extraits = [...$('#te-sons').files].sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true })).map((fichier) => {
      const url = URL.createObjectURL(fichier);
      const bm = el('input', { maxLength: 300, placeholder: 'Texte en bambara' }); bm.setAttribute('aria-label', `Bambara, ${fichier.name}`);
      const fr = el('input', { maxLength: 300, placeholder: 'Français (facultatif)' }); fr.setAttribute('aria-label', `Français, ${fichier.name}`);
      const etat = el('p', { className: 'te-etat' });
      return { fichier, url, bm, fr, etat, envoye: false, ligne: el('li', {}, el('strong', { textContent: fichier.name }), el('audio', { src: url, controls: true, preload: 'none' }), bm, fr, etat) };
    });
    direTerrain('');
    completer(); montrerExtraits();
  });
  $('#te-csv').addEventListener('change', async () => {
    const f = $('#te-csv').files[0];
    textes = new Map();
    if (!f) return;
    const lignes = lireCsv(await f.text());
    if (!lignes.length || !('file_name' in lignes[0]) || !('bambara' in lignes[0])) return direTerrain('Le tableau doit avoir les colonnes file_name et bambara.', 'err');
    for (const l of lignes) if (l.file_name) textes.set(cle(l.file_name), l);
    completer();
  });
  // L'accord se donne personne par personne : un autre code efface les cases cochées pour la personne d'avant.
  const effacerAccords = () => { $('#te-ok').checked = false; $('#te-public').checked = false; };
  $('#te-pseudo').addEventListener('input', effacerAccords);
  function nouvellePersonne() {
    for (const id of ['#te-pseudo', '#te-region', '#te-age', '#te-genre', '#te-csv']) $(id).value = '';
    textes = new Map();
    effacerAccords();
  }
  $('#f-terrain').addEventListener('submit', async (event) => {
    event.preventDefault();
    const reste = extraits.filter((x) => !x.envoye);
    const commun = { pseudo: $('#te-pseudo').value, region: $('#te-region').value, age: $('#te-age').value, genre: $('#te-genre').value, consentement: $('#te-ok').checked ? '1' : '', publication: $('#te-public').checked ? '1' : '' };
    $('#te-envoyer').disabled = true;
    let faits = 0;
    for (const x of reste) {
      direTerrain(`Envoi ${reste.indexOf(x) + 1} sur ${reste.length}…`);
      const corps = new FormData();
      for (const [k, v] of Object.entries({ ...commun, bm: x.bm.value, fr: x.fr.value })) corps.append(k, v);
      corps.append('audio', x.fichier);
      try {
        const res = await fetch('/api/admin/terrain', { method: 'POST', body: corps });
        const data = await res.json().catch(() => ({}));
        if (!res.ok && res.status !== 409) throw new Error(data.error || 'Le serveur ne répond pas. Réessayez.');
        x.envoye = true; x.bm.disabled = true; x.fr.disabled = true; faits += 1;
        x.etat.textContent = res.ok ? 'Envoyé' : 'Déjà envoyé avant'; x.etat.className = 'te-etat ok';
      } catch (e) { x.etat.textContent = e.message; x.etat.className = 'te-etat err'; }
    }
    if (faits === reste.length) nouvellePersonne();
    direTerrain(faits === reste.length ? `${faits} voix sur le serveur. Étape suivante : l'onglet Valider du site. Pour une autre personne, entrez son code et cochez son propre accord.` : `${faits} sur ${reste.length} envoyées. Corrigez les lignes en rouge, puis renvoyez : seules celles qui manquent partiront.`, faits === reste.length ? 'ok' : 'err');
    montrerExtraits(); charger();
  });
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
