(() => {
  const MOTS = /\S+\s*/g;

  function creer(element, options = {}) {
    const initial = element.textContent.trim();
    const flux = document.createElement('span');
    flux.className = 'flux';
    element.replaceChildren(flux);
    const ligne = { element, flux, texte: '', mots: [], montres: 0, fin: false, reste: 0, options };

    ligne.vider = () => {
      ligne.texte = '';
      ligne.mots = [];
      ligne.montres = 0;
      ligne.fin = false;
      ligne.reste = 0;
      flux.replaceChildren();
      flux.style.transition = 'none';
      flux.style.transform = 'translateY(0)';
      element.classList.remove('is-long', 'is-typing');
    };

    ligne.ecrire = (texte, fin = false) => {
      const propre = String(texte || '').slice(-4000);
      if (!propre.startsWith(ligne.texte.slice(0, Math.min(ligne.texte.length, 40))) || propre.length < ligne.texte.length) ligne.vider();
      ligne.texte = propre;
      ligne.fin = fin || ligne.fin;
      const tous = propre.match(MOTS) || [];
      const complets = ligne.fin || /\s$/.test(propre) ? tous : tous.slice(0, -1);
      ligne.mots = complets;
      if (options.instantane) { while (ligne.montres < ligne.mots.length) ajouter(ligne, false); placer(ligne); }
      element.classList.toggle('is-typing', !options.instantane && ligne.montres < ligne.mots.length);
    };

    ligne.terminer = () => { ligne.fin = true; ligne.ecrire(ligne.texte, true); };
    if (initial) { ligne.ecrire(initial, true); while (ligne.montres < ligne.mots.length) ajouter(ligne, false); }
    return ligne;
  }

  function ajouter(ligne, briller) {
    const mot = ligne.mots[ligne.montres];
    ligne.montres += 1;
    const span = document.createElement('span');
    span.className = briller ? 'w is-new' : 'w';
    span.textContent = mot;
    ligne.flux.append(span);
    if (ligne.flux.childElementCount > 420) {
      const avant = ligne.flux.offsetHeight;
      for (let i = 0; i < 120; i += 1) ligne.flux.firstElementChild?.remove();
      ligne.decalage = Math.max(0, (ligne.decalage || 0) - (avant - ligne.flux.offsetHeight));
      ligne.flux.style.transition = 'none';
      ligne.flux.style.transform = `translateY(${-ligne.decalage}px)`;
    }
  }

  function placer(ligne) {
    const depasse = Math.max(0, ligne.flux.offsetHeight - ligne.element.clientHeight);
    ligne.element.classList.toggle('is-long', depasse > 2);
    if (Math.abs(depasse - (ligne.decalage || 0)) < 1) return;
    ligne.decalage = depasse;
    requestAnimationFrame(() => {
      ligne.flux.style.transition = '';
      ligne.flux.style.transform = `translateY(${-depasse}px)`;
    });
  }

  const ia = creer(document.getElementById('said-ai'));
  const utilisateur = creer(document.getElementById('said-user'), { instantane: true });
  let silenceDepuis = 0;
  let avant = performance.now();

  function rythme() {
    const enDirect = typeof window.sceneEnDirect === 'function' && window.sceneEnDirect();
    const parle = document.body.dataset.voice === 'ai';
    const attente = ia.mots.length - ia.montres;
    if (!enDirect) return 16;
    if (parle) { silenceDepuis = 0; return 2.9 + Math.max(0, attente - 60) * 0.05; }
    if (!silenceDepuis) silenceDepuis = performance.now();
    const silence = performance.now() - silenceDepuis;
    if (ia.fin && silence > 900) return 18;
    return silence > 2500 ? 6 : 1.6;
  }

  function boucle(maintenant) {
    const dt = Math.min(0.25, (maintenant - avant) / 1000);
    avant = maintenant;
    if (ia.montres < ia.mots.length) {
      ia.reste += dt * rythme();
      let ajout = false;
      while (ia.reste >= 1 && ia.montres < ia.mots.length) { ia.reste -= 1; ajouter(ia, true); ajout = true; }
      if (ajout) placer(ia);
      if (ia.montres >= ia.mots.length) { ia.reste = 0; ia.element.classList.remove('is-typing'); }
    } else {
      ia.reste = 0;
    }
    requestAnimationFrame(boucle);
  }
  requestAnimationFrame(boucle);

  window.addEventListener('resize', () => { placer(ia); placer(utilisateur); });

  window.sceneSousTitres = {
    ia: (texte, fin) => ia.ecrire(texte, fin),
    iaFin: () => ia.terminer(),
    iaVider: () => ia.vider(),
    utilisateur: (texte, fin = true) => utilisateur.ecrire(texte, fin),
    vider: () => { ia.vider(); utilisateur.vider(); },
    test: (texte) => { ia.vider(); ia.ecrire(texte, true); }
  };
})();
