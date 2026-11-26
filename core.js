/* AvisChantier - fonctions pures (testables sous Node) */
(function (root) {
  'use strict';

  var DEFAULT_MSG = "Bonjour {prenom}, c'est {artisan} de {entreprise}. Merci encore pour votre confiance sur ce chantier ! Si vous avez 30 secondes, votre avis sur Google nous aiderait beaucoup : {lien} Merci ! (STOP pour ne plus recevoir de message)";
  var DEFAULT_RELANCE = "Bonjour {prenom}, c'est {artisan} de {entreprise}. Petit rappel : si vous avez 30 secondes, votre avis sur Google nous aiderait beaucoup : {lien} Merci ! (STOP pour ne plus recevoir de message)";
  var DAY = 86400000;

  // Normalise un numéro français (06..., +33 6..., 0033...) en +33XXXXXXXXX. null si invalide.
  function normalizePhone(raw) {
    if (raw == null) return null;
    var s = String(raw).trim().replace(/[\s.\-()]/g, '');
    if (!s) return null;
    if (s.indexOf('00') === 0) s = '+' + s.slice(2);
    if (/^33\d{9}$/.test(s)) s = '+' + s;
    if (/^\+330\d{9}$/.test(s)) s = '+33' + s.slice(4); // +33 (0)6...
    if (/^0[1-9]\d{8}$/.test(s)) return '+33' + s.slice(1);
    if (/^\+33[1-9]\d{8}$/.test(s)) return s;
    if (/^\+[1-9]\d{8,14}$/.test(s)) return s; // autre pays, conservé tel quel
    return null;
  }

  // Vrai si la chaîne est une URL https valide
  function isHttpsUrl(str) {
    try { return new URL(String(str).trim()).protocol === 'https:'; } catch (e) { return false; }
  }

  // Accepte un lien https OU un Place ID ; renvoie {url} ou {error}
  function buildReviewLink(input) {
    var v = String(input || '').trim();
    if (!v) return { error: "Collez votre lien d'avis Google ou votre Place ID." };
    if (/^https?:\/\//i.test(v)) {
      return isHttpsUrl(v) ? { url: v } : { error: "Le lien doit commencer par https://" };
    }
    if (/^[A-Za-z0-9_-]{20,}$/.test(v) && /^ChIJ/.test(v)) {
      return { url: 'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(v) };
    }
    if (/^(g\.page|search\.google\.com|maps\.app\.goo\.gl|goo\.gl)\//i.test(v)) {
      return { url: 'https://' + v };
    }
    return { error: "Ni un lien https, ni un Place ID valide (il commence par ChIJ)." };
  }

  // Remplace {prenom}, {entreprise}, {artisan}, {lien}
  function fillTemplate(tpl, vars) {
    return String(tpl).replace(/\{(prenom|entreprise|artisan|lien)\}/g, function (m, k) {
      return vars[k] == null ? '' : vars[k];
    });
  }

  function isIOS(ua, platform, touchPoints) {
    return /iPad|iPhone|iPod/.test(ua || '') || (platform === 'MacIntel' && touchPoints > 1);
  }

  // Lien sms: iOS = "sms:NUM&body=", Android/autres = "sms:NUM?body="
  function smsHref(phone, body, ios) {
    return 'sms:' + phone + (ios ? '&' : '?') + 'body=' + encodeURIComponent(body);
  }

  function mailtoHref(email, subject, body) {
    return 'mailto:' + encodeURIComponent(email).replace(/%40/g, '@') +
      '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  }

  // Client à relancer : envoyé il y a >= 5 jours, sans avis, jamais relancé, pas STOP
  function isDueForReminder(c, now, days) {
    if (!c.sentAt || c.avis || c.relanceAt || c.stop) return false;
    return now - c.sentAt >= (days || 5) * DAY;
  }

  // CSV
  function csvEscape(v) {
    var s = v == null ? '' : String(v);
    if (/^[=@\-]/.test(s)) s = "'" + s; // anti injection de formule tableur
    return /[",;\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function fmtDate(ts) { return ts ? new Date(ts).toISOString().slice(0, 10) : ''; }
  function toCSV(clients) {
    var rows = [['prenom', 'telephone', 'email', 'chantier', 'envoye_le', 'relance_le', 'avis_recu', 'stop']];
    clients.forEach(function (c) {
      rows.push([c.prenom, c.tel, c.email, c.chantier, fmtDate(c.sentAt), fmtDate(c.relanceAt), c.avis ? 'oui' : 'non', c.stop ? 'oui' : 'non']);
    });
    return rows.map(function (r) { return r.map(csvEscape).join(','); }).join('\r\n');
  }

  // Parse CSV simple (séparateur , ou ;, guillemets gérés) -> tableau de lignes
  function parseCSV(text) {
    text = String(text).replace(/^﻿/, '');
    var first = text.split(/\r?\n/)[0] || '';
    var sep = (first.split(';').length > first.split(',').length) ? ';' : ',';
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = ''; rows.push(row); row = [];
      } else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x.trim() !== ''; }); });
  }

  // Lignes CSV -> clients {prenom, tel, email} ; ignore l'en-tête et les téléphones invalides
  function csvToContacts(text) {
    var rows = parseCSV(text), out = [], skipped = 0;
    rows.forEach(function (r, i) {
      if (i === 0 && /pr[eé]nom|nom/i.test(r[0] || '') && !normalizePhone(r[1])) return;
      var tel = normalizePhone(r[1]);
      var prenom = String(r[0] || '').trim().replace(/^'/, '');
      if (!prenom || !tel) { skipped++; return; }
      out.push({ prenom: prenom, tel: tel, email: String(r[2] || '').trim().replace(/^'/, '') });
    });
    return { contacts: out, skipped: skipped };
  }

  // Statistiques
  function computeStats(clients, now) {
    var d = new Date(now), m = d.getMonth(), y = d.getFullYear();
    function inMonth(ts) { if (!ts) return false; var x = new Date(ts); return x.getMonth() === m && x.getFullYear() === y; }
    var s = { sent: 0, relances: 0, avis: 0, rate: 0, mSent: 0, mRelances: 0, mAvis: 0 };
    clients.forEach(function (c) {
      if (c.sentAt) s.sent++;
      if (c.relanceAt) s.relances++;
      if (c.avis) s.avis++;
      if (inMonth(c.sentAt)) s.mSent++;
      if (inMonth(c.relanceAt)) s.mRelances++;
      if (c.avis && inMonth(c.avisAt)) s.mAvis++;
    });
    s.rate = s.sent ? Math.round(100 * s.avis / s.sent) : 0;
    return s;
  }


  // =====================================================================
  // v2 : schéma, essai, clés d'activation, modèles, objectifs, sauvegarde
  // =====================================================================
  var SCHEMA = 2;

  // ---------- Métiers et modèles de messages ----------
  var METIERS = [
    { id: 'pac', label: 'Pompe à chaleur / clim', objet: 'votre pompe à chaleur' },
    { id: 'renovation', label: 'Rénovation', objet: 'votre rénovation' },
    { id: 'cuisiniste', label: 'Cuisiniste', objet: 'votre cuisine' },
    { id: 'pisciniste', label: 'Pisciniste', objet: 'votre piscine' },
    { id: 'menuiserie', label: 'Menuiserie', objet: 'vos menuiseries' },
    { id: 'couverture', label: 'Couverture', objet: 'votre toiture' },
    { id: 'solaire', label: 'Solaire', objet: 'votre installation solaire' },
    { id: 'plomberie', label: 'Plomberie-chauffage', objet: 'vos travaux de plomberie' },
    { id: 'electricite', label: 'Électricité', objet: "vos travaux d'électricité" },
    { id: 'autre', label: 'Autre', objet: 'votre chantier' }
  ];
  function metierById(id) {
    return METIERS.filter(function (m) { return m.id === id; })[0] || METIERS[METIERS.length - 1];
  }
  var STYLES = [{ id: 'chaleureux', label: 'Chaleureux' }, { id: 'court', label: 'Court' }];

  // Modèles neutres : jamais de filtrage (pas de « si vous êtes satisfait »), toujours {lien} et STOP.
  function modeleFor(metierId, style) {
    var o = metierById(metierId).objet;
    if (style === 'court') {
      return {
        initial: 'Bonjour {prenom}, {artisan} de {entreprise}. Merci pour votre confiance sur ' + o + '. Votre avis sur Google, même en deux lignes, compte beaucoup pour nous : {lien} STOP pour ne plus être contacté.',
        relance: 'Bonjour {prenom}, {artisan} de {entreprise}. Rappel sans pression : votre avis sur Google à propos de ' + o + ' nous aiderait : {lien} Merci ! STOP pour ne plus recevoir de message.'
      };
    }
    return {
      initial: "Bonjour {prenom}, c'est {artisan} de {entreprise}. Merci de nous avoir confié " + o + ". Un avis sur Google nous aide à être connus près de chez vous : {lien} Merci ! STOP pour ne plus recevoir de message.",
      relance: "Bonjour {prenom}, c'est {artisan} de {entreprise}. Petit rappel, sans pression : votre avis Google sur " + o + " nous serait précieux : {lien} Merci ! STOP pour ne plus recevoir de message."
    };
  }

  // ---------- Mots à éviter (règles Google : pas de filtrage ni de contrepartie) ----------
  function stripAccents(s) { return String(s).normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  var FORBIDDEN = [
    { label: 'satisfait', re: /satisfai[ts]|satisfaction/ },
    { label: 'content', re: /\bcontent(e|s|es)?\b/ },
    { label: '5 étoiles', re: /\b(5|cinq)\s*(etoiles?|\*|★)|★{3,}/ },
    { label: 'récompense', re: /recompens/ },
    { label: 'cadeau', re: /cadeau/ },
    { label: 'réduction', re: /reduction/ }
  ];
  // Renvoie la liste (sans doublon) des mots à risque trouvés dans le texte
  function findForbidden(text) {
    var t = stripAccents(String(text || '')).toLowerCase(), out = [];
    FORBIDDEN.forEach(function (f) { if (f.re.test(t)) out.push(f.label); });
    return out;
  }
  // Contrôles d'un message : mots à risque, {lien}, STOP, longueur du texte rempli
  function checkMessage(tpl, vars) {
    var filled = fillTemplate(tpl, vars || {});
    return {
      forbidden: findForbidden(tpl),
      hasLien: String(tpl).indexOf('{lien}') >= 0,
      hasStop: /\bSTOP\b/i.test(tpl),
      length: filled.length
    };
  }

  // ---------- Réponses aux avis ----------
  var REPONSES = [
    { id: '5-court', titre: 'Avis 5 étoiles, court', note: 'Rapide, chaleureux. À poster dans les 48 h.',
      texte: "Merci beaucoup {prenom} pour ce retour ! Toute l'équipe de {entreprise} est ravie d'avoir mené votre chantier à bien. À bientôt. {artisan}" },
    { id: '5-detaille', titre: 'Avis 5 étoiles, détaillé', note: "Pour un avis qui décrit le chantier : reprenez un élément du texte sans révéler de détail privé.",
      texte: "Bonjour {prenom}, un grand merci pour ce commentaire détaillé, il nous touche sincèrement. Le soin apporté à la préparation, à la finition et à la propreté du chantier est notre priorité, et votre retour nous confirme que cela se voit. Nous restons disponibles si vous avez une question après la fin des travaux. Cordialement, {artisan}, {entreprise}" },
    { id: '4', titre: 'Avis 4 étoiles', note: "Remerciez, puis ouvrez la porte à un échange direct sans vous justifier.",
      texte: "Bonjour {prenom}, merci pour votre avis et pour votre confiance. Nous cherchons toujours à nous améliorer : si un point de votre chantier aurait pu être mieux, dites-le-nous directement, nous en tiendrons compte. Cordialement, {artisan}, {entreprise}" },
    { id: 'mitige', titre: 'Avis mitigé', note: "Remplacez le texte entre crochets par votre numéro ou votre email. Proposez de continuer en privé.",
      texte: "Bonjour {prenom}, merci d'avoir pris le temps de partager votre expérience, avec ses points positifs et ses points à améliorer. Nous prenons vos remarques au sérieux et aimerions en parler avec vous pour comprendre ce qui n'a pas répondu à vos attentes. Pouvez-vous nous joindre au [votre téléphone ou email] ? Cordialement, {artisan}, {entreprise}" },
    { id: 'negatif-justifie', titre: 'Avis négatif justifié', note: "Reconnaissez le problème en une phrase factuelle, proposez une solution concrète, sans détails privés ni polémique.",
      texte: "Bonjour {prenom}, nous sommes désolés que votre chantier n'ait pas été à la hauteur de vos attentes, et nous reconnaissons [le point concerné]. Ce n'est pas le niveau de service que nous voulons offrir. Nous souhaitons corriger la situation : [la solution proposée, par exemple un passage sous X jours]. Merci de votre franchise, qui nous permet de progresser. {artisan}, {entreprise}" },
    { id: 'negatif-injustifie', titre: 'Avis négatif injustifié ou faux client', note: "Ne traitez jamais l'auteur de menteur. Signalez réellement l'avis à Google (Signaler comme inapproprié) en plus de cette réponse.",
      texte: "Bonjour, nous avons cherché dans nos dossiers et ne retrouvons aucun chantier correspondant à cet avis. Il s'agit peut-être d'une confusion avec une autre entreprise. Pouvez-vous nous contacter au [votre téléphone ou email] afin que nous puissions comprendre la situation ? Nous signalons par ailleurs cet avis à Google pour vérification. {entreprise}" },
    { id: 'sans-texte', titre: 'Avis sans texte (note seule)', note: "Court et neutre : ne devinez pas ce que la personne pense.",
      texte: "Merci {prenom} pour votre note et pour votre confiance. Si vous souhaitez ajouter un mot sur votre chantier, il sera très utile aux futurs clients. Bonne continuation. {artisan}, {entreprise}" }
  ];
  var CONSEILS_REPONSES = [
    'Répondez sous 48 heures : une réponse rapide se voit et rassure les futurs clients.',
    "Ne révélez jamais de détail privé du chantier (adresse, montants, contenu du devis, échanges personnels). La réponse est publique.",
    'Restez factuel et poli, même face à un avis injuste. Vous écrivez autant pour les lecteurs futurs que pour l\'auteur.',
    "Proposez de continuer par téléphone ou email : un litige se règle mieux en privé."
  ];
  // Remplit un modèle de réponse ; sans prénom, « Bonjour , » devient « Bonjour, »
  function fillReponse(tpl, vars) {
    var v = { prenom: (vars && vars.prenom) || '', entreprise: (vars && vars.entreprise) || '', artisan: (vars && vars.artisan) || '' };
    return fillTemplate(tpl, v).replace(/ +([,.])/g, '$1').replace(/ {2,}/g, ' ').trim();
  }

  // ---------- Essai gratuit ----------
  // Jours restants : 14 le jour du début, 1 le 14e jour, 0 dès que 14 jours complets sont écoulés.
  function trialDaysLeft(start, now, total) {
    var t = total == null ? 14 : total;
    if (!start) return t;
    var elapsed = Math.floor((now - start) / DAY);
    if (elapsed < 0) elapsed = 0;
    return Math.max(0, t - elapsed);
  }
  // Statut d'accès : licence, essai ou expiré. Seul l'envoi dépend de ce statut, jamais la lecture des données.
  function accessState(d, now, total) {
    if (d && d.licence && verifierCle(d.licence.cle)) return { state: 'licence', days: 0, canSend: true };
    var left = trialDaysLeft(d && d.trialStart, now, total);
    return left > 0 ? { state: 'essai', days: left, canSend: true } : { state: 'expire', days: 0, canSend: false };
  }

  // ---------- Clés d'activation ----------
  // ATTENTION : protection légère, pas une sécurité forte. Le code est lisible par quiconque ouvre
  // l'appli (JavaScript côté client), donc un utilisateur motivé peut fabriquer une clé valide ou
  // contourner la vérification. Le but est seulement de décourager le partage occasionnel et de
  // permettre au vendeur de remettre une clé après paiement sans serveur. Une vraie protection
  // exigerait un serveur de licences.
  var CLE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 signes, sans 0 O 1 I
  var CLE_SEL = 'avischantier-2026-v1';
  function fnv(str) {
    var x = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; }
    return x >>> 0;
  }
  function mix(x) {
    x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
    return x >>> 0;
  }
  function cleChecksum(payload) {
    var c = mix(fnv(payload + '|' + CLE_SEL)), s = '';
    for (var i = 0; i < 4; i++) s += CLE_ALPHABET[(c >>> (5 * i)) & 31];
    return s;
  }
  // Fonction pure : même graine, même clé. Format AC-XXXX-XXXX-XXXX
  function genererCle(seed) {
    var s = String(seed), h1 = mix(fnv('a|' + s)), h2 = mix(fnv('b|' + s)), p = '', i;
    for (i = 0; i < 6; i++) p += CLE_ALPHABET[(h1 >>> (5 * i)) & 31];
    for (i = 0; i < 2; i++) p += CLE_ALPHABET[(h2 >>> (5 * i)) & 31];
    var all = p + cleChecksum(p);
    return 'AC-' + all.slice(0, 4) + '-' + all.slice(4, 8) + '-' + all.slice(8, 12);
  }
  function normaliserCle(raw) { return String(raw == null ? '' : raw).toUpperCase().replace(/[\s-]/g, ''); }
  function verifierCle(cle) {
    var n = normaliserCle(cle);
    if (!/^AC[A-Z2-9]{12}$/.test(n)) return false;
    var body = n.slice(2), i;
    for (i = 0; i < body.length; i++) if (CLE_ALPHABET.indexOf(body[i]) < 0) return false;
    return cleChecksum(body.slice(0, 8)) === body.slice(8);
  }
  function formaterCle(raw) {
    var n = normaliserCle(raw);
    if (n.indexOf('AC') === 0) n = n.slice(2);
    return 'AC-' + [n.slice(0, 4), n.slice(4, 8), n.slice(8, 12)].join('-');
  }

  // ---------- Objectif d'avis ----------
  // goal = {objectif, actuel} ; avis cochés des 60 derniers jours pour le rythme.
  // Ne projette rien s'il y a moins de 2 avis récents ou si la date dépasse 18 mois (une projection lointaine décourage).
  function goalProgress(clients, goal, now) {
    var g = goal || {}, obj = Math.max(0, Math.floor(Number(g.objectif) || 0)), act = Math.max(0, Math.floor(Number(g.actuel) || 0));
    var coches = 0, recent = 0;
    (clients || []).forEach(function (c) {
      if (!c.avis) return;
      coches++;
      if (c.avisAt && now - c.avisAt <= 60 * DAY && now - c.avisAt >= 0) recent++;
    });
    var cur = act + coches;
    var r = { objectif: obj, current: cur, coches: coches, recent: recent, pct: obj ? Math.min(100, Math.round(100 * cur / obj)) : 0,
      reached: obj > 0 && cur >= obj, remaining: Math.max(0, obj - cur), projection: null };
    if (!obj || r.reached) return r;
    if (recent >= 2) {
      var perDay = recent / 60, days = Math.ceil(r.remaining / perDay);
      if (days <= 548) r.projection = now + days * DAY;
    }
    return r;
  }

  // ---------- Schéma, migration, sauvegarde ----------
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function str(v) { return v == null ? '' : String(v); }
  function sanitizeClient(c, i) {
    c = c && typeof c === 'object' ? c : {};
    return {
      id: str(c.id) || ('m' + i + Math.random().toString(36).slice(2, 7)),
      prenom: str(c.prenom), tel: str(c.tel), email: str(c.email), chantier: str(c.chantier),
      createdAt: num(c.createdAt), sentAt: num(c.sentAt), relanceAt: num(c.relanceAt),
      avis: !!c.avis, avisAt: num(c.avisAt), stop: !!c.stop, stopAt: num(c.stopAt)
    };
  }
  // Toute donnée lue (ancienne clé v1, import) passe par ici : renvoie toujours un objet v2 complet.
  function migrate(raw) {
    var d = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    var s = d.settings && typeof d.settings === 'object' ? d.settings : null, settings = null;
    if (s) {
      settings = {
        entreprise: str(s.entreprise), artisan: str(s.artisan), lien: str(s.lien),
        metier: metierById(s.metier).id,
        style: s.style === 'court' ? 'court' : (s.style === 'chaleureux' ? 'chaleureux' : 'perso'),
        msgInitial: str(s.msgInitial) || DEFAULT_MSG, msgRelance: str(s.msgRelance) || DEFAULT_RELANCE
      };
      if (!s.style && !s.metier) settings.style = 'perso'; // anciens messages conservés tels quels
    }
    var g = d.goal && typeof d.goal === 'object' ? d.goal : null;
    var lic = d.licence && typeof d.licence === 'object' && typeof d.licence.cle === 'string' ? { cle: d.licence.cle, activeAt: num(d.licence.activeAt) } : null;
    return {
      v: SCHEMA, settings: settings,
      clients: (Array.isArray(d.clients) ? d.clients : []).map(sanitizeClient),
      trialStart: num(d.trialStart), licence: lic,
      goal: g ? { objectif: Math.max(0, Math.floor(Number(g.objectif) || 0)), actuel: Math.max(0, Math.floor(Number(g.actuel) || 0)) } : { objectif: 50, actuel: 0 },
      lastBackup: num(d.lastBackup)
    };
  }
  function backupDue(d, now, days) {
    var ref = d.lastBackup || d.trialStart;
    if (!ref) return false;
    return now - ref >= (days || 30) * DAY;
  }
  function exportJSON(d, now) {
    return JSON.stringify({ app: 'avischantier', format: 1, schema: SCHEMA, exportedAt: now, data: migrate(d) }, null, 2);
  }
  // Renvoie {db} ou {error}
  function importJSON(text) {
    var o;
    try { o = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { return { error: "Ce fichier n'est pas une sauvegarde valide (JSON illisible)." }; }
    if (!o || typeof o !== 'object') return { error: "Ce fichier n'est pas une sauvegarde AvisChantier." };
    var data = o.app === 'avischantier' ? o.data : o;
    if (!data || typeof data !== 'object' || (!Array.isArray(data.clients) && !data.settings)) return { error: "Ce fichier n'est pas une sauvegarde AvisChantier." };
    return { db: migrate(data) };
  }

  var api = { DEFAULT_MSG: DEFAULT_MSG, DEFAULT_RELANCE: DEFAULT_RELANCE, normalizePhone: normalizePhone,
    isHttpsUrl: isHttpsUrl, buildReviewLink: buildReviewLink, fillTemplate: fillTemplate, isIOS: isIOS,
    smsHref: smsHref, mailtoHref: mailtoHref, isDueForReminder: isDueForReminder, toCSV: toCSV,
    parseCSV: parseCSV, csvToContacts: csvToContacts, computeStats: computeStats,
    SCHEMA: SCHEMA, METIERS: METIERS, STYLES: STYLES, metierById: metierById, modeleFor: modeleFor,
    findForbidden: findForbidden, checkMessage: checkMessage, REPONSES: REPONSES, CONSEILS_REPONSES: CONSEILS_REPONSES, fillReponse: fillReponse,
    trialDaysLeft: trialDaysLeft, accessState: accessState, genererCle: genererCle, verifierCle: verifierCle, formaterCle: formaterCle,
    goalProgress: goalProgress, migrate: migrate, backupDue: backupDue, exportJSON: exportJSON, importJSON: importJSON };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Core = api;
})(typeof self !== 'undefined' ? self : this);
