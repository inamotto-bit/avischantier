/* AvisChantier - site : liens d'achat, contact, simulation ROI. Aucune dépendance. */
(function () {
  'use strict';
  var C = window.AC_CONFIG || {};

  // Boutons d'achat : lien Stripe si configuré, sinon essai dans l'application.
  document.querySelectorAll('[data-buy]').forEach(function (a) {
    var url = a.getAttribute('data-buy') === 'annuel' ? C.stripeAnnuel : C.stripeMensuel;
    // Sans lien Stripe, on garde le href par défaut (app.html) pour l'essai.
    if (url) { a.setAttribute('href', url); a.setAttribute('rel', 'noopener'); }
  });

  // Contact : masqué tant que l'e-mail n'est pas renseigné.
  document.querySelectorAll('[data-contact]').forEach(function (el) {
    if (!C.contactEmail) { el.hidden = true; return; }
    el.hidden = false;
    var a = el.querySelector('a') || el;
    if (a.tagName === 'A') { a.setAttribute('href', 'mailto:' + C.contactEmail); a.textContent = C.contactEmail; }
  });

  // Portail de gestion d'abonnement : affiché seulement s'il existe.
  document.querySelectorAll('[data-portal]').forEach(function (el) {
    if (!C.stripePortail) { el.hidden = true; return; }
    el.hidden = false;
    var a = el.querySelector('a');
    if (a) { a.setAttribute('href', C.stripePortail); a.setAttribute('rel', 'noopener'); }
  });

  // Simulation ROI.
  var form = document.getElementById('roi');
  if (form) {
    var fmt = function (n) { return Math.round(n).toLocaleString('fr-FR') + ' €'; };
    var cout = (C.prixMensuelHT || 49) * 12;
    var out = document.getElementById('roi-out');
    var calc = function () {
      var panier = Math.max(0, parseFloat(document.getElementById('roi-panier').value) || 0);
      var n = Math.max(0, parseFloat(document.getElementById('roi-n').value) || 0);
      var marge = Math.min(100, Math.max(0, parseFloat(document.getElementById('roi-marge').value) || 0));
      var ca = panier * n;
      var gain = ca * marge / 100 - cout;
      var seuil = (marge > 0) ? cout / (marge / 100) : 0;
      document.getElementById('roi-ca').textContent = fmt(ca);
      document.getElementById('roi-cout').textContent = fmt(cout);
      document.getElementById('roi-gain').textContent = (gain >= 0 ? '+' : '−') + fmt(Math.abs(gain)).replace('-', '');
      document.getElementById('roi-seuil').textContent = marge > 0 ? fmt(seuil) : 'non calculable';
    };
    form.addEventListener('input', calc);
    form.addEventListener('submit', function (e) { e.preventDefault(); calc(); });
    calc();
  }
})();
