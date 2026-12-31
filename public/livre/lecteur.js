const $ = (id) => document.getElementById(id);
const PAGE_VENTE = $('retour').href;
const URL_PDF = '/api/livre/pdf';
const ZOOM_MIN = 0.6;
const ZOOM_MAX = 3;
const PIXELS_MAX = 5e6;

const lire = (cle) => { try { return localStorage.getItem(cle); } catch { return null; } };
const garder = (cle, valeur) => { try { localStorage.setItem(cle, valeur); } catch {} };

function message(texte, lien, href) {
  const p = $('message') || Object.assign(document.createElement('p'), { id: 'message', className: 'message' });
  p.replaceChildren(texte);
  if (lien) p.append(' ', Object.assign(document.createElement('a'), { textContent: lien, href }));
  $('pages').replaceChildren(p);
}

async function ouvrir() {
  let etat;
  try { etat = await (await fetch('/api/livre/etat', { credentials: 'same-origin' })).json(); }
  catch { return message('Connexion impossible. Vérifiez votre internet.', 'Réessayer', location.href); }
  if (etat.etape === 'compte') return message('Connectez-vous avec le compte de votre achat pour lire le livre.', 'Me connecter', `${PAGE_VENTE}#connexion`);
  if (etat.etape !== 'ouvert') return message('Ce livre s’ouvre après le paiement confirmé.', 'Voir le livre', PAGE_VENTE);
  if (!etat.disponible) return message('Le livre n’est pas encore disponible.', 'Revenir', PAGE_VENTE);
  $('telecharger').hidden = false;

  let pdf;
  try {
    const pdfjs = await import('/livre/pdf-6.5.438.min.js');
    pdfjs.GlobalWorkerOptions.workerSrc = '/livre/pdf-worker-6.5.438.min.js';
    pdf = await pdfjs.getDocument({ url: URL_PDF, rangeChunkSize: 131072, disableAutoFetch: true, disableStream: true }).promise;
  } catch (e) {
    console.error(e);
    return message('Ce navigateur ne peut pas afficher le livre. Téléchargez-le pour le lire avec une application PDF.', 'Télécharger le PDF', `${URL_PDF}?telecharger=1`);
  }
  await afficher(pdf);
}

async function afficher(pdf) {
  const conteneur = $('pages');
  const format = (await pdf.getPage(1)).getViewport({ scale: 1 });
  const cadres = Array.from({ length: pdf.numPages }, (_, i) => {
    const cadre = document.createElement('div');
    cadre.className = 'page';
    cadre.setAttribute('role', 'img');
    cadre.setAttribute('aria-label', `Page ${i + 1}`);
    return cadre;
  });
  const dessins = new Map();
  let zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(lire('livre-zoom')) || 1));
  let courante = 1;
  let minuterie;

  const largeur = () => Math.floor(Math.min(document.documentElement.clientWidth - (matchMedia('(max-width: 620px)').matches ? 0 : 24), 860) * zoom);
  function dimensionner() {
    const l = largeur();
    for (const cadre of cadres) { cadre.style.width = `${l}px`; cadre.style.height = `${Math.round(l * format.height / format.width)}px`; }
  }
  function retirer(n) {
    dessins.get(n)?.tache?.cancel();
    dessins.delete(n);
    cadres[n - 1].replaceChildren();
  }
  async function dessiner(n) {
    if (dessins.has(n)) return;
    const dessin = {};
    dessins.set(n, dessin);
    try {
      const page = await pdf.getPage(n);
      if (dessins.get(n) !== dessin) return;
      const base = page.getViewport({ scale: 1 });
      const l = largeur();
      const densite = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(PIXELS_MAX / (l * l * base.height / base.width)));
      const viewport = page.getViewport({ scale: (l * densite) / base.width });
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
      dessin.tache = page.render({ canvas, viewport });
      await dessin.tache.promise;
      if (dessins.get(n) === dessin) cadres[n - 1].replaceChildren(canvas);
    } catch (e) {
      if (dessins.get(n) === dessin) dessins.delete(n);
      if (e?.name !== 'RenderingCancelledException') console.error(e);
    }
  }
  const proches = new IntersectionObserver((entrees) => entrees.forEach((e) => {
    const n = cadres.indexOf(e.target) + 1;
    if (e.isIntersecting) dessiner(n); else retirer(n);
  }), { rootMargin: '100% 0px' });
  const visible = new IntersectionObserver((entrees) => entrees.forEach((e) => {
    if (!e.isIntersecting) return;
    courante = cadres.indexOf(e.target) + 1;
    if (document.activeElement !== $('numero')) $('numero').value = courante;
    garder('livre-page', courante);
  }), { rootMargin: '-45% 0px -54% 0px' });
  const aller = (n) => cadres[Math.min(pdf.numPages, Math.max(1, n)) - 1].scrollIntoView({ block: 'start' });
  function redessiner() {
    const n = courante;
    [...dessins.keys()].forEach(retirer);
    dimensionner();
    aller(n);
    cadres.forEach((c) => { proches.unobserve(c); proches.observe(c); });
    $('moins').disabled = zoom <= ZOOM_MIN; $('plus').disabled = zoom >= ZOOM_MAX;
  }
  const zoomer = (facteur) => { zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * facteur)); garder('livre-zoom', zoom); redessiner(); };

  dimensionner();
  conteneur.replaceChildren(...cadres);
  const depart = Number(lire('livre-page')) || 1;
  $('total').textContent = `sur ${pdf.numPages}`;
  for (const b of ['numero', 'moins', 'plus']) $(b).disabled = false;
  if (depart > 1) aller(depart);
  cadres.forEach((c) => { proches.observe(c); visible.observe(c); });

  $('plus').onclick = () => zoomer(1.25);
  $('moins').onclick = () => zoomer(0.8);
  $('aller').onsubmit = (e) => { e.preventDefault(); $('numero').blur(); aller(parseInt($('numero').value, 10) || courante); };
  let derniereLargeur = document.documentElement.clientWidth;
  addEventListener('resize', () => {
    if (document.documentElement.clientWidth === derniereLargeur) return;
    derniereLargeur = document.documentElement.clientWidth;
    clearTimeout(minuterie); minuterie = setTimeout(redessiner, 200);
  });

  const plan = (await pdf.getOutline()) || [];
  $('chapitres').replaceChildren(...plan.map((c) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: c.title });
    b.onclick = async () => {
      const dest = typeof c.dest === 'string' ? await pdf.getDestination(c.dest) : c.dest;
      $('sommaire').close();
      if (dest) aller((await pdf.getPageIndex(dest[0])) + 1);
    };
    return b;
  }));
  $('ouvrir-sommaire').disabled = !plan.length;
  $('ouvrir-sommaire').onclick = () => $('sommaire').showModal();
  $('fermer').onclick = () => $('sommaire').close();
  $('sommaire').onclick = (e) => { if (e.target === $('sommaire')) $('sommaire').close(); };
}
ouvrir();
