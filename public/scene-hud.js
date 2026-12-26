(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const body = document.body;
  const heure = (d = new Date()) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Bamako' });
  const duree = (s) => { const j = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); const m = Math.floor((s % 3600) / 60); return j ? `${j} j ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };

  const AGENDA = [
    { date: '2027-01-07', titre: 'Fin des inscriptions', detail: 'Formation tech Minta Academy' },
    { date: '2027-01-09', titre: 'Formation tech : 1re séance', detail: 'Sam–dim · 18 h–20 h · présentiel' },
    { date: '2027-01-09', titre: 'Practical English : début', detail: 'Sam–dim · 10 h · 15 000 FCFA / mois' },
    { date: '2027-01-31', titre: 'Formation tech : dernière séance', detail: '8 séances en 4 semaines' }
  ];
  const PLUGINS = [
    { id: 'live', nom: 'Voix en direct', sante: 'live' },
    { id: 'claude', nom: 'Agents Claude', sante: 'claude' },
    { id: 'djelia', nom: 'Voix bambara', sante: 'djelia' },
    { id: 'files', nom: 'Vision fichiers', sante: 'files' },
    { id: 'ollama', nom: 'IA locale', sante: 'ollama' },
    { id: 'whatsapp', nom: 'WhatsApp', sante: 'whatsapp' },
    { id: 'sites', nom: 'Créateur de sites', sante: 'sites' },
    { id: 'drive', nom: 'Google Drive' },
    { id: 'gmail', nom: 'Gmail' },
    { id: 'reseaux', nom: 'Réseaux sociaux' },
    { id: 'projection', nom: 'Projection' },
    { id: 'donnees', nom: 'Data-Collections' }
  ];
  const COMMANDES = {
    point: 'Fais-moi le point du jour : consulte Courrier, puis Réseaux, puis Caisse, puis Stratège.',
    gmail: 'Demande à l’agent Courrier combien d’e-mails sont arrivés depuis hier et lesquels sont importants.',
    reseaux: 'Demande à l’agent Réseaux combien de commentaires et de messages j’ai reçus depuis hier, et ce que les gens demandent.',
    bambara: 'Donne au public une petite leçon de bambara : trois mots utiles, avec leur traduction en français.',
    code: 'Demande à l’agent Développeur un petit exemple de code JavaScript pour débutants, affiche-le à l’écran et explique-le en une phrase.'
  };

  function vue(nom) {
    body.dataset.vue = nom;
    $$('.nav-btn').forEach((b) => b.classList.toggle('is-on', b.dataset.vue === nom));
  }
  $$('.nav-btn').forEach((b) => b.addEventListener('click', () => vue(b.dataset.vue)));

  function forme(nom) {
    body.dataset.forme = nom;
    try { localStorage.setItem('scene-forme', nom); } catch {}
    $$('[data-forme]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.forme === nom)));
    $('#cmd-forme').textContent = nom === 'visage' ? 'Orbe' : 'Visage';
    $('#tag-forme').textContent = nom === 'visage' ? 'Mode visage' : 'Mode orbe';
  }
  function mots(on) {
    body.dataset.mots = on ? '1' : '0';
    try { localStorage.setItem('scene-mots', body.dataset.mots); } catch {}
    $$('[data-mots]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mots === body.dataset.mots)));
  }
  $$('[data-forme]').forEach((b) => b.addEventListener('click', () => forme(b.dataset.forme)));
  $$('[data-mots]').forEach((b) => b.addEventListener('click', () => mots(b.dataset.mots === '1')));
  let memo = {};
  try { memo = { forme: localStorage.getItem('scene-forme'), mots: localStorage.getItem('scene-mots') }; } catch {}
  forme(memo.forme === 'visage' ? 'visage' : 'orbe');
  mots(memo.mots !== '0');

  function remplirJauge(cle, valeur, texte) {
    const el = $(`.meter[data-k="${cle}"]`);
    if (!el) return;
    const v = valeur == null ? 0 : Math.max(0, Math.min(1, valeur));
    el.querySelector('b').style.width = `${Math.round(v * 100)}%`;
    el.querySelector('em').textContent = texte ?? (valeur == null ? '–' : `${Math.round(v * 100)} %`);
    el.classList.toggle('is-hot', v > 0.85);
  }

  const net = { up: [], down: [], rtt: null, last: null, ping: null };
  async function ping() {
    const t = performance.now();
    try { await fetch('/api/health', { cache: 'no-store' }); net.ping = Math.round(performance.now() - t); } catch { net.ping = null; }
    if (!window.sceneAppel?.()?.pc) net.rtt = net.ping;
    remplirJauge('reseau', net.rtt == null ? null : Math.min(1, net.rtt / 400), net.rtt == null ? '–' : `${net.rtt} ms`);
  }

  async function systeme() {
    try {
      const r = await fetch('/api/scene/systeme', { credentials: 'same-origin', cache: 'no-store' });
      if (!r.ok) throw new Error(r.status === 403 ? 'Connectez-vous avec un compte Pro pour voir le serveur.' : 'Serveur injoignable.');
      const d = await r.json();
      remplirJauge('cpu', d.cpu);
      remplirJauge('ram', d.ram);
      remplirJauge('disque', d.disque);
      $('#sys-host').textContent = `${d.coeurs} cœurs · ${d.ramGo} Go`;
      $('#sys-foot').textContent = `Serveur en marche depuis ${duree(d.serveurDepuis)} · Mande-IA depuis ${duree(d.appDepuis)} · ${d.appMo} Mo · Node ${d.node}`;
    } catch (e) {
      $('#sys-foot').textContent = e.message;
      clearTimeout(systeme.retry);
      if (!/Pro/.test(e.message)) systeme.retry = setTimeout(systeme, 8000);
    }
  }

  async function sante() {
    try {
      const h = await (await fetch('/api/health', { cache: 'no-store' })).json();
      const suivis = PLUGINS.filter((p) => p.sante);
      const actifs = suivis.filter((p) => h[p.sante]).length;
      const pct = Math.round((actifs / suivis.length) * 100);
      $('#etat-pct').textContent = `${pct} %`;
      $('#etat-val').style.strokeDasharray = `${pct} 100`;
      $('#etat-label').textContent = pct === 100 ? 'Système nominal' : pct >= 60 ? 'Système opérationnel' : 'Services limités';
      $('#etat-detail').textContent = `${actifs} sur ${suivis.length} services branchés`;
      body.dataset.sante = pct === 100 ? 'ok' : pct >= 60 ? 'moyen' : 'bas';
      PLUGINS.forEach((p) => { if (p.sante) p.etat = h[p.sante] ? 'on' : 'off'; else p.etat = 'veille'; });
    } catch {
      $('#etat-label').textContent = 'Serveur injoignable';
      PLUGINS.forEach((p) => { p.etat = 'off'; });
      clearTimeout(sante.retry);
      sante.retry = setTimeout(sante, 8000);
    }
    dessinerPlugins();
  }

  function dessinerPlugins() {
    const on = PLUGINS.filter((p) => p.etat === 'on' || p.etat === 'veille').length;
    $('#plugins-count').textContent = `${on}/${PLUGINS.length}`;
    $('#plugins').replaceChildren(...PLUGINS.map((p) => {
      const li = document.createElement('li');
      li.className = `plugin is-${p.etat || 'veille'}`;
      li.dataset.id = p.id;
      const b = document.createElement('b');
      b.textContent = p.nom;
      const s = document.createElement('small');
      s.textContent = p.etat === 'on' ? 'branché' : p.etat === 'off' ? 'non branché' : 'à la demande';
      li.append(b, s);
      return li;
    }));
  }
  function flashPlugin(id) {
    const cible = id === 'pubs' ? 'reseaux' : id;
    const el = $(`.plugin[data-id="${cible}"]`);
    if (!el) return;
    el.classList.remove('is-flash');
    void el.offsetWidth;
    el.classList.add('is-flash');
  }

  function agenda() {
    const auj = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Bamako' });
    const a = AGENDA.filter((e) => e.date >= auj).slice(0, 4);
    $('#agenda').replaceChildren(...(a.length ? a : [{ date: auj, titre: 'Aucun évènement prévu', detail: 'mintaservices.com/academy' }]).map((e) => {
      const li = document.createElement('li');
      const d = new Date(`${e.date}T12:00:00Z`);
      const jour = document.createElement('time');
      jour.dateTime = e.date;
      jour.innerHTML = `<b>${d.getUTCDate()}</b>${d.toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' }).replace('.', '')}`;
      const txt = document.createElement('span');
      const t = document.createElement('strong');
      t.textContent = e.titre;
      const s = document.createElement('small');
      s.textContent = e.detail;
      txt.append(t, s);
      li.append(jour, txt);
      if (e.date === auj) li.classList.add('is-today');
      return li;
    }));
  }

  const roster = new Map();
  document.addEventListener('scene:agents', (ev) => {
    const agents = ev.detail || [];
    $('#roster-count').textContent = String(agents.length);
    $('#tag-agents').textContent = String(agents.length);
    roster.clear();
    $('#roster').replaceChildren(...agents.map((a) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agent';
      btn.title = `Demander à l’agent ${a.nom} de se présenter`;
      const dot = window.sceneTetes ? window.sceneTetes.creer(a.id, a.nom) : document.createElement('i');
      const nom = document.createElement('b');
      nom.textContent = a.nom;
      const role = document.createElement('small');
      role.textContent = a.role;
      const etat = document.createElement('em');
      etat.textContent = 'prêt';
      btn.append(dot, nom, etat, role);
      if (a.preuve) {
        const badge = document.createElement('span');
        badge.className = `agent-preuve is-${a.preuve === 'réel' ? 'reel' : 'web'}`;
        badge.textContent = a.preuve === 'réel' ? 'données réelles' : 'web + sources';
        btn.append(badge);
      }
      btn.addEventListener('click', () => window.sceneCommande?.(`Consulte l’agent ${a.nom} et demande-lui de se présenter au public en une phrase.`));
      li.append(btn);
      roster.set(a.id, { btn, etat });
      return li;
    }));
  });
  document.addEventListener('scene:agent', (ev) => {
    const r = roster.get(ev.detail.id);
    if (r) { r.btn.className = `agent${ev.detail.mode ? ` is-${ev.detail.mode}` : ''}`; r.etat.textContent = ev.detail.text; }
    if (ev.detail.mode === 'working') flashPlugin('claude');
  });
  document.addEventListener('scene:log', (ev) => flashPlugin(ev.detail.id));

  const souvenirs = [];
  document.addEventListener('scene:dit', (ev) => {
    const { qui, texte } = ev.detail;
    const propre = texte.replace(/\s+/g, ' ').trim();
    if (!propre || souvenirs[0]?.texte === propre) return;
    souvenirs.unshift({ qui, texte: propre, h: heure() });
    souvenirs.length = Math.min(souvenirs.length, 8);
    $('#memo-empty').hidden = true;
    $('#memo').replaceChildren(...souvenirs.map((s) => {
      const li = document.createElement('li');
      li.className = s.qui === 'ia' ? 'is-ia' : '';
      const t = document.createElement('time');
      t.textContent = s.h;
      const p = document.createElement('p');
      p.textContent = s.texte.length > 150 ? `${s.texte.slice(0, 150)}…` : s.texte;
      li.append(t, p);
      return li;
    }));
  });

  function processus() {
    const appel = window.sceneAppel?.();
    const etat = body.dataset.state;
    const liste = [
      ['Appel vocal', etat === 'live' || etat === 'working' ? 'en direct' : etat === 'connecting' ? 'connexion' : 'arrêté', etat === 'live' || etat === 'working' ? 'on' : etat === 'connecting' ? 'wait' : 'off'],
      ['Agents', appel?.pending ? `${appel.pending} au travail` : 'en veille', appel?.pending ? 'wait' : 'idle'],
      ['Projection', body.classList.contains('is-projecting') ? 'ouverte' : 'fermée', body.classList.contains('is-projecting') ? 'on' : 'idle'],
      ['Explorateur', $('#fx')?.classList.contains('has-folder') ? 'dossier ouvert' : 'prêt', $('#fx')?.classList.contains('has-folder') ? 'on' : 'idle'],
      ['Sous-titres', 'synchronisés', 'on']
    ];
    const ul = $('#procs');
    if (ul.children.length !== liste.length) ul.replaceChildren(...liste.map(() => { const li = document.createElement('li'); li.append(document.createElement('i'), document.createElement('span'), document.createElement('em')); return li; }));
    liste.forEach(([nom, txt, cls], i) => {
      const li = ul.children[i];
      li.className = `is-${cls}`;
      li.children[1].textContent = nom;
      li.children[2].textContent = txt;
    });
  }

  async function reseau() {
    const appel = window.sceneAppel?.();
    let up = 0;
    let down = 0;
    if (appel?.pc && appel.pc.connectionState === 'connected') {
      try {
        const stats = await appel.pc.getStats();
        let sent = 0;
        let recv = 0;
        let rtt = null;
        stats.forEach((s) => {
          if (s.type === 'outbound-rtp') sent += s.bytesSent || 0;
          if (s.type === 'inbound-rtp') recv += s.bytesReceived || 0;
          if (s.type === 'candidate-pair' && s.nominated && s.currentRoundTripTime != null) rtt = Math.round(s.currentRoundTripTime * 1000);
        });
        const t = performance.now();
        if (net.last) {
          const dt = (t - net.last.t) / 1000 || 1;
          up = Math.max(0, (sent - net.last.sent) / 1024 / dt);
          down = Math.max(0, (recv - net.last.recv) / 1024 / dt);
        }
        net.last = { t, sent, recv };
        if (rtt != null) { net.rtt = rtt; remplirJauge('reseau', Math.min(1, rtt / 400), `${rtt} ms`); }
        $('#net-mode').textContent = 'appel en direct';
      } catch {}
    } else {
      net.last = null;
      $('#net-mode').textContent = 'hors appel';
    }
    net.up.push(up);
    net.down.push(down);
    if (net.up.length > 60) { net.up.shift(); net.down.shift(); }
    $('#net-up').textContent = up.toFixed(1).replace('.', ',');
    $('#net-down').textContent = down.toFixed(1).replace('.', ',');
    $('#net-rtt').textContent = net.rtt == null ? '–' : String(net.rtt);
    dessinerReseau();
  }

  function dessinerReseau() {
    const cv = $('#net');
    const c = cv.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth || 300;
    const h = cv.clientHeight || 70;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(34, 211, 230, .08)';
    c.lineWidth = 1;
    for (let y = 0; y <= 4; y += 1) { c.beginPath(); c.moveTo(0, (h * y) / 4); c.lineTo(w, (h * y) / 4); c.stroke(); }
    const max = Math.max(8, ...net.up, ...net.down) * 1.15;
    const courbe = (serie, couleur, remplir) => {
      if (serie.length < 2) return;
      const pas = w / 59;
      const x0 = w - (serie.length - 1) * pas;
      c.beginPath();
      serie.forEach((v, i) => { const x = x0 + i * pas; const y = h - 3 - (v / max) * (h - 8); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
      c.strokeStyle = couleur;
      c.lineWidth = 2;
      c.shadowColor = couleur;
      c.shadowBlur = 8;
      c.stroke();
      c.shadowBlur = 0;
      c.lineTo(w, h);
      c.lineTo(x0, h);
      c.closePath();
      c.fillStyle = remplir;
      c.fill();
    };
    courbe(net.down, '#fcd116', 'rgba(252, 209, 22, .08)');
    courbe(net.up, '#22d3e6', 'rgba(34, 211, 230, .1)');
  }

  async function projeterDonnees() {
    let stats = null;
    try { stats = (await (await fetch('/api/scene/donnees', { cache: 'no-store' })).json()).stats || null; } catch {}
    window.sceneProjection?.donnees(stats, null);
  }

  $('#console').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-cmd]');
    if (!btn) return;
    btn.blur();
    const cmd = btn.dataset.cmd;
    if (cmd === 'dossier') { vue('fichiers'); $('#fx-open').click(); }
    else if (cmd === 'fichiers') { vue('fichiers'); $('#fx-files').click(); }
    else if (cmd === 'camera') { $('#fx-cam').click(); }
    else if (cmd === 'donnees') projeterDonnees();
    else if (cmd === 'site') { const f = $('#ask-text'); f.value = 'Crée un site vitrine pour '; f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
    else if (cmd === 'forme') forme(body.dataset.forme === 'visage' ? 'orbe' : 'visage');
    else if (COMMANDES[cmd]) window.sceneCommande?.(COMMANDES[cmd]);
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.target.closest('select, input, textarea') || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === 'v' || ev.key === 'V') forme(body.dataset.forme === 'visage' ? 'orbe' : 'visage');
  });

  agenda();
  sante();
  systeme();
  ping();
  processus();
  dessinerReseau();
  setInterval(processus, 600);
  setInterval(reseau, 1000);
  setInterval(systeme, 5000);
  setInterval(ping, 8000);
  setInterval(sante, 60000);
  setInterval(agenda, 3600000);
})();
