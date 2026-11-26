/* AvisChantier - application (données en localStorage, aucun serveur) */
(function () {
  'use strict';
  var C = window.Core, CFG = window.AC_CONFIG || {}, KEY = 'avischantier.v1';
  var DAY = 86400000, MAXLEN = 300;

  // ---------- Stockage (clé v1 conservée ; le schéma est versionné dans les données) ----------
  var memory = null; // repli si localStorage indisponible
  function load() {
    var raw = null, parsed = null;
    try { raw = localStorage.getItem(KEY); parsed = JSON.parse(raw); } catch (e) { parsed = memory; }
    var d = C.migrate(parsed);
    // Copie de sécurité unique avant la première conversion d'anciennes données
    try {
      if (raw && parsed && parsed.v !== C.SCHEMA && !localStorage.getItem(KEY + '.avant-v2')) localStorage.setItem(KEY + '.avant-v2', raw);
    } catch (e) { /* ignoré */ }
    return d;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { memory = db; }
  }
  var db = load();
  if (!db.trialStart) db.trialStart = Date.now(); // début d'essai au premier lancement
  save(); // persiste aussi la migration de schéma

  var view = db.settings ? 'home' : 'setup';
  var sendCtx = null; // {id, mode:'initial'|'relance'}
  var ob = { step: 1, entreprise: '', artisan: '', metier: '', lien: '', tel: '', running: !db.settings };
  var clientFilter = 'all';
  var replyPrenom = '';

  // ---------- Helpers DOM (jamais d'innerHTML avec des données) ----------
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) {
      if (c == null || c === false) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }
  var SVGNS = 'http://www.w3.org/2000/svg';
  var ICONS = {
    home: [['path', 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z']],
    users: [['circle', null, { cx: 9, cy: 8, r: 3.5 }], ['path', 'M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6'], ['path', 'M16 4.6a3.5 3.5 0 0 1 0 6.8'], ['path', 'M18 14.3c2.2.6 3.5 2.5 3.5 5.7']],
    star: [['path', 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z']],
    msg: [['path', 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z']],
    cog: [['path', 'M4 7h10M18 7h2M4 17h2M10 17h10'], ['circle', null, { cx: 16, cy: 7, r: 2 }], ['circle', null, { cx: 8, cy: 17, r: 2 }]]
  };
  function icon(name) {
    var s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    ICONS[name].forEach(function (p) {
      var e = document.createElementNS(SVGNS, p[0]);
      if (p[1]) e.setAttribute('d', p[1]);
      if (p[2]) Object.keys(p[2]).forEach(function (k) { e.setAttribute(k, p[2][k]); });
      s.appendChild(e);
    });
    return s;
  }
  var uidN = 0;
  function field(label, input, hint) {
    if (!input.id) input.id = 'f' + (++uidN);
    return h('div', { class: 'field' }, [h('label', { for: input.id, text: label }), input, hint ? h('p', { class: 'hint', text: hint }) : null]);
  }
  function toast(msg) {
    var box = document.getElementById('toasts');
    var t = h('div', { class: 'toast', role: 'status', text: msg });
    box.appendChild(t);
    setTimeout(function () { t.remove(); }, 2800);
  }
  function fmt(ts) { return new Date(ts).toLocaleDateString('fr-FR'); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  var ios = C.isIOS(navigator.userAgent, navigator.platform, navigator.maxTouchPoints || 0);
  function plural(n, a, b) { return n + ' ' + (n > 1 ? b : a); }
  function copyText(txt, okMsg) {
    function fallback() {
      var ta = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;left:-9999px;top:0' });
      ta.value = txt; document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      toast(ok ? okMsg : 'Copie impossible : sélectionnez le texte à la main.');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { toast(okMsg); }, fallback);
    } else fallback();
  }
  function safeLien() { return db.settings && C.isHttpsUrl(db.settings.lien) ? db.settings.lien : ''; }
  function access() { return C.accessState(db, Date.now(), CFG.essaiJours || 14); }

  // Bulle de message ; les liens sont mis en forme sans innerHTML
  function bubble(text, out) {
    var b = h('div', { class: 'bubble' + (out ? ' out' : '') });
    String(text).split(/(https?:\/\/\S+)/).forEach(function (part, i) {
      if (!part) return;
      if (i % 2) b.appendChild(h('span', { class: 'lnk', text: part })); else b.appendChild(document.createTextNode(part));
    });
    return b;
  }
  function phone(headTop, headSub, text, out) {
    return h('div', { class: 'phone' }, [
      h('div', { class: 'phone-head' }, [h('b', { text: headTop }), headSub]),
      h('div', { class: 'phone-time', text: 'Aujourd\'hui' }),
      bubble(text, out)
    ]);
  }

  function vars(c, s) {
    s = s || db.settings;
    return { prenom: c.prenom, entreprise: s.entreprise, artisan: s.artisan, lien: s.lien };
  }
  function messageFor(c, mode) {
    var s = db.settings;
    return C.fillTemplate(mode === 'relance' ? s.msgRelance : s.msgInitial, vars(c));
  }
  function findClient(id) { return db.clients.filter(function (c) { return c.id === id; })[0]; }

  // ---------- Rendu principal ----------
  var app = document.getElementById('app');
  var tabs = document.getElementById('tabs');
  var NAV = [['home', 'Accueil', 'home'], ['clients', 'Clients', 'users'], ['avis', 'Avis', 'star'], ['reponses', 'Réponses', 'msg'], ['settings', 'Réglages', 'cog']];

  function go(v, anchor) {
    view = v; sendCtx = null; render();
    if (anchor && document.getElementById(anchor)) document.getElementById(anchor).scrollIntoView(); else window.scrollTo(0, 0);
  }

  function render() {
    app.textContent = ''; tabs.textContent = '';
    if (!db.settings || ob.running) {
      ob.running = true; view = 'setup'; tabs.hidden = true;
      document.getElementById('title').textContent = 'AvisChantier';
      app.appendChild(onboardingView()); return;
    }
    if (view === 'setup') view = 'home';
    document.getElementById('title').textContent = db.settings.entreprise;
    tabs.hidden = false;
    var due = db.clients.filter(function (c) { return C.isDueForReminder(c, Date.now(), 5); }).length;
    NAV.forEach(function (t) {
      var b = h('button', { type: 'button', 'aria-current': view === t[0] ? 'page' : null, onclick: function () { go(t[0]); } }, [icon(t[2]), t[1]]);
      if (t[0] === 'home' && due) { b.appendChild(h('span', { class: 'dot', text: String(due), 'aria-label': due + ' relance(s) à faire' })); }
      tabs.appendChild(b);
    });
    var a = access();
    var banners = h('div');
    if (a.state === 'essai') {
      banners.appendChild(h('div', { class: 'banner' + (a.days <= 3 ? ' urgent' : ''), role: 'note' }, [
        h('span', { text: 'Essai gratuit : ' + plural(a.days, 'jour restant', 'jours restants') }),
        h('button', { type: 'button', text: "S'abonner", onclick: function () { go('settings', 'abonnement'); } })]));
    } else if (a.state === 'expire') {
      banners.appendChild(h('div', { class: 'banner urgent', role: 'note' }, [
        h('span', { text: 'Essai terminé : l\'envoi de nouvelles demandes est suspendu. Vos données restent accessibles.' }),
        h('button', { type: 'button', text: 'Activer', onclick: function () { go('home'); } })]));
    }
    if (C.backupDue(db, Date.now(), 30)) {
      banners.appendChild(h('div', { class: 'banner urgent', role: 'note' }, [
        h('span', { text: 'Exportez une sauvegarde de vos clients (rappel tous les 30 jours).' }),
        h('button', { type: 'button', text: 'Exporter', onclick: exportBackup })]));
    }
    app.appendChild(banners);
    var v = { home: homeView, clients: clientsView, avis: avisView, reponses: reponsesView, settings: settingsView }[view] || homeView;
    app.appendChild(v());
  }

  // ---------- Aides ----------
  function helpLinkBox() {
    return h('details', null, [
      h('summary', { text: "Comment obtenir mon lien d'avis Google ?" }),
      h('div', null, [
        h('p', null, [h('strong', { text: 'Option 1 (la plus simple) : ' }), 'ouvrez votre fiche d\'établissement Google (cherchez le nom de votre entreprise sur Google ou dans Google Maps, connecté avec le compte qui gère la fiche). Touchez « Demander des avis », puis « Copier le lien ». Il ressemble à https://g.page/r/…/review. Collez-le dans le champ ci-dessus.']),
        h('p', null, [h('strong', { text: 'Option 2 : le Place ID. ' }), 'Sur l\'outil officiel de Google ',
          h('a', { href: 'https://developers.google.com/maps/documentation/places/web-service/place-id', target: '_blank', rel: 'noopener noreferrer', text: '(Place ID Finder)' }),
          ', cherchez votre entreprise et copiez le Place ID (il commence par ChIJ). Collez-le : l\'application construit le lien d\'avis pour vous.']),
        h('p', { class: 'muted small', text: 'Utilisez « Tester mon lien » : la page doit afficher votre fiche avec les étoiles à remplir.' })
      ])
    ]);
  }
  function ruleBox() {
    return h('details', null, [
      h('summary', { text: 'Règle Google : pourquoi le même message pour tous' }),
      h('div', null, [
        h('p', { text: "Google interdit de ne demander un avis qu'aux clients satisfaits (« filtrage ») et d'offrir une contrepartie en échange d'un avis. AvisChantier envoie donc le même message à tous vos clients, sans trier. Ne modifiez pas vos messages dans ce sens : cela vous exposerait à la suppression de vos avis, voire à une sanction de votre fiche." })
      ])
    ]);
  }
  function metierSelect(id, value, placeholder) {
    var sel = h('select', { id: id });
    if (placeholder) sel.appendChild(h('option', { value: '', text: placeholder }));
    C.METIERS.forEach(function (m) { sel.appendChild(h('option', { value: m.id, text: m.label })); });
    sel.value = value || '';
    return sel;
  }
  function testLink(raw, errEl) {
    var r = C.buildReviewLink(raw);
    if (r.error) { errEl.textContent = r.error; return null; }
    errEl.textContent = '';
    window.open(r.url, '_blank', 'noopener,noreferrer');
    return r.url;
  }

  // ---------- Onboarding en 3 étapes ----------
  function onboardingView() {
    var wrap = h('div');
    var pct = Math.round(100 * ob.step / 3);
    wrap.appendChild(h('div', { class: 'progress-wrap' }, [
      h('div', { class: 'progress-label' }, [h('span', { text: 'Étape ' + ob.step + ' sur 3' }), h('span', { text: ['Votre entreprise', "Votre lien d'avis", 'Votre message'][ob.step - 1] })]),
      h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': 'Progression de la configuration' }, [h('span', { style: 'width:' + pct + '%' })])
    ]));
    var err = h('p', { class: 'error', role: 'alert' });

    if (ob.step === 1) {
      var ent = h('input', { id: 'f-ent', value: ob.entreprise, autocomplete: 'organization' });
      var art = h('input', { id: 'f-art', value: ob.artisan, autocomplete: 'given-name' });
      var met = metierSelect('f-metier', ob.metier, 'Choisir mon métier');
      wrap.appendChild(h('h1', { class: 'ob-title', text: 'Bienvenue. Trois minutes pour démarrer.' }));
      wrap.appendChild(h('p', { class: 'muted', text: 'Tout reste sur ce téléphone. Votre essai gratuit de ' + (CFG.essaiJours || 14) + ' jours est en cours.' }));
      wrap.appendChild(h('form', { novalidate: true, onsubmit: function (e) {
        e.preventDefault();
        ob.entreprise = ent.value.trim(); ob.artisan = art.value.trim(); ob.metier = met.value;
        if (!ob.entreprise || !ob.artisan) { err.textContent = "Renseignez le nom de l'entreprise et votre prénom."; return; }
        if (!ob.metier) { err.textContent = 'Choisissez votre métier pour obtenir un message adapté.'; return; }
        ob.step = 2; render(); window.scrollTo(0, 0);
      } }, [field("Nom de l'entreprise", ent), field('Votre prénom', art), field('Votre métier', met, 'Il sert à vous proposer un message adapté, modifiable ensuite.'),
        err, h('button', { class: 'btn big', type: 'submit', text: 'Continuer' })]));
    } else if (ob.step === 2) {
      var lien = h('input', { id: 'f-lien', value: ob.lien, inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', placeholder: 'https://g.page/r/…/review ou ChIJ…' });
      wrap.appendChild(h('h1', { class: 'ob-title', text: "Votre lien d'avis Google" }));
      wrap.appendChild(h('p', { class: 'muted', text: "C'est la page où vos clients déposent leur avis. Elle est gratuite et vient de Google." }));
      wrap.appendChild(h('form', { novalidate: true, onsubmit: function (e) {
        e.preventDefault(); ob.lien = lien.value;
        var r = C.buildReviewLink(lien.value);
        if (r.error) { err.textContent = r.error; return; }
        var mod = C.modeleFor(ob.metier, 'chaleureux');
        db.settings = { entreprise: ob.entreprise, artisan: ob.artisan, lien: r.url, metier: ob.metier, style: 'chaleureux', msgInitial: mod.initial, msgRelance: mod.relance };
        save(); ob.step = 3; render(); window.scrollTo(0, 0);
      } }, [field("Lien d'avis Google (ou Place ID)", lien, 'Doit commencer par https://'),
        h('button', { class: 'btn secondary', type: 'button', style: 'margin-bottom:14px', text: 'Tester mon lien', onclick: function () { ob.lien = lien.value; testLink(lien.value, err); } }),
        err,
        h('div', { class: 'row' }, [
          h('button', { class: 'btn secondary', type: 'button', text: 'Retour', onclick: function () { ob.lien = lien.value; ob.step = 1; render(); } }),
          h('button', { class: 'btn', type: 'submit', text: 'Continuer' })])]));
      wrap.appendChild(h('div', { style: 'margin-top:16px' }, [helpLinkBox()]));
    } else {
      // Étape 3 : l'aperçu tel que le client le verra, puis test sur son propre téléphone
      var s = db.settings, sample = { prenom: 'Marie' };
      var tel = h('input', { id: 'f-tel', type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '06 12 34 56 78', value: ob.tel });
      var body = C.fillTemplate(s.msgInitial, vars(sample, s));
      var send = h('a', { class: 'btn cta big', href: '#', 'aria-disabled': 'true', text: 'Envoyer ma première demande à moi-même' });
      function sync() {
        var p = C.normalizePhone(tel.value); ob.tel = tel.value;
        if (p) { send.setAttribute('href', C.smsHref(p, body, ios)); send.removeAttribute('aria-disabled'); }
        else { send.setAttribute('href', '#'); send.setAttribute('aria-disabled', 'true'); }
      }
      send.addEventListener('click', function (e) {
        if (send.getAttribute('aria-disabled')) { e.preventDefault(); err.textContent = 'Saisissez votre propre numéro de mobile pour tester.'; return; }
        err.textContent = ''; toast('Votre application SMS s\'ouvre : appuyez sur Envoyer.');
      });
      tel.addEventListener('input', sync); sync();
      wrap.appendChild(h('h1', { class: 'ob-title', text: 'Voici ce que verra votre client' }));
      wrap.appendChild(phone(s.entreprise, 'Aperçu avec un client nommé Marie', body, false));
      wrap.appendChild(h('p', { class: 'hint', text: 'Le message part de votre numéro, pas d\'un numéro inconnu. Vous pourrez le modifier dans les réglages.' }));
      wrap.appendChild(h('div', { class: 'card', style: 'margin-top:14px' }, [
        h('h2', { text: 'Testez sur votre téléphone' }),
        field('Votre numéro de mobile', tel, 'Le SMS s\'ouvre pré-rempli pour vous l\'envoyer à vous-même.'),
        send, err]));
      wrap.appendChild(h('button', { class: 'btn big', type: 'button', text: 'Terminer et commencer', onclick: function () { ob = { step: 1, entreprise: '', artisan: '', metier: '', lien: '', tel: '', running: false }; go('home'); } }));
    }
    return wrap;
  }

  // ---------- Paywall ----------
  function payBtn(url, label) {
    if (url && C.isHttpsUrl(url)) return h('a', { class: 'btn cta big', href: url, target: '_blank', rel: 'noopener noreferrer', text: label });
    return h('p', { class: 'hint', text: 'Paiement en ligne bientôt disponible.' });
  }
  function payOptions() {
    var p1 = C.isHttpsUrl(CFG.stripeMensuel), p2 = C.isHttpsUrl(CFG.stripeAnnuel);
    var kids = [h('div', { class: 'pay-price' }, [
      h('div', { class: 'card' }, [h('div', { class: 'price' }, [String(CFG.prixMensuelHT || 49) + ' €', h('small', { text: ' HT / mois' })]), h('p', { class: 'muted small', text: 'Facturation mensuelle' }), payBtn(CFG.stripeMensuel, 'Choisir le mensuel')]),
      h('div', { class: 'card' }, [h('div', { class: 'price' }, [String(CFG.prixAnnuelHT || 490) + ' €', h('small', { text: ' HT / an' })]), h('p', { class: 'muted small', text: 'Facturation annuelle' }), payBtn(CFG.stripeAnnuel, "Choisir l'annuel")])
    ])];
    if (!p1 && !p2) {
      var p = h('p', { style: 'margin-top:12px' }, ['Pour vous abonner, contactez-nous']);
      if (CFG.contactEmail) { p.appendChild(document.createTextNode(' : ')); p.appendChild(h('a', { href: 'mailto:' + CFG.contactEmail + '?subject=' + encodeURIComponent('Abonnement AvisChantier'), text: CFG.contactEmail })); }
      p.appendChild(document.createTextNode('.'));
      kids.push(p);
    }
    return h('div', null, kids);
  }
  function paywallCard() {
    return h('div', { class: 'card alert' }, [
      h('h1', { text: 'Activez votre abonnement' }),
      h('p', { text: 'Votre essai gratuit est terminé. Vos clients et vos statistiques restent accessibles et exportables. Pour envoyer de nouvelles demandes, activez l\'abonnement.' }),
      payOptions(), keyForm('f-cle')
    ]);
  }
  function keyForm(id) {
    var key = h('input', { id: id, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'AC-XXXX-XXXX-XXXX' });
    var err = h('p', { class: 'error', role: 'alert' });
    return h('details', { style: 'margin-top:12px' }, [
      h('summary', { text: "J'ai déjà payé — saisir ma clé d'activation" }),
      h('form', { novalidate: true, onsubmit: function (e) { e.preventDefault(); activate(key, err); } }, [
        field("Clé d'activation", key, 'Reçue par email après paiement. Format AC-XXXX-XXXX-XXXX.'), err,
        h('button', { class: 'btn', type: 'submit', text: 'Activer' })])
    ]);
  }
  function activate(input, err) {
    if (!C.verifierCle(input.value)) { err.textContent = 'Clé invalide : vérifiez la saisie (12 caractères après AC).'; return; }
    db.licence = { cle: C.formaterCle(input.value), activeAt: Date.now() };
    save(); toast('Abonnement activé. Merci !'); go('home');
  }

  // ---------- Accueil : nouveau chantier + à relancer ----------
  function homeView() {
    var box = h('div');
    if (sendCtx) box.appendChild(sendPanel());
    var a = access();
    if (!a.canSend) {
      box.appendChild(paywallCard());
    } else {
      var pre = h('input', { id: 'n-prenom', autocomplete: 'off' });
      var tel = h('input', { id: 'n-tel', type: 'tel', inputmode: 'tel', autocomplete: 'off', placeholder: '06 12 34 56 78' });
      var mail = h('input', { id: 'n-mail', type: 'email', autocomplete: 'off', autocapitalize: 'off' });
      var type = h('input', { id: 'n-type', autocomplete: 'off', placeholder: 'ex. pompe à chaleur, cuisine…' });
      var err = h('p', { class: 'error', role: 'alert' });
      var form = h('form', { novalidate: true, onsubmit: function (e) {
        e.preventDefault(); err.textContent = '';
        var p = pre.value.trim(), t = C.normalizePhone(tel.value), m = mail.value.trim();
        if (!p) { err.textContent = 'Indiquez le prénom du client.'; return; }
        if (!t && !m) { err.textContent = 'Indiquez un téléphone valide (06…, +33…) ou un email.'; return; }
        if (tel.value.trim() && !t) { err.textContent = 'Numéro de téléphone invalide.'; return; }
        if (m && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)) { err.textContent = 'Email invalide.'; return; }
        var c = { id: uid(), prenom: p, tel: t || '', email: m, chantier: type.value.trim(), createdAt: Date.now(), sentAt: null, relanceAt: null, avis: false, avisAt: null, stop: false, stopAt: null };
        db.clients.unshift(c); save();
        view = 'home'; sendCtx = { id: c.id, mode: 'initial' }; render(); window.scrollTo(0, 0);
      } }, [
        field('Prénom du client', pre), field('Téléphone mobile', tel), field('Email (facultatif)', mail), field('Type de chantier (facultatif)', type),
        err, h('button', { class: 'btn cta big', type: 'submit', text: 'Préparer le SMS' })
      ]);
      box.appendChild(h('h1', { text: 'Chantier terminé' }));
      box.appendChild(h('div', { class: 'card' }, [form]));
    }
    var due = db.clients.filter(function (c) { return C.isDueForReminder(c, Date.now(), 5); });
    box.appendChild(h('div', { class: 'section-title' }, [h('h2', { text: 'À relancer' })]));
    if (!due.length) {
      box.appendChild(h('div', { class: 'empty' }, [h('strong', { text: db.clients.length ? 'Aucune relance à faire' : 'Pas encore de client' }),
        db.clients.length ? 'Une relance est proposée 5 jours après l\'envoi, une seule par client, jamais après un STOP.' : 'Ajoutez votre premier chantier terminé : le SMS sera prêt à envoyer.']));
    }
    due.forEach(function (c) { box.appendChild(clientCard(c)); });
    return box;
  }

  // ---------- Panneau d'envoi ----------
  function sendPanel() {
    var c = findClient(sendCtx.id), mode = sendCtx.mode;
    if (!c) { sendCtx = null; return h('div'); }
    if (!access().canSend) { return h('div', { class: 'card warn' }, [h('p', { text: 'L\'envoi est suspendu : activez votre abonnement ci-dessous.' })]); }
    var wrap = h('div', { class: 'card warn' });
    wrap.appendChild(h('h2', { text: (mode === 'relance' ? 'Relance pour ' : 'Envoyer à ') + c.prenom }));
    if (c.stop) {
      wrap.appendChild(h('p', { class: 'error', text: 'Ce client a demandé à ne plus être contacté : envoi bloqué.' }));
      wrap.appendChild(h('button', { class: 'btn secondary', type: 'button', onclick: function () { sendCtx = null; render(); }, text: 'Fermer' }));
      return wrap;
    }
    var body = messageFor(c, mode);
    wrap.appendChild(phone(c.prenom, 'Message tel que le client le verra', body, false));
    var row = h('div', { class: 'row' });
    function mark() {
      if (c.stop) return;
      if (mode === 'relance') c.relanceAt = Date.now(); else if (!c.sentAt) c.sentAt = Date.now();
      save();
      setTimeout(function () { sendCtx = null; render(); toast('Marqué comme ' + (mode === 'relance' ? 'relancé' : 'envoyé') + '.'); }, 400);
    }
    if (c.tel) row.appendChild(h('a', { class: 'btn cta', href: C.smsHref(c.tel, body, ios), onclick: mark, text: 'Envoyer par SMS' }));
    if (c.email) {
      var subj = 'Votre avis sur notre chantier - ' + db.settings.entreprise;
      row.appendChild(h('a', { class: 'btn secondary', href: C.mailtoHref(c.email, subj, body), onclick: mark, text: 'Envoyer par email' }));
    }
    row.appendChild(h('button', { class: 'btn secondary', type: 'button', text: 'Copier le message', onclick: function () { copyText(body, 'Message copié.'); } }));
    wrap.appendChild(row);
    if (!c.tel && !c.email) wrap.appendChild(h('p', { class: 'error', text: 'Aucun téléphone ni email pour ce client.' }));
    wrap.appendChild(h('p', { class: 'hint', text: "L'application SMS ou email s'ouvre avec le message prêt : vous appuyez sur Envoyer. Le message part de votre numéro." }));
    wrap.appendChild(h('button', { class: 'btn secondary', type: 'button', style: 'margin-top:10px', onclick: function () { sendCtx = null; render(); }, text: 'Plus tard' }));
    return wrap;
  }

  // ---------- Carte client ----------
  function statusBadges(c) {
    var b = [];
    if (c.stop) b.push(h('span', { class: 'badge red', text: 'STOP : ne plus contacter' }));
    b.push(h('span', { class: 'badge grey', text: c.sentAt ? 'Envoyé le ' + fmt(c.sentAt) : 'Pas encore envoyé' }));
    if (c.relanceAt) b.push(h('span', { class: 'badge grey', text: 'Relancé le ' + fmt(c.relanceAt) }));
    if (c.avis) b.push(h('span', { class: 'badge', text: 'Avis reçu' }));
    return b;
  }
  function clientCard(c) {
    var act = h('div', { class: 'row actions' });
    if (!c.stop && !c.avis) {
      if (!c.sentAt) act.appendChild(h('button', { class: 'btn cta', type: 'button', text: 'Envoyer', onclick: function () { sendCtx = { id: c.id, mode: 'initial' }; go2home(); } }));
      else if (!c.relanceAt) act.appendChild(h('button', { class: 'btn cta', type: 'button', text: 'Relancer', onclick: function () { sendCtx = { id: c.id, mode: 'relance' }; go2home(); } }));
    }
    act.appendChild(h('button', { class: 'btn secondary', type: 'button', text: c.avis ? 'Annuler « avis reçu »' : 'Avis reçu', onclick: function () {
      c.avis = !c.avis; c.avisAt = c.avis ? Date.now() : null; save(); render();
    } }));
    if (!c.stop) act.appendChild(h('button', { class: 'btn danger', type: 'button', text: 'Marquer STOP', onclick: function () {
      if (!confirm('Marquer ' + c.prenom + ' comme STOP ? Plus aucun envoi ne sera possible.')) return;
      c.stop = true; c.stopAt = Date.now(); save(); render();
    } }));
    else act.appendChild(h('button', { class: 'btn secondary', type: 'button', text: 'Lever le STOP', onclick: function () {
      if (!confirm('Le client est-il d\'accord pour être de nouveau contacté ?')) return;
      c.stop = false; c.stopAt = null; save(); render();
    } }));
    act.appendChild(h('button', { class: 'btn danger', type: 'button', text: 'Supprimer', onclick: function () {
      if (!confirm('Supprimer ' + c.prenom + ' ?')) return;
      db.clients = db.clients.filter(function (x) { return x.id !== c.id; }); save(); render();
    } }));
    return h('div', { class: 'card client' }, [
      h('h3', { text: c.prenom + (c.chantier ? ' - ' + c.chantier : '') }),
      h('p', { class: 'muted small', text: [c.tel, c.email].filter(Boolean).join(' - ') }),
      h('div', null, statusBadges(c)), act
    ]);
  }
  function go2home() { view = 'home'; render(); window.scrollTo(0, 0); }

  // ---------- Clients ----------
  var FILTERS = [['all', 'Tous'], ['todo', 'À envoyer'], ['sent', 'Envoyés'], ['avis', 'Avis reçus'], ['stop', 'STOP']];
  function matchFilter(c) {
    if (clientFilter === 'todo') return !c.sentAt && !c.stop;
    if (clientFilter === 'sent') return !!c.sentAt && !c.avis;
    if (clientFilter === 'avis') return c.avis;
    if (clientFilter === 'stop') return c.stop;
    return true;
  }
  function clientsView() {
    var box = h('div', null, [h('h1', { text: 'Clients (' + db.clients.length + ')' })]);
    if (sendCtx) box.appendChild(sendPanel());
    if (!db.clients.length) {
      box.appendChild(h('div', { class: 'empty' }, [h('strong', { text: 'Aucun client pour le moment' }), 'Ajoutez un chantier terminé depuis l\'accueil, ou importez un fichier CSV dans les réglages.']));
      box.appendChild(h('button', { class: 'btn big', type: 'button', text: 'Ajouter un chantier', onclick: function () { go('home'); } }));
      return box;
    }
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrer les clients' });
    FILTERS.forEach(function (f) {
      chips.appendChild(h('button', { class: 'chip', type: 'button', 'aria-pressed': clientFilter === f[0] ? 'true' : 'false', text: f[1], onclick: function () { clientFilter = f[0]; render(); } }));
    });
    box.appendChild(chips);
    var list = db.clients.filter(matchFilter);
    if (!list.length) box.appendChild(h('div', { class: 'empty', text: 'Aucun client dans ce filtre.' }));
    list.forEach(function (c) { box.appendChild(clientCard(c)); });
    return box;
  }

  // ---------- Avis : objectif, statistiques, QR ----------
  function qrDataUrl(url) {
    var qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    return qr.createDataURL(8, 4);
  }
  function monthYear(ts) { return new Date(ts).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); }
  function avisView() {
    var box = h('div', null, [h('h1', { text: 'Mes avis' })]);
    var g = C.goalProgress(db.clients, db.goal, Date.now());
    var obj = h('input', { id: 'g-obj', type: 'number', inputmode: 'numeric', min: '1', max: '100000', value: String(db.goal.objectif || '') });
    var act = h('input', { id: 'g-act', type: 'number', inputmode: 'numeric', min: '0', max: '100000', value: String(db.goal.actuel || 0) });
    var proj;
    if (!g.objectif) proj = 'Fixez un objectif pour suivre votre progression.';
    else if (g.reached) proj = 'Objectif atteint. Fixez-en un nouveau pour continuer.';
    else if (g.projection) proj = 'À ce rythme (' + plural(g.recent, 'avis', 'avis') + ' reçus ces 60 derniers jours), objectif atteint vers ' + monthYear(g.projection) + '.';
    else proj = 'Pas encore assez de données pour projeter une date : cochez au moins 2 avis reçus sur les 60 derniers jours.';
    box.appendChild(h('div', { class: 'card' }, [
      h('h2', { text: 'Objectif' }),
      h('div', { class: 'gauge' + (g.reached ? ' done' : '') }, [
        h('div', { class: 'gauge-num' }, [String(g.current), h('small', { text: ' / ' + (g.objectif || '?') + ' avis' })]),
        h('div', { class: 'gauge-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(g.pct), 'aria-label': 'Progression vers l\'objectif' }, [h('span', { style: 'width:' + g.pct + '%' })]),
        h('p', { class: 'muted small', text: db.goal.actuel + ' avis déjà sur Google + ' + g.coches + ' coché(s) dans l\'application' }),
        h('p', { class: 'proj', text: proj })
      ]),
      h('form', { novalidate: true, onsubmit: function (e) {
        e.preventDefault();
        var o = Math.floor(Number(obj.value)), a = Math.floor(Number(act.value) || 0);
        if (!(o > 0)) { toast('Indiquez un objectif supérieur à 0.'); return; }
        db.goal = { objectif: Math.min(o, 100000), actuel: Math.max(0, Math.min(a, 100000)) }; save(); toast('Objectif enregistré.'); render();
      } }, [field("Mon objectif d'avis Google", obj), field('Nombre actuel d\'avis sur ma fiche Google', act, 'À saisir vous-même : l\'application ne lit pas Google.'),
        h('button', { class: 'btn', type: 'submit', text: 'Enregistrer l\'objectif' })])
    ]));

    var s = C.computeStats(db.clients, Date.now());
    function tile(n, l) { return h('div', { class: 'card' }, [h('span', { class: 'num', text: String(n) }), l]); }
    box.appendChild(h('div', { class: 'section-title' }, [h('h2', { text: 'Statistiques' })]));
    box.appendChild(h('div', { class: 'stats' }, [tile(s.sent, 'Demandes envoyées'), tile(s.relances, 'Relances'), tile(s.avis, 'Avis reçus'), tile(s.rate + ' %', 'Taux de réponse'),
      tile(s.mSent, 'Envoyées ce mois-ci'), tile(s.mAvis, 'Avis ce mois-ci')]));
    box.appendChild(h('p', { class: 'hint', style: 'margin-top:8px', text: "Les avis reçus sont ceux que vous cochez vous-même : l'application ne lit pas Google." }));

    box.appendChild(h('div', { class: 'section-title' }, [h('h2', { text: 'QR code chantier' })]));
    var lien = safeLien();
    if (!lien) { box.appendChild(h('div', { class: 'empty', text: "Le lien d'avis n'est pas valide : corrigez-le dans les réglages." })); return box; }
    var url = qrDataUrl(lien);
    box.appendChild(h('div', { class: 'card qrbox' }, [
      h('img', { src: url, alt: "QR code du lien d'avis Google" }),
      h('p', { class: 'muted small', style: 'margin-top:8px', text: 'Ouvre votre page d\'avis Google. Imprimez-le pour la remise des clés ou laissez-le sur le chantier.' }),
      h('button', { class: 'btn big', type: 'button', text: 'Imprimer la page A5', onclick: function () {
        var root = document.getElementById('printRoot'); root.textContent = '';
        root.appendChild(h('h1', { text: 'Votre avis compte : laissez-nous un avis sur Google' }));
        root.appendChild(h('img', { src: url, alt: '' }));
        root.appendChild(h('p', { text: 'Scannez avec l\'appareil photo de votre téléphone' }));
        root.appendChild(h('p', { class: 'co', text: db.settings.entreprise }));
        setTimeout(function () { window.print(); }, 100);
      } })
    ]));
    return box;
  }

  // ---------- Réponses aux avis ----------
  function reponsesView() {
    var s = db.settings, nodes = [];
    var box = h('div', null, [h('h1', { text: 'Répondre aux avis' })]);
    box.appendChild(h('div', { class: 'card accent' }, [h('h3', { text: 'Quatre règles simples' }),
      h('ul', { class: 'tips' }, C.CONSEILS_REPONSES.map(function (t) { return h('li', { text: t }); }))]));
    var pre = h('input', { id: 'r-prenom', value: replyPrenom, autocomplete: 'off', placeholder: 'ex. Marie' });
    function refresh() {
      nodes.forEach(function (n) { n.el.textContent = C.fillReponse(n.tpl, { prenom: replyPrenom, entreprise: s.entreprise, artisan: s.artisan }); });
    }
    pre.addEventListener('input', function () { replyPrenom = pre.value.trim(); refresh(); });
    box.appendChild(field("Prénom de l'auteur de l'avis (facultatif)", pre, 'Il remplace {prenom} dans les modèles. Laissez vide si le nom n\'apparaît pas.'));
    C.REPONSES.forEach(function (r) {
      var txt = h('div', { class: 'reply-text' });
      nodes.push({ el: txt, tpl: r.texte });
      box.appendChild(h('div', { class: 'card' }, [
        h('h3', { text: r.titre }), h('p', { class: 'hint', style: 'margin:0 0 6px', text: r.note }), txt,
        h('button', { class: 'btn secondary', type: 'button', text: 'Copier la réponse', onclick: function () {
          copyText(C.fillReponse(r.texte, { prenom: replyPrenom, entreprise: s.entreprise, artisan: s.artisan }), 'Réponse copiée.');
        } })
      ]));
    });
    refresh();
    box.appendChild(h('p', { class: 'hint', text: 'Les passages entre crochets sont à compléter avant de publier. Modèles écrits à la main, aucune IA externe.' }));
    return box;
  }

  // ---------- Réglages ----------
  // Éditeur de message : compteur, avertissement mots à risque, aperçu en bulle
  function msgEditor(label, value) {
    var ta = h('textarea', { id: 'ed-' + (++uidN), rows: '5' }); ta.value = value;
    var counter = h('div', { class: 'counter', 'aria-live': 'polite' });
    var warn = h('div', { class: 'warnbox', role: 'alert' });
    var prev = h('div');
    function update() {
      var chk = C.checkMessage(ta.value, vars({ prenom: 'Marie' }));
      counter.textContent = '';
      counter.appendChild(h('span', { class: chk.length > MAXLEN ? 'over' : 'ok', text: chk.length + ' / ' + MAXLEN + ' caractères, lien inclus' }));
      warn.textContent = '';
      var msgs = [];
      if (chk.forbidden.length) msgs.push(['Attention aux règles Google. ', 'Ce message contient : « ' + chk.forbidden.join(' », « ') + ' ». Ne demandez pas aux clients d\'être satisfaits ou de donner une note précise, et ne promettez aucune contrepartie : Google peut supprimer vos avis.']);
      if (!chk.hasLien) msgs.push(['Lien manquant. ', 'Ajoutez {lien} : sans lui, le client ne peut pas répondre.']);
      if (!chk.hasStop) msgs.push(['STOP manquant. ', 'Gardez une mention « STOP pour ne plus recevoir de message ».']);
      if (chk.length > MAXLEN) msgs.push(['Message long. ', 'Au-delà de ' + MAXLEN + ' caractères, il risque d\'être coupé ou d\'être peu lu.']);
      msgs.forEach(function (m) { warn.appendChild(h('p', { style: 'margin:0 0 4px' }, [h('strong', { text: m[0] }), m[1]])); });
      prev.textContent = '';
      prev.appendChild(phone('Aperçu', 'Client fictif : Marie', C.fillTemplate(ta.value, vars({ prenom: 'Marie' })), false));
    }
    ta.addEventListener('input', update); update();
    return { ta: ta, node: h('div', { class: 'field' }, [h('label', { for: ta.id, text: label }), ta, counter, warn, prev]), update: update };
  }

  function settingsView() {
    var s = db.settings, a = access();
    var box = h('div', null, [h('h1', { text: 'Réglages' })]);

    // Abonnement
    var abo = h('div', { class: 'card', id: 'abonnement' }, [h('h2', { text: 'Abonnement' })]);
    if (a.state === 'licence') {
      abo.appendChild(h('p', null, [h('span', { class: 'badge', text: 'Actif' }), ' Clé ' + db.licence.cle]));
    } else if (a.state === 'essai') {
      abo.appendChild(h('p', null, [h('span', { class: 'badge amber', text: 'Essai gratuit' }), ' ' + plural(a.days, 'jour restant', 'jours restants') + ' sur ' + (CFG.essaiJours || 14) + '.']));
      abo.appendChild(payOptions()); abo.appendChild(keyForm('f-cle2'));
    } else {
      abo.appendChild(h('p', null, [h('span', { class: 'badge red', text: 'Essai terminé' }), ' L\'envoi est suspendu, vos données restent accessibles.']));
      abo.appendChild(h('button', { class: 'btn', type: 'button', text: 'Activer mon abonnement', onclick: function () { go('home'); } }));
    }
    if (C.isHttpsUrl(CFG.stripePortail)) abo.appendChild(h('p', { style: 'margin-top:12px' }, [h('a', { class: 'btn secondary', href: CFG.stripePortail, target: '_blank', rel: 'noopener noreferrer', text: 'Gérer mon abonnement' })]));
    box.appendChild(abo);

    // Informations
    var ent = h('input', { id: 's-ent', value: s.entreprise, autocomplete: 'organization' });
    var art = h('input', { id: 's-art', value: s.artisan, autocomplete: 'given-name' });
    var met = metierSelect('s-metier', s.metier);
    var lien = h('input', { id: 's-lien', value: s.lien, inputmode: 'url', autocapitalize: 'off' });
    var ierr = h('p', { class: 'error', role: 'alert' });
    box.appendChild(h('div', { class: 'card' }, [h('h2', { text: 'Mes informations' }),
      h('form', { novalidate: true, onsubmit: function (e) {
        e.preventDefault(); ierr.textContent = '';
        if (!ent.value.trim() || !art.value.trim()) { ierr.textContent = "Renseignez le nom de l'entreprise et votre prénom."; return; }
        var r = C.buildReviewLink(lien.value);
        if (r.error) { ierr.textContent = r.error; return; }
        s.entreprise = ent.value.trim(); s.artisan = art.value.trim(); s.metier = met.value; s.lien = r.url; save();
        toast('Informations enregistrées.'); render();
      } }, [field("Nom de l'entreprise", ent), field('Votre prénom', art), field('Métier', met), field("Lien d'avis Google (ou Place ID)", lien),
        h('button', { class: 'btn secondary', type: 'button', style: 'margin-bottom:12px', text: 'Tester mon lien', onclick: function () { testLink(lien.value, ierr); } }),
        ierr, h('button', { class: 'btn', type: 'submit', text: 'Enregistrer' })]),
      h('div', { style: 'margin-top:14px' }, [helpLinkBox()])]));

    // Messages
    var edI = msgEditor('Message de demande', s.msgInitial), edR = msgEditor('Message de relance (une seule par client, 5 jours après)', s.msgRelance);
    var mSel = metierSelect('m-metier', s.metier), styleSel = s.style === 'court' ? 'court' : 'chaleureux';
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Ton du message' });
    C.STYLES.forEach(function (st) {
      chips.appendChild(h('button', { class: 'chip', type: 'button', text: st.label, 'aria-pressed': styleSel === st.id ? 'true' : 'false', onclick: function (e) {
        styleSel = st.id; Array.prototype.forEach.call(chips.children, function (c) { c.setAttribute('aria-pressed', c === e.currentTarget ? 'true' : 'false'); });
      } }));
    });
    box.appendChild(h('div', { class: 'card' }, [h('h2', { text: 'Messages' }),
      h('p', { class: 'hint', text: 'Variables : {prenom} {entreprise} {artisan} {lien}. Gardez {lien} et la mention STOP.' }),
      field('Modèle selon mon métier', mSel), chips,
      h('button', { class: 'btn secondary', type: 'button', style: 'margin-bottom:16px', text: 'Appliquer ce modèle', onclick: function () {
        var m = C.modeleFor(mSel.value, styleSel); edI.ta.value = m.initial; edR.ta.value = m.relance; edI.update(); edR.update(); toast('Modèle appliqué : pensez à enregistrer.');
      } }),
      edI.node, edR.node,
      h('button', { class: 'btn', type: 'button', text: 'Enregistrer les messages', onclick: function () {
        if (edI.ta.value.indexOf('{lien}') < 0 || edR.ta.value.indexOf('{lien}') < 0) { toast('Chaque message doit contenir {lien}.'); return; }
        s.msgInitial = edI.ta.value; s.msgRelance = edR.ta.value; s.metier = mSel.value; s.style = 'perso'; save();
        toast(C.findForbidden(s.msgInitial + ' ' + s.msgRelance).length ? 'Enregistré, mais relisez l\'avertissement : certains mots sont à risque.' : 'Messages enregistrés.');
      } }),
      h('div', { style: 'margin-top:14px' }, [ruleBox()])]));

    // Sauvegarde
    var jfile = h('input', { id: 's-json', type: 'file', accept: '.json,application/json' });
    var cfile = h('input', { id: 's-file', type: 'file', accept: '.csv,text/csv,text/plain' });
    box.appendChild(h('div', { class: 'card' }, [h('h2', { text: 'Sauvegarde et changement de téléphone' }),
      h('p', { text: db.lastBackup ? 'Dernière sauvegarde : ' + fmt(db.lastBackup) + '.' : 'Aucune sauvegarde faite pour l\'instant.' }),
      h('p', { class: 'hint', text: 'Vos données sont uniquement sur cet appareil. Exportez une sauvegarde complète (réglages et clients) pour la restaurer sur un autre téléphone.' }),
      h('button', { class: 'btn big', type: 'button', text: 'Exporter une sauvegarde (JSON)', onclick: exportBackup }),
      h('div', { style: 'margin-top:14px' }, [field('Restaurer une sauvegarde (JSON)', jfile, 'Remplace les données actuelles de cet appareil.')]),
      h('button', { class: 'btn secondary', type: 'button', text: 'Restaurer', onclick: function () { importBackup(jfile); } }),
      h('details', { style: 'margin-top:16px' }, [h('summary', { text: 'Tableur (CSV)' }), h('div', null, [
        h('div', { class: 'row' }, [h('button', { class: 'btn secondary', type: 'button', text: 'Exporter les clients (CSV)', onclick: exportCsv })]),
        h('div', { style: 'margin-top:14px' }, [field('Importer un CSV (prénom,téléphone,email)', cfile, 'Les numéros invalides et les doublons de téléphone sont ignorés.')]),
        h('button', { class: 'btn secondary', type: 'button', text: 'Importer le CSV', onclick: function () { importCsv(cfile); } })])])]));

    // Légal et données
    box.appendChild(h('div', { class: 'card' }, [h('h2', { text: 'Informations légales' }),
      h('div', { class: 'legal-links' }, [h('a', { href: 'legal/cgv.html', text: 'Conditions générales de vente' }), h('a', { href: 'legal/confidentialite.html', text: 'Politique de confidentialité' })]),
      h('p', { class: 'hint', text: "Vos clients et réglages restent sur cet appareil. Rien n'est envoyé à un serveur AvisChantier. Si vous videz les données du navigateur, ils sont perdus : exportez une sauvegarde." }),
      h('button', { class: 'btn danger', type: 'button', text: 'Tout supprimer', onclick: function () {
        if (!confirm('Supprimer définitivement tous vos clients et réglages sur cet appareil ?')) return;
        db = C.migrate({ trialStart: db.trialStart, licence: db.licence }); save(); view = 'setup'; render();
      } })]));
    return box;
  }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function exportBackup() {
    db.lastBackup = Date.now(); save();
    download('avischantier-sauvegarde-' + new Date().toISOString().slice(0, 10) + '.json', C.exportJSON(db, Date.now()), 'application/json');
    toast('Sauvegarde exportée.'); render();
  }
  function importBackup(input) {
    var f = input.files && input.files[0];
    if (!f) { toast('Choisissez d\'abord un fichier.'); return; }
    var r = new FileReader();
    r.onload = function () {
      var res = C.importJSON(String(r.result));
      if (res.error) { toast(res.error); return; }
      if (!confirm('Remplacer les données de cet appareil par la sauvegarde (' + plural(res.db.clients.length, 'client', 'clients') + ') ?')) return;
      var n = res.db;
      n.trialStart = Math.min(db.trialStart || Infinity, n.trialStart || Infinity); if (!isFinite(n.trialStart)) n.trialStart = Date.now();
      if (!n.licence && db.licence) n.licence = db.licence;
      db = n; save(); toast('Sauvegarde restaurée.'); go('home');
    };
    r.onerror = function () { toast('Lecture du fichier impossible.'); };
    r.readAsText(f);
  }
  function exportCsv() {
    download('clients-avischantier-' + new Date().toISOString().slice(0, 10) + '.csv', '﻿' + C.toCSV(db.clients), 'text/csv;charset=utf-8');
  }
  function importCsv(input) {
    var f = input.files && input.files[0];
    if (!f) { toast('Choisissez d\'abord un fichier.'); return; }
    var r = new FileReader();
    r.onload = function () {
      var res = C.csvToContacts(String(r.result)), added = 0;
      res.contacts.forEach(function (x) {
        if (db.clients.some(function (c) { return c.tel === x.tel; })) { res.skipped++; return; }
        db.clients.push({ id: uid(), prenom: x.prenom, tel: x.tel, email: x.email, chantier: '', createdAt: Date.now(), sentAt: null, relanceAt: null, avis: false, avisAt: null, stop: false, stopAt: null });
        added++;
      });
      save(); toast(added + ' importé(s), ' + res.skipped + ' ignoré(s).'); render();
    };
    r.onerror = function () { toast('Lecture du fichier impossible.'); };
    r.readAsText(f);
  }

  // ---------- Démarrage ----------
  render();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* hors ligne non critique */ });
  }
})();
