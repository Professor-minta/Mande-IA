(() => {
  const $ = (selector) => document.querySelector(selector);
  const MAX_UPLOAD = 9.5 * 1024 * 1024;
  const MAX_TEXTE = 400 * 1024;
  const TEXTE = /\.(txt|md|markdown|csv|tsv|json|js|mjs|cjs|ts|tsx|jsx|py|php|html?|css|scss|sql|sh|bash|yml|yaml|xml|ini|conf|log|java|kt|c|h|cpp|cs|go|rs|rb|dart|swift|vue|svelte|ipynb)$/i;
  const SECRET = /^\.|^(id_rsa|id_ed25519)|\.(pem|key|p12|pfx|kdbx)$|^(credentials|secrets?)\.(json|ya?ml|txt)$/i;
  const IGNORE = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', '.next', 'dist', 'build']);

  const state = { courant: null, handles: [], arbre: null, chemin: [], camera: null, analyse: null };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const taille = (n) => n < 1024 ? `${n} o` : n < 1048576 ? `${Math.round(n / 1024)} Ko` : `${(n / 1048576).toFixed(1).replace('.', ',')} Mo`;
  const genre = (nom, type = '') => {
    if (/^image\//.test(type) || /\.(jpe?g|png|webp|gif|bmp|svg|avif)$/i.test(nom)) return 'image';
    if (/^video\//.test(type) || /\.(mp4|webm|mov|m4v|mkv|ogv)$/i.test(nom)) return 'video';
    if (/^audio\//.test(type) || /\.(mp3|wav|ogg|m4a|aac|opus|flac)$/i.test(nom)) return 'audio';
    if (type === 'application/pdf' || /\.pdf$/i.test(nom)) return 'pdf';
    if (/^text\//.test(type) || TEXTE.test(nom)) return 'texte';
    return 'autre';
  };
  const ICONES = { dossier: '▸', image: '◧', video: '▶', audio: '♪', pdf: '▤', texte: '‹›', autre: '·' };

  function urlObjet(blob) {
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = blob ? URL.createObjectURL(blob) : null;
    return state.url;
  }

  function arreterCamera() {
    state.camera?.getTracks().forEach((t) => t.stop());
    state.camera = null;
  }

  function ouvrirCadre(titre, sousTitre, kind) {
    arreterCamera();
    state.analyse?.abort();
    state.analyse = null;
    const cadre = $('#projection');
    cadre.hidden = false;
    cadre.dataset.kind = kind;
    document.body.classList.add('is-projecting');
    $('#proj-title').textContent = titre;
    $('#proj-sub').textContent = sousTitre || '';
    $('#proj-body').replaceChildren();
    $('#proj-answer').hidden = true;
    $('#proj-answer-text').textContent = '';
    $('#proj-analyse').disabled = !['image', 'video', 'pdf', 'texte', 'camera', 'code', 'site'].includes(kind);
    return $('#proj-body');
  }

  function fermer() {
    arreterCamera();
    state.analyse?.abort();
    urlObjet(null);
    state.courant = null;
    $('#projection').hidden = true;
    document.body.classList.remove('is-projecting');
    $('#proj-body').replaceChildren();
    document.querySelectorAll('.fx-item.is-open').forEach((el) => el.classList.remove('is-open'));
  }

  async function ouvrirFichier(fichier, chemin) {
    const kind = genre(fichier.name, fichier.type);
    const body = ouvrirCadre(fichier.name, `${chemin || 'Fichier local'} · ${taille(fichier.size)}`, kind);
    state.courant = { kind, fichier, nom: fichier.name, chemin };
    if (kind === 'image') {
      const img = document.createElement('img');
      img.src = urlObjet(fichier);
      img.alt = fichier.name;
      body.append(img);
    } else if (kind === 'video' || kind === 'audio') {
      const media = document.createElement(kind);
      media.src = urlObjet(fichier);
      media.controls = true;
      media.playsInline = true;
      media.autoplay = true;
      body.append(media);
      state.courant.media = media;
    } else if (kind === 'pdf') {
      const frame = document.createElement('iframe');
      frame.src = urlObjet(fichier);
      frame.title = fichier.name;
      body.append(frame);
    } else if (kind === 'texte') {
      if (fichier.size > MAX_TEXTE) { body.append(message('Ce fichier texte est trop grand pour être projeté (400 Ko au plus).')); return; }
      const contenu = await fichier.text();
      state.courant.texte = contenu;
      body.append(blocCode(contenu, fichier.name.split('.').pop()));
    } else {
      body.append(message('Ce type de fichier ne peut pas être affiché ici. Ouvrez une photo, une vidéo, un PDF ou un fichier texte.'));
    }
  }

  function message(texte) {
    const p = document.createElement('p');
    p.className = 'proj-msg';
    p.textContent = texte;
    return p;
  }

  function lignesHtml(code) {
    return code.replace(/\r\n/g, '\n').split('\n').map((l, i) => `<span class="ln">${i + 1}</span>${esc(l) || ' '}`).join('\n');
  }

  function blocCode(code, langage) {
    const pre = document.createElement('pre');
    pre.className = 'proj-code';
    pre.dataset.lang = langage || '';
    pre.innerHTML = lignesHtml(code);
    return pre;
  }

  function code(titre, contenu, langage) {
    const body = ouvrirCadre(titre, `Code ${langage || ''}`.trim(), 'code');
    const courant = { kind: 'code', nom: titre, texte: contenu };
    state.courant = courant;
    const pre = blocCode('', langage);
    body.append(pre);
    const lignes = contenu.split('\n');
    let i = 0;
    const tape = () => {
      if (state.courant !== courant) return;
      i += 1;
      pre.innerHTML = lignesHtml(lignes.slice(0, i).join('\n'));
      pre.scrollTop = pre.scrollHeight;
      if (i < lignes.length) setTimeout(tape, 45);
    };
    tape();
  }

  async function camera() {
    const body = ouvrirCadre('Caméra en direct', 'Montrez un objet, un document ou un écran', 'camera');
    try {
      const flux = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 } } });
      if ($('#projection').dataset.kind !== 'camera') { flux.getTracks().forEach((t) => t.stop()); return; }
      state.camera = flux;
      const video = document.createElement('video');
      video.srcObject = flux;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      body.append(video);
      state.courant = { kind: 'camera', nom: 'Caméra', media: video };
    } catch {
      body.append(message('La caméra n’est pas disponible. Autorisez-la dans le navigateur.'));
    }
  }

  function chantier(titre) {
    const body = ouvrirCadre(titre, 'Le créateur de sites de Mande-IA écrit le site en direct', 'chantier');
    state.courant = { kind: 'chantier', nom: titre };
    body.innerHTML = '<div class="chantier"><div class="chantier-ring"></div><p class="chantier-num"><b id="proj-chars">0</b> caractères de code écrits</p><p class="chantier-steps"><span>Textes</span><span>Mise en page</span><span>Version téléphone</span><span>Publication</span></p></div>';
  }
  function progression(chars) {
    const el = $('#proj-chars');
    if (el) el.textContent = chars.toLocaleString('fr-FR');
    const etapes = document.querySelectorAll('.chantier-steps span');
    const n = chars > 9000 ? 3 : chars > 5000 ? 2 : chars > 1500 ? 1 : 0;
    etapes.forEach((s, i) => s.classList.toggle('is-on', i <= n));
  }

  function site(info, html) {
    const body = ouvrirCadre(info.title || 'Site vitrine', info.url, 'site');
    state.courant = { kind: 'site', nom: info.title, url: info.url };
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.title = info.title || 'Site';
    frame.srcdoc = html;
    body.append(frame);
  }

  function donnees(stats, texte) {
    const body = ouvrirCadre('Data-Collections · données en bambara', 'data.mintaservices.com', 'donnees');
    state.courant = { kind: 'donnees', nom: 'Données', texte };
    const s = stats || {};
    const minutes = Number(s.minutesValidees) || 0;
    const paliers = [[10 * 60, 'Démonstration'], [100 * 60, 'Prototype'], [1000 * 60, 'Usage quotidien']];
    const carte = (val, lib) => `<div class="dn-card"><b data-to="${Number(val) || 0}">0</b><span>${lib}</span></div>`;
    body.innerHTML = `<div class="donnees">
      ${stats ? `<div class="dn-grid">${carte(s.voix, 'voix enregistrées')}${carte(s.phrases, 'phrases écrites')}${carte(s.validees, 'contributions validées')}${carte(s.contributeurs, 'contributeurs')}</div>` : '<p class="proj-msg">Les chiffres en direct de data.mintaservices.com ne sont pas disponibles.</p>'}
      <div class="dn-road">${paliers.map(([m, lib]) => `<div class="dn-step${minutes >= m ? ' is-on' : ''}"><i style="--p:${Math.min(100, (minutes / m) * 100).toFixed(1)}%"></i><span>${lib}</span><small>${m / 60} h de voix validée</small></div>`).join('')}</div>
      <p class="dn-flow"><span>Voix et textes</span><span>Validation</span><span>Jeu de données</span><span>Entraînement</span><span>Mande-IA parle bambara</span></p>
      ${texte ? `<p class="dn-quote">${esc(texte)}</p>` : ''}
    </div>`;
    body.querySelectorAll('[data-to]').forEach((el) => {
      const fin = Number(el.dataset.to);
      const debut = performance.now();
      const pas = (t) => { const k = Math.min(1, (t - debut) / 1400); el.textContent = Math.round(fin * (1 - (1 - k) ** 3)).toLocaleString('fr-FR'); if (k < 1) requestAnimationFrame(pas); };
      requestAnimationFrame(pas);
    });
  }

  function chat(question) {
    const body = ouvrirCadre('Mande-IA · chat', 'Réponse écrite en direct, mot à mot', 'chat');
    state.courant = { kind: 'chat', nom: 'Chat' };
    const bulle = document.createElement('p');
    bulle.className = 'proj-question';
    bulle.textContent = question;
    body.append(bulle);
  }

  function zoneReponse(titre) {
    $('#proj-answer').hidden = false;
    $('#proj-answer-who').textContent = titre;
    const el = $('#proj-answer-text');
    el.textContent = '';
    el.classList.add('is-typing');
    return {
      ajouter(t) { el.textContent += t; el.scrollTop = el.scrollHeight; },
      fin() { el.classList.remove('is-typing'); },
      erreur(t) { el.classList.remove('is-typing'); el.textContent = t; }
    };
  }

  async function imageReduite(source, largeur, hauteur) {
    const echelle = Math.min(1, 1600 / Math.max(largeur, hauteur));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(largeur * echelle));
    canvas.height = Math.max(1, Math.round(hauteur * echelle));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  }

  async function fichierPourAnalyse() {
    const c = state.courant;
    if (!c) return null;
    if (c.kind === 'video' || c.kind === 'camera') {
      const v = c.media;
      if (!v?.videoWidth) return null;
      return new File([await imageReduite(v, v.videoWidth, v.videoHeight)], 'image.jpg', { type: 'image/jpeg' });
    }
    if (c.kind === 'image') {
      if (['image/jpeg', 'image/png', 'image/webp'].includes(c.fichier.type) && c.fichier.size <= MAX_UPLOAD) return c.fichier;
      const bitmap = await createImageBitmap(c.fichier).catch(() => null);
      if (!bitmap) return null;
      return new File([await imageReduite(bitmap, bitmap.width, bitmap.height)], 'image.jpg', { type: 'image/jpeg' });
    }
    if (c.kind === 'pdf') return c.fichier.size <= MAX_UPLOAD ? new File([c.fichier], c.fichier.name, { type: 'application/pdf' }) : null;
    return null;
  }

  async function demander(question, { fichier, titre, langue } = {}) {
    state.analyse?.abort();
    const controller = new AbortController();
    state.analyse = controller;
    const zone = zoneReponse(titre || 'Mande-IA');
    const form = new FormData();
    form.append('messages', JSON.stringify([{ role: 'user', content: question.slice(0, 7800) }]));
    form.append('language', langue || $('#lang')?.value || 'auto');
    if (fichier) form.append('file', fichier);
    let texte = '';
    try {
      const response = await fetch('/api/ai/stream', { method: 'POST', credentials: 'same-origin', body: form, signal: controller.signal });
      if (!response.ok || !response.body) { const data = await response.json().catch(() => ({})); throw new Error(data.error || 'Mande-IA ne répond pas pour le moment.'); }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let i;
        while ((i = buffer.indexOf('\n\n')) !== -1) {
          const bloc = buffer.slice(0, i);
          buffer = buffer.slice(i + 2);
          const ligne = bloc.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
          if (!ligne) continue;
          let ev; try { ev = JSON.parse(ligne); } catch { continue; }
          if (ev.type === 'delta') { texte += ev.text; zone.ajouter(ev.text); }
          else if (ev.type === 'error') throw new Error(ev.error);
        }
      }
      zone.fin();
      return texte.trim();
    } catch (error) {
      if (error.name === 'AbortError') return texte.trim();
      zone.erreur(error.message);
      throw error;
    } finally {
      if (state.analyse === controller) state.analyse = null;
    }
  }

  async function regarder(question) {
    const c = state.courant;
    const q = String(question || '').trim();
    if (!c) return { projection: 'rien', consigne: 'Rien n’est projeté pour le moment. Propose d’ouvrir un fichier avec l’explorateur, ou d’allumer la caméra.' };
    if (c.kind === 'site') return { projection: 'site vitrine', titre: c.nom, adresse: c.url };
    if (c.kind === 'chat') return { projection: 'réponse du chat', texte: $('#proj-answer-text').textContent.slice(0, 4000) };
    if (c.kind === 'chantier') return { projection: 'site en cours de création' };
    if (c.kind === 'donnees') return { projection: 'tableau des données de data.mintaservices.com', resume: c.texte };
    if (c.kind === 'audio') return { projection: 'fichier audio', nom: c.nom, consigne: 'Tu ne peux pas écouter ce fichier : dis-le simplement.' };
    if (c.kind === 'texte' || c.kind === 'code') {
      const texte = (c.texte || '').slice(0, 12000);
      return { projection: c.kind === 'code' ? 'code de l’agent Développeur' : 'fichier texte', nom: c.nom, contenu: texte, coupe: (c.texte || '').length > 12000, consigne: 'N’en lis pas le code ligne à ligne : explique ce qu’il fait.' };
    }
    const fichier = await fichierPourAnalyse();
    if (!fichier) return { projection: c.kind, nom: c.nom, consigne: c.kind === 'pdf' ? 'Ce PDF dépasse 10 Mo : il ne peut pas être analysé.' : 'Impossible de capturer l’image : dis-le simplement.' };
    const analyse = await demander(q ? `Regarde ce fichier projeté devant un public (${c.nom}) et réponds en 120 mots au plus : ${q}` : `Décris et explique en 120 mots au plus ce que montre ce fichier projeté devant un public (${c.nom}).`, { fichier, titre: 'Mande-IA regarde' });
    return { projection: c.kind, nom: c.nom, analyse };
  }

  async function analyserBouton() {
    const c = state.courant;
    if (!c) return;
    if (window.sceneEnDirect?.()) { window.sceneParler('Regarde ce qui est projeté à l’écran et explique-le au public.'); return; }
    try {
      if (c.kind === 'texte' || c.kind === 'code') await demander(`Explique simplement à de jeunes développeurs ce que contient ce fichier « ${c.nom} », en 150 mots au plus :\n\n${(c.texte || '').slice(0, 6500)}`, { titre: 'Mande-IA explique' });
      else if (c.kind === 'site') await demander(`Explique en 100 mots comment Mande-IA vient de créer le site vitrine « ${c.nom} » (${c.url}) et comment le client peut le modifier.`, { titre: 'Mande-IA explique' });
      else await regarder('');
    } catch {}
  }

  function rendreListe(entrees, profondeur) {
    const liste = $('#fx-list');
    liste.replaceChildren();
    if (profondeur > 0) {
      const li = document.createElement('li');
      li.innerHTML = '<button type="button" class="fx-item fx-up"><i>↰</i><span>Dossier parent</span></button>';
      li.firstChild.addEventListener('click', remonter);
      liste.append(li);
    }
    if (!entrees.length) { const li = document.createElement('li'); li.className = 'fx-empty'; li.textContent = 'Dossier vide.'; liste.append(li); }
    entrees.forEach((e) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      const k = e.dossier ? 'dossier' : genre(e.nom);
      b.className = `fx-item fx-${k}`;
      b.innerHTML = `<i>${ICONES[k]}</i><span>${esc(e.nom)}</span>${e.taille != null ? `<small>${taille(e.taille)}</small>` : ''}`;
      b.addEventListener('click', () => ouvrirEntree(e, b));
      li.append(b);
      liste.append(li);
    });
    $('#fx-path').textContent = state.chemin.join(' / ') || '–';
  }

  const trier = (a, b) => (b.dossier - a.dossier) || a.nom.localeCompare(b.nom, 'fr', { numeric: true });
  const visible = (nom) => !SECRET.test(nom) && !IGNORE.has(nom);

  async function lireHandle(handle) {
    const entrees = [];
    for await (const [nom, h] of handle.entries()) {
      if (!visible(nom)) continue;
      entrees.push({ nom, handle: h, dossier: h.kind === 'directory' });
      if (entrees.length >= 400) break;
    }
    return entrees.sort(trier);
  }

  async function afficherHandle() {
    const h = state.handles[state.handles.length - 1];
    try { rendreListe(await lireHandle(h), state.handles.length - 1); }
    catch { rendreListe([], state.handles.length - 1); }
  }

  function afficherArbre() {
    let noeud = state.arbre;
    for (const nom of state.chemin.slice(1)) noeud = noeud.enfants.get(nom);
    const entrees = [...noeud.enfants.values()].map((n) => ({ nom: n.nom, dossier: !n.fichier, fichier: n.fichier, taille: n.fichier?.size })).sort(trier);
    rendreListe(entrees, state.chemin.length - 1);
  }

  async function ouvrirEntree(e, bouton) {
    if (e.dossier) {
      state.chemin.push(e.nom);
      if (e.handle) { state.handles.push(e.handle); await afficherHandle(); } else afficherArbre();
      return;
    }
    document.querySelectorAll('.fx-item.is-open').forEach((el) => el.classList.remove('is-open'));
    bouton.classList.add('is-open');
    const fichier = e.fichier || await e.handle.getFile();
    ouvrirFichier(fichier, [...state.chemin, e.nom].join(' / '));
  }

  async function remonter() {
    if (state.chemin.length <= 1) return;
    state.chemin.pop();
    if (state.handles.length) { state.handles.pop(); await afficherHandle(); } else afficherArbre();
  }

  async function choisirDossier() {
    if (window.showDirectoryPicker) {
      try {
        const h = await window.showDirectoryPicker({ id: 'mande-ia-scene', mode: 'read' });
        state.handles = [h];
        state.arbre = null;
        state.chemin = [h.name];
        $('#fx').classList.add('has-folder');
        await afficherHandle();
      } catch {}
      return;
    }
    $('#fx-input-dir').click();
  }

  function depuisListe(fichiers, nomRacine) {
    const racine = { nom: nomRacine, enfants: new Map() };
    for (const f of fichiers) {
      const parts = (f.webkitRelativePath || f.name).split('/');
      if (parts.some((p) => !visible(p))) continue;
      let n = racine;
      const debut = f.webkitRelativePath ? 1 : 0;
      for (let i = debut; i < parts.length - 1; i += 1) {
        if (!n.enfants.has(parts[i])) n.enfants.set(parts[i], { nom: parts[i], enfants: new Map() });
        n = n.enfants.get(parts[i]);
      }
      n.enfants.set(parts[parts.length - 1], { nom: parts[parts.length - 1], fichier: f });
    }
    state.handles = [];
    state.arbre = racine;
    state.chemin = [nomRacine];
    $('#fx').classList.add('has-folder');
    afficherArbre();
  }

  $('#fx-open').addEventListener('click', choisirDossier);
  $('#fx-files').addEventListener('click', () => $('#fx-input-files').click());
  $('#fx-cam').addEventListener('click', camera);
  $('#fx-input-dir').addEventListener('change', (ev) => { const f = [...ev.target.files]; if (f.length) depuisListe(f, (f[0].webkitRelativePath || '').split('/')[0] || 'Dossier'); ev.target.value = ''; });
  $('#fx-input-files').addEventListener('change', (ev) => { const f = [...ev.target.files]; if (f.length === 1) ouvrirFichier(f[0], 'Fichier choisi'); if (f.length) depuisListe(f, 'Fichiers choisis'); ev.target.value = ''; });
  $('#proj-close').addEventListener('click', fermer);
  $('#proj-analyse').addEventListener('click', analyserBouton);
  const scene = $('.stage');
  scene.addEventListener('dragover', (ev) => { ev.preventDefault(); scene.classList.add('is-drop'); });
  scene.addEventListener('dragleave', () => scene.classList.remove('is-drop'));
  scene.addEventListener('drop', (ev) => { ev.preventDefault(); scene.classList.remove('is-drop'); const f = ev.dataTransfer.files?.[0]; if (f) ouvrirFichier(f, 'Glissé sur la scène'); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !$('#projection').hidden) fermer(); });

  window.sceneProjection = { chat, ouvrirFichier, code, camera, chantier, progression, site, donnees, regarder, demander, fermer, zoneReponse };
})();
