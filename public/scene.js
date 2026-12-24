(() => {
  const $ = (selector) => document.querySelector(selector);
  const SVG = 'http://www.w3.org/2000/svg';
  const CX = 500;
  const CY = 330;
  const LANGS = { auto: 'Automatique', fr: 'Français', bm: 'Bambara', en: 'Anglais' };
  const SERVICES = [
    ['live', 'Voix en direct'],
    ['claude', 'Agents spécialistes'],
    ['djelia', 'Lecture en bambara'],
    ['files', 'Photos et PDF'],
    ['whatsapp', 'WhatsApp'],
    ['ollama', 'IA locale hors ligne']
  ];

  const SPEC = 72;
  const state = { agents: [], nodes: new Map(), call: null, pro: false, count: 0, totalMs: 0, audioCtx: null, spec: [] };

  const svg = (tag, attrs = {}) => {
    const el = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    return el;
  };
  const clock = (seconds) => { const s = Math.max(0, Math.floor(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const setState = (value, label) => { document.body.dataset.state = value; if (label) $('#status-text').textContent = label; };
  const notice = (text) => { $('#notice').textContent = text || ''; $('#notice').hidden = !text; };
  const masquer = (texte) => String(texte || '').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '•••@•••').replace(/\+?\d[\d \-.]{6,}\d/g, (m, offset, tout) => {
    if (m.replace(/\D/g, '').length < 8 || /^\d{4}[-./]\d{1,2}[-./]\d{1,2}/.test(m) || /^\s*(F\s?CFA|FCFA|francs|XOF)/i.test(tout.slice(offset + m.length, offset + m.length + 8))) return m;
    return '•• •• •• ••';
  });
  const heureCourte = (iso) => { try { return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { return ''; } };

  function textePreuve(p) {
    if (!p.relie) return `${p.source} : ${p.erreur ? 'lecture impossible' : 'non relié'}`;
    const parts = [p.source, `lu à ${heureCourte(p.lu_a)}`];
    if (p.sites?.length) parts.push(p.sites.join(', '));
    else if (p.elements) parts.push(`${p.elements} élément${p.elements > 1 ? 's' : ''} lu${p.elements > 1 ? 's' : ''}`);
    return parts.join(' · ');
  }

  function afficherBilan(bilan) {
    if (!bilan) return;
    const el = $('#journal-bilan');
    if (!el) return;
    el.textContent = `${bilan.en_attente} en attente · ${bilan.faites_aujourdhui} faites`;
    el.classList.toggle('is-attente', bilan.en_attente > 0);
  }

  const flash = { timer: 0 };
  function montrerPreuve(nom, preuves, brouillon) {
    if (!preuves?.length && !brouillon) return;
    const scene = document.querySelector('.stage');
    if (!scene) return;
    let box = document.querySelector('#preuve-flash');
    if (!box) { box = document.createElement('div'); box.id = 'preuve-flash'; box.className = 'preuve-flash'; box.setAttribute('aria-live', 'polite'); scene.append(box); }
    const titre = document.createElement('p');
    titre.className = 'preuve-flash-titre';
    titre.textContent = `Agent ${nom} · sources vérifiables`;
    const lignes = (preuves || []).map((p) => { const li = document.createElement('p'); li.className = p.relie ? 'is-reel' : 'is-absent'; li.textContent = masquer(textePreuve(p)); return li; });
    if (brouillon) { const li = document.createElement('p'); li.className = 'is-attente'; li.textContent = 'Brouillon en attente de votre approbation · rien n’est envoyé'; lignes.push(li); }
    box.replaceChildren(titre, ...lignes);
    document.dispatchEvent(new CustomEvent('scene:preuve', { detail: { agent: nom, lignes: [titre, ...lignes].map((l) => ({ texte: l.textContent, classe: l.className })) } }));
    box.classList.remove('is-on'); void box.offsetWidth; box.classList.add('is-on');
    clearTimeout(flash.timer);
    flash.timer = setTimeout(() => box.classList.remove('is-on'), 12000);
  }

  function ajouterPreuves(item, preuves) {
    if (!preuves?.length) return;
    const ul = document.createElement('ul');
    ul.className = 'log-preuves';
    preuves.forEach((p) => {
      const li = document.createElement('li');
      li.className = p.relie ? 'is-reel' : 'is-absent';
      li.textContent = masquer(textePreuve(p));
      ul.append(li);
    });
    item.append(ul);
  }

  function ajouterBrouillon(item, journalId, brouillon, statut) {
    const box = document.createElement('div');
    box.className = `log-brouillon is-${statut}`;
    const titre = document.createElement('p');
    titre.className = 'log-brouillon-titre';
    const corps = document.createElement('p');
    corps.className = 'log-brouillon-corps';
    corps.textContent = masquer(brouillon);
    const actions = document.createElement('div');
    actions.className = 'log-actions';
    const etiquette = { en_attente: 'Brouillon · en attente de votre approbation · rien n’est envoyé', approuve: 'Brouillon approuvé · copié', rejete: 'Brouillon rejeté' };
    titre.textContent = etiquette[statut] || etiquette.en_attente;
    const decider = async (decision) => {
      actions.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        const response = await fetch(`/api/scene/journal/${encodeURIComponent(journalId)}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Décision non enregistrée.');
        if (decision === 'approuve' && data.brouillon) { try { await navigator.clipboard.writeText(data.brouillon); } catch {} }
        box.className = `log-brouillon is-${data.statut}`;
        titre.textContent = etiquette[data.statut];
        actions.remove();
        afficherBilan(data.bilan);
        document.dispatchEvent(new CustomEvent('scene:decision', { detail: { id: journalId, statut: data.statut } }));
      } catch (error) {
        notice(error.message);
        actions.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      }
    };
    if (statut === 'en_attente' && journalId) {
      const oui = document.createElement('button');
      oui.type = 'button'; oui.className = 'log-ok'; oui.textContent = 'Approuver';
      oui.addEventListener('click', () => decider('approuve'));
      const non = document.createElement('button');
      non.type = 'button'; non.className = 'log-non'; non.textContent = 'Rejeter';
      non.addEventListener('click', () => decider('rejete'));
      actions.append(oui, non);
    }
    box.append(titre, corps);
    if (actions.childElementCount) box.append(actions);
    item.append(box);
  }

  function drawStrands() {
    const group = $('#strands');
    for (let i = 0; i < 40; i += 1) {
      const angle = (i / 40) * Math.PI * 2 + (i % 3) * 0.05;
      const r1 = 222 + (i % 4) * 6;
      const r2 = 420 + (i % 5) * 45;
      const bend = (i % 2 ? 1 : -1) * (30 + (i % 7) * 6);
      const x1 = CX + r1 * Math.cos(angle);
      const y1 = CY + r1 * Math.sin(angle) * 0.82;
      const x2 = CX + r2 * Math.cos(angle);
      const y2 = CY + r2 * Math.sin(angle) * 0.62;
      const mx = (x1 + x2) / 2 - Math.sin(angle) * bend;
      const my = (y1 + y2) / 2 + Math.cos(angle) * bend;
      group.append(svg('path', { d: `M${x1} ${y1}Q${mx} ${my} ${x2} ${y2}`, style: `animation-delay:${-(i % 9) * 0.6}s` }));
      group.append(svg('circle', { cx: x2, cy: y2, r: 1.8 }));
    }
  }

  function drawBars() {
    const group = $('#orb-bars');
    const heights = [0.36, 0.56, 0.8, 1, 0.8, 0.56, 0.36];
    const colors = ['#1fbf5b', '#1fbf5b', '#fcd116', '#fcd116', '#fcd116', '#e63b3f', '#e63b3f'];
    state.bars = heights.map((h, i) => {
      const height = 96 * h;
      const rect = svg('rect', { x: CX - 87 + i * 24, y: CY - height / 2, width: 14, height, rx: 7, fill: colors[i] });
      group.append(rect);
      return rect;
    });
  }

  // L'anneau de fréquences autour du logo : 72 traits qui suivent le micro (cyan) ou la voix de Mande-IA (or).
  function drawSpectrum() {
    const ticks = $('#ticks');
    for (let i = 0; i < 60; i += 1) {
      const a = (i / 60) * Math.PI * 2;
      const long = i % 5 === 0;
      ticks.append(svg('line', { x1: CX + 184 * Math.cos(a), y1: CY + 184 * Math.sin(a), x2: CX + (long ? 194 : 189) * Math.cos(a), y2: CY + (long ? 194 : 189) * Math.sin(a), class: long ? 'is-long' : '' }));
    }
    const group = $('#spectrum');
    for (let i = 0; i < SPEC; i += 1) {
      const a = (i / SPEC) * Math.PI * 2 - Math.PI / 2;
      const line = svg('line', { x1: CX + 132 * Math.cos(a), y1: CY + 132 * Math.sin(a), x2: CX + 137 * Math.cos(a), y2: CY + 137 * Math.sin(a) });
      group.append(line);
      state.spec.push({ line, cos: Math.cos(a), sin: Math.sin(a) });
    }
  }
  function paintSpectrum(m, gain) {
    if (m) m.analyser.getByteFrequencyData(m.freq);
    state.spec.forEach((s, i) => {
      const k = i < SPEC / 2 ? i : SPEC - 1 - i;
      const v = m ? (m.freq[2 + Math.floor(k * 2.4)] / 255) * gain : 0;
      const r = 137 + Math.min(1, v) * 27;
      s.line.setAttribute('x2', CX + r * s.cos);
      s.line.setAttribute('y2', CY + r * s.sin);
    });
  }
  function paintWave(m, color) {
    const canvas = $('#wave');
    const c = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(34, 211, 230, .14)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
    if (!m) return;
    c.strokeStyle = color;
    c.lineWidth = 2.5;
    c.beginPath();
    const step = m.data.length / w;
    for (let x = 0; x < w; x += 2) {
      const y = h / 2 + ((m.data[Math.floor(x * step)] - 128) / 128) * h * 1.6;
      if (x) c.lineTo(x, Math.max(2, Math.min(h - 2, y))); else c.moveTo(x, y);
    }
    c.stroke();
  }
  function paintVitals(mic, ai, pending) {
    const pct = (v) => `${Math.round(Math.min(1, v) * 100)}`;
    $('#vu-mic').style.width = `${pct(mic)}%`; $('#vu-mic-val').textContent = pct(mic);
    $('#vu-ai').style.width = `${pct(ai)}%`; $('#vu-ai-val').textContent = pct(ai);
    const total = state.agents.length || 1;
    $('#vu-agents').style.width = `${Math.min(100, (pending / total) * 100)}%`; $('#vu-agents-val').textContent = String(pending);
  }

  function drawAgents(agents) {
    const links = $('#links');
    const nodes = $('#nodes');
    links.replaceChildren();
    nodes.replaceChildren();
    state.nodes.clear();
    agents.forEach((agent, i) => {
      const angle = ((-90 + 180 / agents.length + (i * 360) / agents.length) * Math.PI) / 180;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const x = CX + 352 * cos;
      const y = CY + 238 * sin;
      const sx = CX + 128 * cos;
      const sy = CY + 128 * sin;
      const ex = x - 16 * cos;
      const ey = y - 16 * sin;
      const bend = i % 2 ? 26 : -26;
      const mx = (sx + ex) / 2 - sin * bend;
      const my = (sy + ey) / 2 + cos * bend;
      const link = svg('path', { class: 'link', d: `M${sx} ${sy}Q${mx} ${my} ${ex} ${ey}` });
      links.append(link);
      const node = svg('g', { class: 'node' });
      const right = cos >= 0;
      const tx = right ? x + 26 : x - 26;
      const anchor = right ? 'start' : 'end';
      node.append(svg('circle', { class: 'halo', cx: x, cy: y, r: 15 }));
      node.append(svg('circle', { class: 'core', cx: x, cy: y, r: 8 }));
      const name = svg('text', { class: 'name', x: tx, y: y + 3, 'text-anchor': anchor });
      name.textContent = agent.nom;
      const status = svg('text', { class: 'state', x: tx, y: y + 27, 'text-anchor': anchor });
      status.textContent = 'prêt';
      node.append(name, status);
      nodes.append(node);
      state.nodes.set(agent.id, { node, link, status, timer: 0 });
    });
  }

  function markAgent(id, mode, text) {
    const entry = state.nodes.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    for (const el of [entry.node, entry.link]) el.classList.remove('is-working', 'is-done', 'is-error');
    if (mode) { entry.node.classList.add(`is-${mode}`); entry.link.classList.add(`is-${mode}`); }
    entry.status.textContent = text || 'prêt';
    document.dispatchEvent(new CustomEvent('scene:agent', { detail: { id, mode, text: text || 'prêt' } }));
    if (mode === 'done' || mode === 'error') entry.timer = setTimeout(() => markAgent(id, null), 9000);
  }

  function logEntry(agent, demande) {
    $('#log-empty').hidden = true;
    const item = document.createElement('li');
    item.className = 'is-working';
    const head = document.createElement('div');
    head.className = 'log-head';
    const name = document.createElement('strong');
    name.textContent = agent.nom;
    const meta = document.createElement('span');
    meta.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    head.append(name, meta);
    const ask = document.createElement('p');
    ask.className = 'log-ask';
    ask.textContent = masquer(demande);
    const answer = document.createElement('p');
    answer.className = 'log-answer';
    answer.textContent = 'Au travail…';
    item.append(head, ask, answer);
    $('#log').prepend(item);
    document.dispatchEvent(new CustomEvent('scene:log', { detail: { id: agent.id, nom: agent.nom, demande } }));
    return { item, meta, answer };
  }

  const defile = { raf: 0, timer: 0 };
  function stopDefile() {
    cancelAnimationFrame(defile.raf);
    clearTimeout(defile.timer);
    defile.raf = 0;
  }
  function defiler(item) {
    stopDefile();
    const log = $('#log');
    log.scrollTop = 0;
    defile.timer = setTimeout(() => {
      let position = log.scrollTop;
      let avant = performance.now();
      const pas = (instant) => {
        const fin = Math.min(item.offsetTop + item.offsetHeight - log.clientHeight, log.scrollHeight - log.clientHeight);
        if (position >= fin) return;
        position = Math.min(fin, position + (instant - avant) * 0.016);
        avant = instant;
        log.scrollTop = position;
        defile.raf = requestAnimationFrame(pas);
      };
      defile.raf = requestAnimationFrame(pas);
    }, 3000);
  }

  function montrer(element, texte, fin = true) {
    if (fin && texte && texte !== '…') document.dispatchEvent(new CustomEvent('scene:dit', { detail: { qui: element.id === 'said-ai' ? 'ia' : 'vous', texte } }));
    if (element.id === 'said-ai' && !fin) document.dispatchEvent(new CustomEvent('scene:dit-debut'));
    const st = window.sceneSousTitres;
    if (st && element.id === 'said-ai') st.ia(texte, fin);
    else if (st && element.id === 'said-user') st.utilisateur(texte, fin);
    else element.textContent = texte;
  }

  function updateStats() {
    $('#stat-count').textContent = String(state.count);
    $('#stat-avg').textContent = state.count ? `${(state.totalMs / state.count / 1000).toFixed(1).replace('.', ',')} s` : '–';
  }

  function tickClock() {
    const now = new Date();
    $('#clock').textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Africa/Bamako' });
    $('#date').textContent = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Bamako' });
  }

  async function loadServices() {
    try {
      const health = await (await fetch('/api/health')).json();
      $('#services').replaceChildren(...SERVICES.map(([key, label]) => {
        const li = document.createElement('li');
        li.className = health[key] ? 'on' : 'off';
        li.textContent = health[key] ? label : `${label} · non branché`;
        return li;
      }));
    } catch { $('#services').replaceChildren(); }
  }

  async function loadAccount() {
    try {
      const response = await fetch('/api/auth', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'check' }) });
      const data = await response.json();
      state.pro = data.user?.plan === 'pro';
      if (!data.user) notice('Mode scène : connectez-vous avec votre compte Pro sur ia.mintaservices.com, puis rechargez cette page.');
      else if (!state.pro) notice('Mode scène : ce compte n’est pas Pro. Activez Pro pour lancer la démonstration.');
    } catch { notice('Le serveur ne répond pas. Vérifiez la connexion internet.'); }
  }

  function audioContext() {
    if (!state.audioCtx) { const Ctx = window.AudioContext || window.webkitAudioContext; if (Ctx) state.audioCtx = new Ctx(); }
    if (state.audioCtx?.state === 'suspended') state.audioCtx.resume().catch(() => {});
    return state.audioCtx;
  }
  function meter(stream) {
    const ctx = audioContext();
    if (!ctx) return null;
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      return { source, analyser, data: new Uint8Array(analyser.fftSize), freq: new Uint8Array(analyser.frequencyBinCount) };
    } catch { return null; }
  }
  function level(m) {
    if (!m) return 0;
    m.analyser.getByteTimeDomainData(m.data);
    let sum = 0;
    for (let i = 0; i < m.data.length; i += 1) { const v = (m.data[i] - 128) / 128; sum += v * v; }
    return Math.min(1, Math.sqrt(sum / m.data.length) * 5);
  }

  function animate(call) {
    let lastAi = 0;
    let label = '';
    const tick = () => {
      if (state.call !== call) return;
      const ai = level(call.aiMeter);
      const mic = call.muted ? 0 : level(call.micMeter);
      if (ai > 0.06) lastAi = Date.now();
      const value = Math.max(ai, mic * 0.8);
      window.sceneNiveau = value;
      window.sceneNiveauIA = ai;
      $('#orb').style.transform = `scale(${1 + value * 0.07})`;
      state.bars.forEach((bar, i) => { bar.style.transform = `scaleY(${0.5 + value * (0.5 + ((i * 37) % 10) / 14)})`; });
      const working = call.pending > 0;
      const speaking = Date.now() - lastAi < 450;
      const next = working ? 'L’IA RÉFLÉCHIT' : speaking ? 'MANDE-IA PARLE' : call.muted ? 'MICRO COUPÉ' : 'ÉCOUTE EN COURS';
      if (next !== label) { label = next; $('#orb-label').textContent = next; document.body.dataset.voice = working ? 'think' : speaking ? 'ai' : 'mic'; $('#wave-source').textContent = speaking ? 'Mande-IA' : call.muted ? 'micro coupé' : 'micro'; }
      const source = speaking ? call.aiMeter : call.muted ? null : call.micMeter;
      paintSpectrum(source, speaking ? 1.5 : 1.9);
      paintWave(source, speaking ? '#fcd116' : '#22d3e6');
      paintVitals(mic, ai, call.pending || 0);
      call.frame = requestAnimationFrame(tick);
    };
    tick();
  }

  function send(call, payload) { if (call.channel?.readyState === 'open') call.channel.send(JSON.stringify(payload)); }

  const AGENTS_PRIVES = new Set(['courrier', 'reseaux']);
  const ALIAS_AGENTS = { gmail: 'courrier', email: 'courrier', emails: 'courrier', mail: 'courrier', mails: 'courrier', courriel: 'courrier', courriels: 'courrier', messagerie: 'courrier', boite: 'courrier', meta: 'reseaux', facebook: 'reseaux', instagram: 'reseaux', messenger: 'reseaux', whatsapp: 'reseaux', social: 'reseaux', reseau: 'reseaux', pubs: 'reseaux', publicites: 'reseaux', paiements: 'caisse', paiement: 'caisse', ventes: 'caisse', argent: 'caisse', recherche: 'chercheur', web: 'chercheur', historien: 'chercheur', strategie: 'stratege', redacteur: 'editeur', marketing: 'editeur', formation: 'formateur', academy: 'formateur', code: 'developpeur', dev: 'developpeur', github: 'developpeur', site: 'sites', sitesweb: 'sites', data: 'donnees', bamanankan: 'bambara' };
  function idAgent(valeur) {
    const brut = String(valeur || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^agent\s+/, '').replace(/[^a-z]/g, '');
    if (state.agents.some((a) => a.id === brut)) return brut;
    if (ALIAS_AGENTS[brut]) return ALIAS_AGENTS[brut];
    const parNom = state.agents.find((a) => String(a.nom).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '') === brut);
    return parNom ? parNom.id : brut;
  }

  async function runAgent(call, callId, rawArgs) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return;
    call.handled.add(callId);
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const cle = idAgent(args.agent);
    const agent = state.agents.find((a) => a.id === cle);
    const demande = String(args.demande || args.question || args.tache || '').trim() || String($('#said-user')?.textContent || '').trim();
    if (!agent || !demande) {
      const raison = !agent && AGENTS_PRIVES.has(cle)
        ? 'Cet agent est réservé au compte du Professeur. La personne est connectée avec un autre compte : dis-lui de se reconnecter avec son adresse de propriétaire.'
        : !agent ? `Agent inconnu. Agents disponibles : ${state.agents.map((a) => a.id).join(', ')}. Rappelle consulter_agent avec l’un d’eux.` : 'Demande vide. Rappelle consulter_agent avec la demande précise de la personne.';
      send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify({ erreur: raison }) } });
      send(call, { type: 'response.create' });
      return;
    }
    call.pending += 1;
    setState('working', 'Agents au travail');
    markAgent(agent.id, 'working', 'au travail…');
    const log = logEntry(agent, demande);
    let output;
    try {
      const response = await fetch('/api/scene/agent', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: agent.id, demande, langue: $('#lang').value }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Cet agent ne répond pas.');
      state.count += 1;
      state.totalMs += data.ms || 0;
      updateStats();
      const seconds = `${((data.ms || 0) / 1000).toFixed(1).replace('.', ',')} s`;
      markAgent(agent.id, 'done', `répondu en ${seconds}`);
      log.item.className = '';
      log.meta.textContent = seconds;
      log.answer.textContent = masquer(data.code ? `${data.texte}\n\n[code affiché à l’écran]` : data.texte);
      document.dispatchEvent(new CustomEvent('scene:reponse', { detail: { id: agent.id, nom: agent.nom, texte: log.answer.textContent, duree: `répondu en ${seconds}` } }));
      ajouterPreuves(log.item, data.preuves);
      montrerPreuve(agent.nom, data.preuves, data.brouillon);
      if (data.brouillon) ajouterBrouillon(log.item, data.journal?.id, data.brouillon, data.journal?.statut || 'en_attente');
      afficherBilan(data.bilan);
      defiler(log.item);
      output = { agent: agent.nom, reponse: data.texte };
      if (data.preuves?.length) output.sources = data.preuves.map((p) => ({ source: p.source, relie: p.relie, lu_a: p.lu_a, sites: p.sites }));
      if (data.brouillon) { output.brouillon_en_attente = true; output.consigne = 'Un brouillon s’affiche dans le journal : ne le lis pas en entier, dis en une phrase ce qu’il contient et qu’il attend l’approbation du Professeur, rien n’est envoyé.'; }
      if (data.bilan) output.journal = `${data.bilan.faites_aujourdhui} tâches faites aujourd’hui, ${data.bilan.en_attente} brouillon(s) en attente d’approbation`;
      if (data.code) { window.sceneProjection?.code(`Agent ${agent.nom} · ${data.langage || 'code'}`, data.code, data.langage); output.code_affiche_a_l_ecran = true; output.consigne = 'Le code est affiché à l’écran : ne le lis pas, dis en une phrase ce qu’il fait.'; }
      if (agent.id === 'donnees') window.sceneProjection?.donnees(data.stats || null, data.texte);
    } catch (error) {
      markAgent(agent.id, 'error', 'indisponible');
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      document.dispatchEvent(new CustomEvent('scene:reponse', { detail: { id: agent.id, nom: agent.nom, texte: error.message, erreur: true } }));
      output = { agent: agent.nom, erreur: error.message, consigne: 'Dis simplement que cet agent ne répond pas pour le moment, et propose de réessayer.' };
    }
    call.pending -= 1;
    if (state.call !== call) return;
    if (!call.pending) setState('live', 'En direct');
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  async function runDrive(call, callId, rawArgs) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return;
    call.handled.add(callId);
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const titre = String(args.titre || 'Document Mande-IA').trim();
    const log = logEntry({ id: 'drive', nom: 'Google Drive' }, `Enregistrer « ${titre.slice(0, 80)} »`);
    let output;
    try {
      const response = await fetch('/api/drive/enregistrer', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ titre, contenu: args.contenu }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'L’enregistrement dans le Drive a échoué.');
      log.item.className = '';
      log.meta.textContent = 'enregistré';
      log.answer.textContent = `Document « ${data.titre} » ajouté au Drive.`;
      output = { enregistre: true, titre: data.titre };
    } catch (error) {
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { enregistre: false, erreur: error.message, consigne: 'Dis simplement que l’enregistrement dans le Drive n’a pas marché.' };
    }
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  async function runDriveLire(call, callId, rawArgs) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return;
    call.handled.add(callId);
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const titre = String(args.titre || '').trim();
    const log = logEntry({ id: 'drive', nom: 'Google Drive' }, titre ? `Lire « ${titre.slice(0, 80)} »` : 'Voir les documents du Drive');
    let output;
    try {
      const response = await fetch('/api/drive/consulter', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ titre }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'La lecture du Drive a échoué.');
      log.item.className = '';
      log.meta.textContent = 'lu';
      if (data.texte !== undefined) {
        log.answer.textContent = `« ${data.titre} »\n\n${data.texte.slice(0, 1500)}${data.coupe || data.texte.length > 1500 ? '…' : ''}`;
        defiler(log.item);
      }
      else if (data.documents?.length) log.answer.textContent = `${data.documents.length} document${data.documents.length > 1 ? 's' : ''} : ${data.documents.slice(0, 5).map((d) => d.titre).join(', ')}`;
      else log.answer.textContent = 'Le dossier est encore vide.';
      output = data;
    } catch (error) {
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { erreur: error.message, consigne: 'Dis simplement que la lecture du Drive n’a pas marché.' };
    }
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  async function runGmail(call, callId, rawArgs) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return;
    call.handled.add(callId);
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const recherche = String(args.recherche || '').trim();
    const id = String(args.id || '').trim();
    const log = logEntry({ id: 'gmail', nom: 'Gmail' }, id ? 'Lire un e-mail' : recherche ? `Chercher « ${recherche.slice(0, 60)} »` : 'Voir les nouveaux e-mails');
    let output;
    try {
      const response = await fetch('/api/gmail/consulter', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recherche, id }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'La lecture de Gmail a échoué.');
      log.item.className = '';
      log.meta.textContent = 'lu';
      if (data.texte !== undefined) log.answer.textContent = `${data.de} — « ${data.sujet} »`;
      else if (data.emails?.length) log.answer.textContent = data.emails.slice(0, 5).map((e) => `${e.non_lu ? '● ' : ''}${e.de} — ${e.sujet}`).join('\n');
      else log.answer.textContent = 'Aucun e-mail trouvé.';
      output = data;
    } catch (error) {
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { erreur: error.message, consigne: 'Dis simplement que la lecture de Gmail n’a pas marché.' };
    }
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  async function runReseaux(call, callId, rawArgs, pubs) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return;
    call.handled.add(callId);
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const log = logEntry(pubs ? { id: 'pubs', nom: 'Publicités Meta' } : { id: 'reseaux', nom: 'Réseaux sociaux' }, pubs ? 'Rapport des publicités' : 'Voir les notifications');
    let output;
    try {
      const response = await fetch(pubs ? '/api/reseaux/pubs' : '/api/reseaux/notifications', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'La lecture a échoué.');
      log.item.className = '';
      log.meta.textContent = 'lu';
      if (pubs) {
        const t = data.total;
        log.answer.textContent = t ? `${t.portee.toLocaleString('fr-FR')} personnes touchées · ${t.clics.toLocaleString('fr-FR')} clics · ${data.campagnes.length} campagne${data.campagnes.length > 1 ? 's' : ''}` : data.note || 'Aucune publicité.';
      } else {
        const parts = [];
        if (data.facebook) parts.push(`Facebook : ${data.facebook.nouveaux} commentaire${data.facebook.nouveaux > 1 ? 's' : ''}`);
        if (data.messenger) parts.push(`Messenger : ${data.messenger.non_lus} non lu${data.messenger.non_lus > 1 ? 's' : ''}`);
        if (data.instagram) parts.push(`Instagram : ${data.instagram.nouveaux} commentaire${data.instagram.nouveaux > 1 ? 's' : ''}`);
        log.answer.textContent = parts.join('\n') || 'Rien de nouveau.';
      }
      output = data;
    } catch (error) {
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { erreur: error.message, consigne: 'Dis simplement que la lecture n’a pas marché.' };
    }
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  function claimCall(call, callId) {
    call.handled = call.handled || new Set();
    if (call.handled.has(callId)) return false;
    call.handled.add(callId);
    return true;
  }
  function reply(call, callId, output) {
    if (state.call !== call) return;
    send(call, { type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(output) } });
    send(call, { type: 'response.create' });
  }

  async function runSite(call, callId, rawArgs) {
    if (!claimCall(call, callId)) return;
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const description = String(args.description || '').trim();
    const node = { id: 'sites', nom: 'Sites web' };
    const log = logEntry(node, `Créer un site : ${description.slice(0, 90)}`);
    call.pending += 1;
    setState('working', 'Création du site');
    markAgent('sites', 'working', 'écrit le site…');
    const projection = window.sceneProjection;
    projection?.chantier('Création d’un site vitrine en direct');
    let output;
    try {
      if (description.length < 4) throw new Error('Décrivez l’activité du site.');
      const started = Date.now();
      const response = await fetch('/api/sites', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: description, slug: String(args.adresse || '') }) });
      if (!response.ok || !response.body) { const data = await response.json().catch(() => ({})); throw new Error(data.error || 'La création du site a échoué.'); }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let site = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let i;
        while ((i = buffer.indexOf('\n\n')) !== -1) {
          const line = buffer.slice(0, i).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
          buffer = buffer.slice(i + 2);
          if (!line) continue;
          let ev; try { ev = JSON.parse(line); } catch { continue; }
          if (ev.type === 'progress') { projection?.progression(ev.chars); log.answer.textContent = `${ev.chars.toLocaleString('fr-FR')} caractères écrits…`; }
          else if (ev.type === 'done') site = ev.site;
          else if (ev.type === 'error') throw new Error(ev.error);
        }
      }
      if (!site) throw new Error('La création du site a été interrompue.');
      projection?.progression(99999);
      const preview = await (await fetch(`/api/sites/${encodeURIComponent(site.id)}/apercu`, { credentials: 'same-origin' })).json().catch(() => ({}));
      if (preview.html) projection?.site(site, preview.html);
      const seconds = `${((Date.now() - started) / 1000).toFixed(0)} s`;
      markAgent('sites', 'done', `site prêt en ${seconds}`);
      log.item.className = '';
      log.meta.textContent = seconds;
      log.answer.textContent = `« ${site.title} » est en ligne : ${site.url}`;
      output = { cree: true, titre: site.title, adresse: site.url, consigne: 'Annonce que le site est en ligne, donne son adresse et dis qu’on peut le modifier en continuant à écrire dans Mande-IA, menu Créer un site.' };
    } catch (error) {
      markAgent('sites', 'error', 'indisponible');
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { cree: false, erreur: error.message, consigne: 'Dis simplement pourquoi le site n’a pas pu être créé.' };
    }
    call.pending -= 1;
    if (state.call === call && !call.pending) setState('live', 'En direct');
    reply(call, callId, output);
  }

  async function runProjection(call, callId, rawArgs) {
    if (!claimCall(call, callId)) return;
    let args = {};
    try { args = JSON.parse(rawArgs || '{}'); } catch {}
    const log = logEntry({ id: 'projection', nom: 'Projection' }, args.question ? `Regarder : ${String(args.question).slice(0, 80)}` : 'Regarder l’écran');
    call.pending += 1;
    setState('working', 'Mande-IA regarde');
    let output;
    try {
      output = await window.sceneProjection.regarder(args.question);
      log.item.className = '';
      log.meta.textContent = 'vu';
      log.answer.textContent = output.analyse || output.nom || output.titre || output.consigne || 'Vu.';
    } catch (error) {
      log.item.className = 'is-error';
      log.answer.textContent = error.message;
      output = { erreur: error.message, consigne: 'Dis simplement que tu ne peux pas voir l’écran pour le moment.' };
    }
    call.pending -= 1;
    if (state.call === call && !call.pending) setState('live', 'En direct');
    reply(call, callId, output);
  }

  window.sceneAppel = () => state.call;
  window.sceneAgents = () => state.agents;
  window.sceneCommande = (texte) => {
    if (window.sceneParler(texte)) return;
    if (state.call) { state.call.enAttente = texte; return; }
    startCall(texte);
  };
  window.sceneEnDirect = () => Boolean(state.call?.startedAt && state.call.channel?.readyState === 'open');
  window.sceneParler = (texte) => {
    const call = state.call;
    if (!window.sceneEnDirect()) return false;
    send(call, { type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `[Écrit] ${texte}` }] } });
    send(call, { type: 'response.create' });
    montrer($('#said-user'), texte);
    return true;
  };

  function onEvent(call, data) {
    switch (data.type) {
      case 'input_audio_buffer.speech_started':
        call.userText = '';
        montrer($('#said-user'), '…');
        break;
      case 'conversation.item.input_audio_transcription.delta':
        call.userText = (call.userText || '') + (data.delta || '');
        montrer($('#said-user'), call.userText, false);
        break;
      case 'conversation.item.input_audio_transcription.completed':
        if (data.transcript?.trim()) montrer($('#said-user'), data.transcript.trim());
        break;
      case 'response.created':
        call.aiText = '';
        window.sceneSousTitres?.iaVider();
        break;
      case 'response.output_audio_transcript.done':
      case 'response.audio_transcript.done':
        if (data.transcript) call.aiText = data.transcript;
        montrer($('#said-ai'), call.aiText || '', true);
        break;
      case 'response.done':
        if (call.aiText) window.sceneSousTitres?.iaFin();
        break;
      case 'response.output_audio_transcript.delta':
      case 'response.audio_transcript.delta':
        call.aiText = (call.aiText || '') + (data.delta || '');
        montrer($('#said-ai'), call.aiText, false);
        break;
      case 'response.output_item.done':
        if (data.item?.type === 'function_call' && data.item.name === 'consulter_agent') runAgent(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'enregistrer_dans_drive') runDrive(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'consulter_drive') runDriveLire(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'consulter_gmail') runGmail(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'consulter_reseaux') runReseaux(call, data.item.call_id, data.item.arguments, false);
        if (data.item?.type === 'function_call' && data.item.name === 'creer_site_vitrine') runSite(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'regarder_projection') runProjection(call, data.item.call_id, data.item.arguments);
        if (data.item?.type === 'function_call' && data.item.name === 'rapport_pubs') runReseaux(call, data.item.call_id, data.item.arguments, true);
        break;
      case 'response.function_call_arguments.done':
        if (data.name === 'consulter_agent') runAgent(call, data.call_id, data.arguments);
        if (data.name === 'enregistrer_dans_drive') runDrive(call, data.call_id, data.arguments);
        if (data.name === 'consulter_drive') runDriveLire(call, data.call_id, data.arguments);
        if (data.name === 'consulter_gmail') runGmail(call, data.call_id, data.arguments);
        if (data.name === 'consulter_reseaux') runReseaux(call, data.call_id, data.arguments, false);
        if (data.name === 'rapport_pubs') runReseaux(call, data.call_id, data.arguments, true);
        break;
      case 'error':
        console.warn('Mande-IA scène :', data.error?.message || data.error);
        break;
      default:
    }
  }

  function cleanup(call) {
    if (!call) return;
    clearInterval(call.timer);
    cancelAnimationFrame(call.frame);
    try { call.channel?.close(); } catch {}
    try { call.pc?.close(); } catch {}
    call.mic?.getTracks().forEach((track) => track.stop());
    try { call.micMeter?.source.disconnect(); } catch {}
    try { call.aiMeter?.source.disconnect(); } catch {}
    if (call.audio) { call.audio.pause(); call.audio.srcObject = null; }
    if (call.billed) { call.billed = false; if (!navigator.sendBeacon?.('/api/live/end')) fetch('/api/live/end', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {}); }
    call.wakeLock?.release?.().catch(() => {});
    if (state.call === call) state.call = null;
    $('#orb').style.transform = '';
    state.bars.forEach((bar) => { bar.style.transform = ''; });
    $('#orb-label').textContent = 'EN ATTENTE';
    delete document.body.dataset.voice;
    $('#wave-source').textContent = 'en attente';
    paintSpectrum(null, 0); paintWave(null); paintVitals(0, 0, 0);
    $('#call span').textContent = 'Démarrer';
    $('#mute').disabled = true;
    $('#mute').setAttribute('aria-pressed', 'false');
    $('#lang').disabled = false;
    window.sceneNiveau = 0;
    window.sceneNiveauIA = 0;
    setState('idle', 'Prêt');
  }

  function endCall(message) {
    cleanup(state.call);
    if (message) notice(message);
  }

  async function startCall(texte = '') {
    if (state.call) return;
    if (!state.pro) { await loadAccount(); if (!state.pro) return; }
    notice('');
    const call = { muted: false, pending: 0, audio: new Audio(), enAttente: texte };
    call.audio.autoplay = true;
    call.audio.playsInline = true;
    state.call = call;
    audioContext();
    setState('connecting', 'Connexion…');
    $('#orb-label').textContent = 'CONNEXION';
    $('#call span').textContent = 'Raccrocher';
    $('#lang').disabled = true;
    try {
      const response = await fetch('/api/live/session', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ language: $('#lang').value, mode: 'scene' }) });
      const session = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(session.error || 'L’appel n’a pas pu démarrer.');
      if (state.call !== call) return;
      call.billed = true;
      call.maxSeconds = Number(session.maxSeconds) || 900;
      call.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (state.call !== call) { call.mic.getTracks().forEach((track) => track.stop()); return; }
      const pc = new RTCPeerConnection();
      call.pc = pc;
      pc.ontrack = (event) => { call.audio.srcObject = event.streams[0]; call.audio.play().catch(() => {}); call.aiMeter = meter(event.streams[0]); };
      call.mic.getTracks().forEach((track) => pc.addTrack(track, call.mic));
      call.micMeter = meter(call.mic);
      const attente = window.sceneImmersif?.silenceRestant?.() || 0;
      if (attente) {
        call.mic.getAudioTracks().forEach((track) => { track.enabled = false; });
        setTimeout(() => { if (state.call === call && !call.muted) call.mic.getAudioTracks().forEach((track) => { track.enabled = true; }); }, attente);
      }
      const channel = pc.createDataChannel('oai-events');
      call.channel = channel;
      channel.onopen = () => {
        send(call, { type: 'session.update', session: { type: 'realtime', instructions: session.instructions, tools: session.tools || [], tool_choice: 'auto' } });
        if (call.enAttente) {
          const texte = call.enAttente;
          call.enAttente = '';
          send(call, { type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `[Écrit] ${texte}` }] } });
          send(call, { type: 'response.create' });
          montrer($('#said-user'), texte);
        } else if (!window.sceneImmersif?.actif?.()) send(call, { type: 'response.create', response: { instructions: 'Salue le public en une ou deux phrases : présente-toi comme Mande-IA, créé au Mali par le Professeur Issa Minta, et dis que ton équipe d’agents est prête.' } });
      };
      channel.onmessage = (event) => { let data; try { data = JSON.parse(event.data); } catch { return; } onEvent(call, data); };
      pc.onconnectionstatechange = () => { if (state.call === call && pc.connectionState === 'failed') endCall('La connexion a été coupée. Vérifiez le réseau, puis relancez.'); };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const answer = await fetch(session.callsUrl, { method: 'POST', body: offer.sdp, signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${session.clientSecret}`, 'Content-Type': 'application/sdp' } });
      if (!answer.ok) throw new Error(`L’appel n’a pas pu démarrer. (code realtime-${answer.status})`);
      await pc.setRemoteDescription({ type: 'answer', sdp: await answer.text() });
      if (state.call !== call) return;
      call.startedAt = Date.now();
      setState('live', 'En direct');
      $('#mute').disabled = false;
      window.sceneSousTitres?.vider();
      $('#stat-lang').textContent = LANGS[$('#lang').value];
      try { call.wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
      const tick = () => {
        const elapsed = (Date.now() - call.startedAt) / 1000;
        $('#stat-time').textContent = `${clock(elapsed)} / ${clock(call.maxSeconds)}`;
        if (elapsed >= call.maxSeconds) endCall('Durée maximale de l’appel atteinte. Relancez pour continuer.');
      };
      tick();
      call.timer = setInterval(tick, 500);
      animate(call);
    } catch (error) {
      if (state.call !== call) return;
      cleanup(call);
      notice(error.name === 'NotAllowedError' ? 'Autorisez le microphone dans le navigateur, puis relancez.' : error.message);
    }
  }

  function toggleCall() { if (state.call) endCall(); else startCall(); }
  window.sceneBasculerAppel = toggleCall;
  function toggleMute() {
    const call = state.call;
    if (!call?.mic) return;
    call.muted = !call.muted;
    call.mic.getAudioTracks().forEach((track) => { track.enabled = !call.muted; });
    $('#mute').setAttribute('aria-pressed', String(call.muted));
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  const onClick = (action) => (event) => { event.currentTarget.blur(); action(); };
  $('#call').addEventListener('click', onClick(() => toggleCall()));
  $('#mute').addEventListener('click', onClick(toggleMute));
  $('#full').addEventListener('click', onClick(toggleFullscreen));
  $('#lang').addEventListener('change', () => { $('#stat-lang').textContent = LANGS[$('#lang').value]; });
  ['wheel', 'touchstart', 'pointerdown'].forEach((type) => $('#log').addEventListener(type, stopDefile, { passive: true }));
  $('#ask').addEventListener('submit', async (event) => {
    event.preventDefault();
    const field = $('#ask-text');
    const texte = field.value.trim();
    if (!texte) return;
    field.value = '';
    if (window.sceneParler(texte)) return;
    montrer($('#said-user'), texte);
    window.sceneSousTitres?.iaVider();
    const box = window.sceneProjection;
    box.chat(texte);
    try {
      const reponse = await box.demander(texte, { titre: 'Mande-IA' });
      montrer($('#said-ai'), reponse);
    } catch (error) { notice(error.message); }
  });
  document.addEventListener('keydown', (event) => {
    if (event.target.closest('select, input, textarea') || event.repeat) return;
    if (event.code === 'Space') { event.preventDefault(); toggleCall(); }
    else if (event.key === 'm' || event.key === 'M') toggleMute();
    else if (event.key === 'f' || event.key === 'F') toggleFullscreen();
  });
  window.addEventListener('pagehide', () => cleanup(state.call));

  setState('idle', 'Prêt');
  drawStrands();
  drawSpectrum();
  drawBars();
  paintWave(null);
  tickClock();
  setInterval(tickClock, 1000);
  loadServices();
  loadAccount();
  fetch('/api/scene/journal', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((data) => afficherBilan(data?.bilan)).catch(() => {});
  fetch('/api/scene/agents').then((r) => r.json()).then((data) => { state.agents = data.agents || []; state.proprietaire = data.proprietaire !== false; drawAgents(state.agents); document.dispatchEvent(new CustomEvent('scene:agents', { detail: state.agents })); if (data.proprietaire === false) document.dispatchEvent(new CustomEvent('scene:compte', { detail: { compte: data.compte || '' } })); }).catch(() => notice('Impossible de charger les agents. Rechargez la page.'));
})();
