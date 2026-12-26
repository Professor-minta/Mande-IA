(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const COTE = 240;
  const CLIN = 4;
  const PARTAGE = 132;
  const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const feuilles = new Map();
  const tetes = new Map();
  const agents = new Map();
  let raf = 0;
  let avant = 0;

  const adresse = (id) => `/assets/scene/tetes/${id}.webp?v=1`;

  function feuille(id) {
    if (!feuilles.has(id)) {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => { image.prete = true; tetes.get(id)?.forEach((t) => { t.vue = ''; }); lancer(); };
      image.src = adresse(id);
      feuilles.set(id, image);
    }
    return feuilles.get(id);
  }

  function etat(id) {
    if (!agents.has(id)) agents.set(id, { bouche: 0, clin: performance.now() + 1200 + Math.random() * 5000 });
    return agents.get(id);
  }

  function inscrire(id, tete) {
    if (!tetes.has(id)) tetes.set(id, new Set());
    tetes.get(id).add(tete);
    lancer();
    return tete;
  }

  function creer(id, nom = '') {
    const toile = document.createElement('canvas');
    toile.className = 'tete';
    toile.width = COTE;
    toile.height = COTE;
    toile.setAttribute('role', 'img');
    toile.setAttribute('aria-label', nom ? `Visage de l’agent ${nom}` : 'Visage de l’agent');
    feuille(id);
    inscrire(id, { element: toile, c: toile.getContext('2d'), vue: '' });
    return toile;
  }

  function creerSvg(id, cx, cy, rayon) {
    const cadre = document.createElementNS(SVG, 'svg');
    const decoupe = document.createElementNS(SVG, 'clipPath');
    const rond = document.createElementNS(SVG, 'circle');
    const image = document.createElementNS(SVG, 'image');
    const attributs = (el, valeurs) => Object.entries(valeurs).forEach(([cle, valeur]) => el.setAttribute(cle, valeur));
    attributs(cadre, { x: cx - rayon, y: cy - rayon, width: rayon * 2, height: rayon * 2, viewBox: `0 0 ${COTE} ${COTE}`, class: 'tete-svg' });
    attributs(decoupe, { id: `tete-rond-${id}` });
    attributs(rond, { cx: COTE / 2, cy: COTE / 2, r: COTE / 2 });
    attributs(image, { href: adresse(id), width: COTE * 5, height: COTE, x: 0, y: 0 });
    const groupe = document.createElementNS(SVG, 'g');
    groupe.setAttribute('clip-path', `url(#tete-rond-${id})`);
    decoupe.append(rond);
    groupe.append(image);
    cadre.append(decoupe, groupe);
    inscrire(id, { element: cadre, image, vue: '' });
    return cadre;
  }

  function peindre(tete, source, bouche, clin, angle) {
    const vue = `${bouche}|${clin}|${angle}`;
    if (tete.vue === vue) return;
    if (tete.image) { tete.vue = vue; tete.image.setAttribute('x', -COTE * (clin && !bouche ? CLIN : bouche)); return; }
    if (!source.prete) return;
    tete.vue = vue;
    const { c } = tete;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (angle) {
      c.translate(COTE / 2, COTE);
      c.rotate(angle);
      c.scale(1.06, 1.06);
      c.translate(-COTE / 2, -COTE);
    }
    c.drawImage(source, bouche * COTE, 0, COTE, COTE, 0, 0, COTE, COTE);
    if (clin) c.drawImage(source, CLIN * COTE, 0, COTE, PARTAGE, 0, 0, COTE, PARTAGE);
  }

  function boucle(temps) {
    raf = requestAnimationFrame(boucle);
    if (temps - avant < 33) return;
    const dt = Math.min(0.1, (temps - avant) / 1000);
    avant = temps;
    const parole = window.sceneParole || {};
    for (const [id, groupe] of tetes) {
      const e = etat(id);
      const parle = parole.id === id;
      const niveau = parle ? Math.min(1, Number(parole.niveau) || 0) : 0;
      e.bouche += (niveau - e.bouche) * Math.min(1, dt * (niveau > e.bouche ? 26 : 16));
      const bouche = e.bouche < 0.07 ? 0 : e.bouche < 0.22 ? 1 : e.bouche < 0.45 ? 2 : 3;
      if (temps > e.clin + 130) e.clin = temps + 2200 + Math.random() * 4200;
      const clin = !calme && temps > e.clin;
      const angle = parle && !calme ? Math.round(Math.sin(temps / 640) * 14) / 1000 : 0;
      for (const tete of groupe) {
        if (tete.element.isConnected) { tete.montee = true; peindre(tete, feuille(id), bouche, clin, angle); }
        else if (tete.montee) groupe.delete(tete);
      }
    }
  }
  function lancer() { if (!raf && !document.hidden) raf = requestAnimationFrame(boucle); }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else lancer(); });

  window.sceneTetes = { creer, creerSvg };
})();
