(async () => {
  let offers;
  try { offers = await fetch('/api/paiement/offres').then((r) => r.json()); } catch { return; }
  const fcfa = (n) => `${Number(n).toLocaleString('fr-FR').replace(/ | /g, ' ')} FCFA`;
  const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
  if (offers?.plans?.length) {
    document.getElementById('plans').replaceChildren(...offers.plans.map((plan) => el('div', { className: 'box plan' },
      el('span', {}, el('strong', { textContent: plan.label }), el('br'), el('span', { className: 'muted', textContent: `${plan.days} jours · ${plan.minutes >= 60 ? `${plan.minutes / 60} h` : `${plan.minutes} min`} d’appel` })),
      el('span', { className: 'price', textContent: fcfa(plan.price) }))));
  }
  if (offers?.mode !== 'manuel' || !offers.manuel?.moyens?.length) return;
  document.getElementById('numeros').replaceChildren(
    el('p', { textContent: `Au nom de ${offers.manuel.nom} :` }),
    ...offers.manuel.moyens.map((m) => el('div', { className: 'box' }, el('p', { className: 'muted', textContent: m.nom }),
      /^https:\/\//i.test(m.valeur) ? el('a', { href: m.valeur, target: '_blank', rel: 'noopener', textContent: 'Ouvrir le lien de paiement Wave' }) : el('p', { className: 'numero', textContent: m.valeur }))));
})();
