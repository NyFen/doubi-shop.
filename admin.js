// Admin Doubi : connexion, tableau de bord, commandes, produits et stock.
(function () {
  "use strict";
  var C = window.DOUBI_CONFIG;
  var app = document.getElementById("app");
  var fen = document.getElementById("fenetre");
  var fContenu = document.getElementById("fContenu");
  var CLE = "doubi_admin_session";
  var session = null, boutiqueId = null, vue = "tableau", filtre = "a_traiter";
  var commandes = [], produits = [], livreurs = [], boutiqueNom = "Doubi";
  var role = "admin", lives = [], promosLive = [], jpLive = [], equipe = [];
  var D = window.DoubiCommun;

  var STATUTS = {
    jp: "JP (pas encore commandé)", nouvelle: "Nouvelle", confirmee: "Confirmée", preparee: "Préparée", en_livraison: "En livraison",
    livree: "Livrée", retour: "Retour", retour_recu: "Retour reçu", annulee: "Annulée"
  };
  var MODES = { mvola: "Mvola", orange: "Orange Money", airtel: "Airtel Money", livraison: "À la livraison" };
  var FILTRES = [
    ["a_traiter", "À traiter", ["nouvelle", "confirmee", "preparee", "en_livraison", "retour"]],
    ["nouvelle", "Nouvelles", ["nouvelle"]], ["confirmee", "Confirmées", ["confirmee"]], ["preparee", "Préparées", ["preparee"]],
    ["en_livraison", "En livraison", ["en_livraison"]], ["retour", "Retours", ["retour"]],
    ["jp", "JP en attente", ["jp"]], ["livree", "Livrées", ["livree"]], ["annulee", "Annulées", ["annulee", "retour_recu"]], ["toutes", "Toutes", null]
  ];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function ar(n) { return Number(n || 0).toLocaleString("fr-FR").replace(/ | /g, " ") + " Ar"; }
  function date(d) {
    var x = new Date(d);
    return x.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) + " " + x.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  }
  function nomLivreur(id) { var l = livreurs.filter(function (x) { return x.user_id === id; })[0]; return l ? (l.nom || l.telephone || "Livreur") : "Livreur"; }
  function badge(s) { return '<span class="statut s-' + esc(s) + '">' + esc(STATUTS[s] || s) + "</span>"; }
  function toast(t) {
    var d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.appendChild(d);
    setTimeout(function () { d.remove(); }, 2600);
  }
  function telInter(t) { var n = String(t || "").replace(/[^0-9]/g, ""); return n.indexOf("0") === 0 ? "261" + n.slice(1) : n; }

  // ---------- API ----------
  function enTetes() {
    return { apikey: C.supabaseKey, Authorization: "Bearer " + (session ? session.access_token : C.supabaseKey), "Content-Type": "application/json" };
  }
  function brut(chemin, opt) {
    opt = opt || {};
    var h = enTetes(); if (opt.prefer) h.Prefer = opt.prefer;
    return fetch(C.supabaseUrl + chemin, { method: opt.method || "GET", headers: h, body: opt.body });
  }
  function api(chemin, opt, deja) {
    return brut(chemin, opt).then(function (r) {
      if (r.status === 401 && session && !deja) return rafraichir().then(function () { return api(chemin, opt, true); });
      return r.text().then(function (t) {
        var data = t ? JSON.parse(t) : null;
        if (!r.ok) throw new Error((data && (data.message || data.msg || data.error_description)) || "Erreur " + r.status);
        return data;
      });
    });
  }
  function garder(s) {
    session = s; s.expire = Date.now() + (s.expires_in || 3600) * 1000;
    localStorage.setItem(CLE, JSON.stringify(s));
  }
  function rafraichir() {
    return fetch(C.supabaseUrl + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST", headers: { apikey: C.supabaseKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session.refresh_token })
    }).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error("Session expirée"); garder(d); }); })
      .catch(function (e) { deconnecter(); throw e; });
  }
  function deconnecter() {
    localStorage.removeItem(CLE); session = null; boutiqueId = null;
    document.getElementById("onglets").hidden = true;
    document.getElementById("deconnexion").hidden = true;
    document.getElementById("qui").textContent = "";
    ecranConnexion();
  }

  // ---------- connexion ----------
  function ecranConnexion(message) {
    app.innerHTML = '<section class="bloc connexion"><h2>Connexion admin</h2>' +
      (message ? '<p class="info alerte">' + esc(message) + "</p>" : "") +
      '<form id="fc"><label class="champ" for="email">E-mail</label><input class="entree" id="email" type="email" autocomplete="username" required>' +
      '<label class="champ" for="mdp">Mot de passe</label><input class="entree" id="mdp" type="password" autocomplete="current-password" minlength="8" required>' +
      '<p class="erreur" id="err"></p><button class="bouton principal" id="go">Se connecter</button>' +
      '<button class="bouton leger" type="button" id="creer">Première fois : créer mon compte</button></form></section>';
    var err = document.getElementById("err");
    function envoyer(inscription) {
      var email = document.getElementById("email").value.trim(), mdp = document.getElementById("mdp").value;
      if (!email || mdp.length < 8) { err.textContent = "E-mail et mot de passe d'au moins 8 caractères."; return; }
      err.textContent = "";
      var url = inscription ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password";
      fetch(C.supabaseUrl + url, { method: "POST", headers: { apikey: C.supabaseKey, "Content-Type": "application/json" }, body: JSON.stringify({ email: email, password: mdp }) })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (x) {
          if (!x.ok) {
            var m = x.d.error_description || x.d.msg || x.d.message || "Connexion impossible";
            if (/invalid login/i.test(m)) m = "E-mail ou mot de passe incorrect.";
            if (/not confirmed/i.test(m)) m = "Compte pas encore activé. Prévenez Claude pour l'activer.";
            if (/already registered/i.test(m)) m = "Ce compte existe déjà : utilisez « Se connecter ».";
            err.textContent = m; return;
          }
          if (inscription && x.d && x.d.identities && x.d.identities.length === 0) {
            err.textContent = "Cet e-mail a déjà un compte. Utilisez « Se connecter » avec son mot de passe, ou créez le compte avec un autre e-mail."; return;
          }
          if (inscription && !x.d.access_token) {
            app.innerHTML = '<section class="bloc connexion"><h2>Compte créé</h2><p>Votre compte <b>' + esc(email) + "</b> est créé. Prévenez Claude : il l'active et vous donne l'accès admin. Ensuite, connectez-vous ici.</p>" +
              '<button class="bouton principal" id="retour">Retour à la connexion</button></section>';
            document.getElementById("retour").onclick = function () { ecranConnexion(); };
            return;
          }
          garder(x.d); demarrer();
        }).catch(function () { err.textContent = "Pas de connexion Internet ?"; });
    }
    document.getElementById("fc").addEventListener("submit", function (e) { e.preventDefault(); envoyer(false); });
    document.getElementById("creer").onclick = function () { envoyer(true); };
  }

  function demarrer() {
    var uid = session.user && session.user.id;
    api("/rest/v1/membres?select=boutique_id,role,boutiques(nom)&role=in.(admin,assistant)&actif=eq.true&user_id=eq." + uid).then(function (m) {
      if (!m || !m.length) { localStorage.removeItem(CLE); session = null; ecranConnexion("Ce compte n'a pas encore l'accès admin. Prévenez Claude."); return; }
      m.sort(function (a, b) { return a.role === "admin" ? -1 : 1; });
      boutiqueId = m[0].boutique_id; if (m[0].boutiques) boutiqueNom = m[0].boutiques.nom;
      role = m[0].role;
      document.querySelectorAll("#onglets button").forEach(function (b) { b.hidden = role !== "admin" && b.dataset.vue !== "live"; });
      if (role !== "admin") vue = "live";
      if (window.DoubiDirect) window.DoubiDirect.ecouter("admin", ["commandes", "produits", "lives", "live_promos"], majDirect, session.access_token, 20000);
      document.getElementById("qui").textContent = (m[0].boutiques ? m[0].boutiques.nom + " · " : "") + (session.user.email || "");
      document.getElementById("onglets").hidden = false;
      document.getElementById("deconnexion").hidden = false;
      return recharger();
    }).catch(function (e) { ecranConnexion(e.message); });
  }

  function recharger() {
    app.innerHTML = '<p class="chargement">Chargement…</p>';
    return Promise.all([
      role === "admin" ? api("/rest/v1/commandes?select=*,commande_articles(nom,prix,prix_normal,quantite)&boutique_id=eq." + boutiqueId + "&order=created_at.desc&limit=500") : Promise.resolve([]),
      api("/rest/v1/produits?select=*,offres(*)&boutique_id=eq." + boutiqueId + "&order=code_live"),
      role === "admin" ? api("/rest/v1/membres?select=user_id,nom,telephone,actif,role&role=in.(livreur,assistant)&boutique_id=eq." + boutiqueId) : Promise.resolve([]),
      chargerLives()
    ]).then(function (r) {
      commandes = r[0] || []; produits = r[1] || [];
      equipe = r[2] || []; livreurs = equipe.filter(function (m) { return m.role === "livreur"; });
      dessiner();
    })
      .catch(function (e) { app.innerHTML = '<p class="erreur-page">Impossible de charger : ' + esc(e.message) + "</p>"; });
  }

  // Mise à jour automatique (toutes les 20 s, et au retour sur l'onglet)
  var dernierIds = null;
  function signature(l) { return l.map(function (c) { return c.id + c.statut + (c.updated_at || ""); }).join("|"); }
  function majDirect() {
    if (!boutiqueId) return;
    if (vue === "live") { rafraichirLive(); return; }
    majAuto();
  }
  function majAuto() {
    if (!boutiqueId || document.hidden || role !== "admin") return;
    if (document.querySelector("dialog[open]")) return;
    var a = document.activeElement;
    if (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) return;
    api("/rest/v1/commandes?select=*,commande_articles(nom,prix,prix_normal,quantite)&boutique_id=eq." + boutiqueId + "&order=created_at.desc&limit=500").then(function (l) {
      l = l || [];
      if (signature(l) === signature(commandes)) return;
      var anciens = {}; commandes.forEach(function (c) { anciens[c.id] = 1; });
      var nouvelles = l.filter(function (c) { return !anciens[c.id]; }).length;
      commandes = l;
      if (vue === "tableau" || vue === "commandes") dessiner();
      if (nouvelles) { toast(nouvelles + " nouvelle(s) commande(s) !"); bip(); }
      if (vue === "live") rafraichirLive();
    }).catch(function () {});
  }
  function bip() {
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)(), o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination); g.gain.value = 0.15; o.start(); o.stop(ctx.currentTime + 0.25);
    } catch (e) {}
  }
  setInterval(majAuto, 20000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) majAuto(); });

  function dessiner() {
    document.querySelectorAll("#onglets button").forEach(function (b) { b.classList.toggle("actif", b.dataset.vue === vue); });
    if (vue === "tableau") vueTableau();
    else if (vue === "commandes") vueCommandes();
    else if (vue === "etiquettes") vueEtiquettes();
    else if (vue === "livreurs") vueLivreurs();
    else if (vue === "live") vueLive();
    else vueProduits();
  }

  // ---------- tableau de bord ----------
  function compter(s) { return commandes.filter(function (c) { return c.statut === s; }).length; }
  function vueTableau() {
    var auj = new Date().toDateString();
    var duJour = commandes.filter(function (c) { return new Date(c.created_at).toDateString() === auj && c.statut !== "annulee" && c.statut !== "jp"; });
    var ventes = duJour.reduce(function (t, c) { return t + c.total; }, 0);
    var encaisse = commandes.filter(function (c) { return c.statut === "livree" && c.mode_paiement === "livraison" && new Date(c.updated_at).toDateString() === auj; })
      .reduce(function (t, c) { return t + (c.argent_encaisse || 0); }, 0);
    var tuiles = [
      ["nouvelle", "À confirmer", compter("nouvelle")], ["confirmee", "À préparer", compter("confirmee")],
      ["preparee", "Prêtes à livrer", compter("preparee")], ["en_livraison", "En livraison", compter("en_livraison")],
      ["retour", "Retours à recevoir", compter("retour")]
    ];
    var h = '<div class="tuiles">' + tuiles.map(function (t) {
      return '<button class="tuile' + (t[2] ? " chaud" : "") + '" data-f="' + t[0] + '"><b>' + t[2] + "</b><span>" + t[1] + "</span></button>";
    }).join("") +
      '<div class="tuile argent"><b>' + ar(ventes) + "</b><span>Commandes du jour (" + duJour.length + ")</span></div>" +
      '<div class="tuile argent"><b>' + ar(encaisse) + "</b><span>Encaissé par le livreur aujourd'hui</span></div>" +
      '<button class="tuile argent' + (aRemettre(null).total ? " chaud" : "") + '" id="tuileRemise"><b>' + ar(aRemettre(null).total) + "</b><span>Argent pas encore remis par le livreur</span></button></div>";
    var bas = produits.filter(function (p) { return p.visible && p.stock <= 3; });
    if (bas.length) h += '<section class="bloc"><h2>Stock bas</h2>' + bas.map(function (p) { return "<p>" + esc(p.nom) + " : <b>" + p.stock + "</b> restant(s)</p>"; }).join("") + "</section>";
    h += '<section class="bloc"><h2>Dernières commandes</h2>' + listeCommandes(commandes.slice(0, 6)) + "</section>";
    app.innerHTML = h;
    document.getElementById("tuileRemise").onclick = function () { vue = "livreurs"; dessiner(); };
    app.querySelectorAll(".tuile[data-f]").forEach(function (b) { b.onclick = function () { filtre = b.dataset.f; vue = "commandes"; dessiner(); }; });
    brancherListe();
  }

  // ---------- commandes ----------
  function listeCommandes(liste) {
    if (!liste.length) return '<p class="vide">Aucune commande ici.</p>';
    return liste.map(function (c) {
      return '<button class="cmd" data-id="' + esc(c.id) + '"><span class="n">' + esc(c.numero) + " · " + esc(c.client_nom) + (c.live_id ? ' <span class="tag-live">LIVE</span>' : "") + '</span><span class="m">' + ar(c.total) + "</span>" +
        '<span class="d">' + date(c.created_at) + " · " + (c.statut === "jp" ? "JP pas encore complété" : esc(c.ville) + " · " + esc(MODES[c.mode_paiement])) + "</span><span>" + badge(c.statut) + "</span></button>";
    }).join("");
  }
  function brancherListe() {
    app.querySelectorAll(".cmd").forEach(function (b) { b.onclick = function () { ouvrirCommande(b.dataset.id); }; });
  }
  function vueCommandes() {
    var h = '<div class="filtres">' + FILTRES.map(function (f) {
      var n = f[2] ? commandes.filter(function (c) { return f[2].indexOf(c.statut) >= 0; }).length : commandes.length;
      return '<button data-f="' + f[0] + '"' + (f[0] === filtre ? ' class="actif"' : "") + ">" + f[1] + " (" + n + ")</button>";
    }).join("") + "</div>";
    var def = FILTRES.filter(function (f) { return f[0] === filtre; })[0] || FILTRES[0];
    var liste = def[2] ? commandes.filter(function (c) { return def[2].indexOf(c.statut) >= 0; }) : commandes;
    h += listeCommandes(liste);
    app.innerHTML = h;
    app.querySelectorAll(".filtres button").forEach(function (b) { b.onclick = function () { filtre = b.dataset.f; dessiner(); }; });
    brancherListe();
  }

  function ouvrirCommande(id) {
    var c = commandes.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    var h = '<div class="f-pad"><h3>' + esc(c.numero) + " " + badge(c.statut) + '</h3><p class="info">' + date(c.created_at) + (c.source ? " · source : " + esc(c.source) : "") + "</p>";
    h += blocFacebook(c) + ficheClient(c);
    h += '<div class="lignes"><div><span>Client</span><span><b>' + esc(c.client_nom) + "</b></span></div><div><span>Téléphone</span><span>" + esc(c.client_tel) + "</span></div>" +
      "<div><span>Livraison</span><span>" + esc(c.ville) + (c.quartier ? ", " + esc(c.quartier) : "") + (c.zone === "province" ? " (taxi-brousse)" : "") + "</span></div>" +
      (c.mot_cadeau ? "<div><span>Mot cadeau</span><span>« " + esc(c.mot_cadeau) + " »</span></div>" : "") + "</div>";
    if (c.client_tel) h += '<div class="contact"><a class="bouton marine" href="tel:' + esc(c.client_tel) + '">Appeler</a><a class="bouton vert" target="_blank" rel="noopener" href="https://wa.me/' + esc(telInter(c.client_tel)) + '">WhatsApp</a></div>';
    if (c.statut === "jp") h += '<p class="info alerte">JP pas encore complété par le client. Lien à lui envoyer : <b>' + esc(lienSite("/j/" + c.token)) + "</b>" + (c.expire_le ? "<br>Annulé tout seul le " + date(c.expire_le) + " s'il ne paie pas." : "") + "</p>";
    h += '<div class="lignes">' + (c.commande_articles || []).map(function (a) { return "<div><span>" + esc(a.quantite) + " × " + esc(a.nom) + "</span><span>" + ar(a.prix * a.quantite) + "</span></div>"; }).join("") +
      "<div><span>Livraison</span><span>" + ar(c.frais_livraison) + "</span></div><div><span><b>Total</b></span><span><b>" + ar(c.total) + "</b></span></div>" +
      (remise(c) ? "<div><span>Remise live accordée</span><span>" + ar(remise(c)) + "</span></div>" : "") +
      "<div><span>Paiement</span><span>" + esc(MODES[c.mode_paiement]) + (c.reference_paiement ? " · réf. " + esc(c.reference_paiement) : "") + "</span></div>" +
      (c.argent_encaisse != null ? "<div><span>Encaissé</span><span>" + ar(c.argent_encaisse) + "</span></div>" : "") +
      (c.statut === "livree" && c.argent_encaisse > 0 ? "<div><span>Argent remis à l'admin</span><span>" + (c.argent_remis_le ? '<b style="color:var(--vert)">✓ le ' + new Date(c.argent_remis_le).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + "</b>" : '<b style="color:var(--rouge)">Pas encore</b>') + "</span></div>" : "") +
      (c.motif_retour ? "<div><span>Motif du retour</span><span>" + esc(c.motif_retour) + "</span></div>" : "") +
      (c.livreur_id ? "<div><span>Livreur</span><span>" + esc(nomLivreur(c.livreur_id)) + "</span></div>" : "") +
      (c.reporte_le ? "<div><span>Reportée</span><span>" + date(c.reporte_le) + "</span></div>" : "") +
      (c.note_livreur ? "<div><span>Note du livreur</span><span>" + esc(c.note_livreur) + "</span></div>" : "") +
      (c.photo_preuve ? '<div><span>Photo</span><span><button class="lien" id="voirPhoto">Voir la photo</button></span></div>' : "") + "</div>";
    h += '<div class="actions" id="actions">' + actions(c) + '</div><p class="erreur" id="fErr"></p></div>';
    fContenu.innerHTML = h;
    brancherActions(c);
    var vp = document.getElementById("voirPhoto");
    if (vp) vp.onclick = function () {
      D.lienPhotoPrivee(C, session.access_token, "preuves", c.photo_preuve).then(function (u) { window.open(u, "_blank"); }).catch(function (e) { toast(e.message); });
    };
    if (!fen.open) { if (fen.showModal) fen.showModal(); else fen.setAttribute("open", ""); }
  }

  function actions(c) {
    var s = c.statut, h = "";
    if (s === "nouvelle") {
      if (c.mode_paiement === "livraison") h += '<button class="bouton vert" data-s="confirmee">Confirmer la commande (paiement à la livraison)</button>';
      else h += '<div class="petit-form"><input class="entree" id="ref" placeholder="Réf. du paiement (facultatif)"><button class="bouton vert" data-s="confirmee" data-champ="ref">Paiement reçu</button></div>';
      h += '<button class="bouton rouge-leger" data-s="annulee" data-ok="Annuler cette commande ? Le stock sera remis.">Annuler la commande</button>';
    } else if (s === "confirmee") {
      h += '<button class="bouton marine" data-s="preparee">Colis préparé</button>';
      h += '<button class="bouton rouge-leger" data-s="annulee" data-ok="Annuler cette commande ? Le stock sera remis.">Annuler la commande</button>';
    } else if (s === "preparee") {
      var actifs = livreurs.filter(function (l) { return l.actif; });
      if (actifs.length > 1) h += '<div class="petit-form"><select class="entree" id="livreur">' + actifs.map(function (l) { return '<option value="' + esc(l.user_id) + '">' + esc(l.nom || l.telephone || "Livreur") + "</option>"; }).join("") + '</select><button class="bouton marine" data-s="en_livraison" data-livreur="livreur">Remis au livreur</button></div>';
      else h += '<button class="bouton marine" data-s="en_livraison">Remis au livreur' + (actifs.length ? " (" + esc(actifs[0].nom || "livreur") + ")" : "") + "</button>" + (actifs.length ? "" : '<p class="info">Aucun livreur activé : la commande ne s\'affichera dans aucune app livreur. Onglet « Livreurs » pour en ajouter.</p>');
      h += '<button class="bouton leger" data-s="confirmee">Revenir à « confirmée »</button>';
      h += '<button class="bouton rouge-leger" data-s="annulee" data-ok="Annuler cette commande ? Le stock sera remis.">Annuler la commande</button>';
    } else if (s === "en_livraison") {
      if (c.mode_paiement === "livraison") h += '<div class="petit-form"><input class="entree" id="montant" inputmode="numeric" value="' + c.total + '"><button class="bouton vert" data-s="livree" data-montant="montant">Livrée, argent reçu</button></div>';
      else h += '<button class="bouton vert" data-s="livree">Livrée</button>';
      h += '<div class="petit-form"><select class="entree" id="motif"><option>Refus du client</option><option>Client absent</option><option>Client injoignable</option><option>Mauvaise adresse</option></select><button class="bouton rouge-leger" data-s="retour" data-champ="motif">Retour</button></div>';
      h += '<button class="bouton leger" data-s="preparee">Reporter (remettre en « préparée »)</button>';
    } else if (s === "retour") {
      h += '<button class="bouton vert" data-s="retour_recu" data-stock="1">Colis revenu en bon état : remettre en stock</button>';
      h += '<button class="bouton rouge-leger" data-s="retour_recu" data-stock="0" data-ok="Le produit est abîmé : il ne sera PAS remis en stock. Continuer ?">Colis revenu abîmé : ne pas remettre en stock</button>';
    } else if (s === "livree" && c.argent_encaisse > 0 && !c.argent_remis_le && c.livreur_id) {
      h += '<button class="bouton vert" id="recuArgent">J\'ai reçu ' + ar(c.argent_encaisse) + " du livreur (espèces)</button>";
    } else {
      h += '<p class="info">Aucune action : commande terminée.</p>';
    }
    return h;
  }

  function brancherActions(c) {
    var recu = document.getElementById("recuArgent");
    if (recu) recu.onclick = function () {
      if (!window.confirm("Confirmer que tu as reçu " + ar(c.argent_encaisse) + " en espèces pour " + c.numero + " ?")) return;
      recu.disabled = true;
      api("/rest/v1/rpc/confirmer_remise", { method: "POST", body: JSON.stringify({ p_livreur: c.livreur_id, p_commandes: [c.id] }) })
        .then(function () { toast(c.numero + " : argent reçu"); return recharger().then(function () { ouvrirCommande(c.id); }); })
        .catch(function (e) { recu.disabled = false; document.getElementById("fErr").textContent = e.message; });
    };
    fContenu.querySelectorAll("button[data-s]").forEach(function (b) {
      b.onclick = function () {
        if (b.dataset.ok && !window.confirm(b.dataset.ok)) return;
        var corps = { p_commande: c.id, p_statut: b.dataset.s };
        if (b.dataset.champ) { var v = document.getElementById(b.dataset.champ).value.trim(); if (v) corps.p_info = v; }
        if (b.dataset.montant) corps.p_montant = parseInt(document.getElementById(b.dataset.montant).value.replace(/[^0-9]/g, ""), 10) || 0;
        if (b.dataset.stock) corps.p_remettre_stock = b.dataset.stock === "1";
        if (b.dataset.livreur) corps.p_livreur = document.getElementById(b.dataset.livreur).value;
        b.disabled = true;
        api("/rest/v1/rpc/changer_statut", { method: "POST", body: JSON.stringify(corps) }).then(function () {
          toast(c.numero + " : " + STATUTS[corps.p_statut]);
          return recharger().then(function () { ouvrirCommande(c.id); });
        }).catch(function (e) { b.disabled = false; document.getElementById("fErr").textContent = e.message; });
      };
    });
  }

  // ---------- produits et stock ----------
  function vueProduits() {
    var tete = '<div class="live-liens"><button class="bouton principal" id="nouveauProduit">+ Nouveau produit</button></div>';
    if (!produits.length) { app.innerHTML = tete + '<p class="vide">Aucun produit.</p>'; document.getElementById("nouveauProduit").onclick = formNouveauProduit; return; }
    app.innerHTML = tete + produits.map(function (p) {
      var img = (p.photos_reelles && p.photos_reelles[0]) || (p.photos && p.photos[0]) || "img/logo.jpg";
      var offres = (p.offres || []).sort(function (a, b) { return a.ordre - b.ordre; });
      return '<section class="bloc" data-p="' + esc(p.id) + '"><div class="produit-ligne"><img alt="" src="' + esc(img) + '"><div>' +
        '<h2><span class="code-jp">JP' + esc(p.code_live) + "</span> " + esc(p.nom) + '</h2><div><span class="stock' + (p.stock ? "" : " zero") + '">' + p.stock + "</span> en stock</div>" +
        '<div class="lien-produit"><code>' + esc(lienSite("/p/" + (p.code_live || p.slug))) + '</code> <button class="bouton marine btn-copier">Copier le lien</button></div>' +
        '<div class="petit-form"><input class="entree code-l" inputmode="numeric" value="' + esc(p.code_live || "") + '" title="Numéro JP" style="max-width:80px"><input class="entree surnoms" value="' + esc((p.surnoms || []).join(", ")) + '" placeholder="Surnoms : bobon, bob"><button class="bouton leger btn-code">Enregistrer</button></div>' +
        '<label class="interrupteur"><input type="checkbox" class="visible"' + (p.visible ? " checked" : "") + "> En vente sur la boutique</label></div></div>" +
        '<p class="info">Photos réelles (prises par toi) :</p><div class="photos-reelles">' + (p.photos_reelles || []).map(function (u, i) {
          return '<div class="ph"><img alt="" src="' + esc(u) + '"><button class="suppr" data-i="' + i + '" aria-label="Supprimer">×</button></div>';
        }).join("") + '<label class="ph ajout">+ Photo<input type="file" accept="image/*" class="ajout-photo" hidden></label></div>' +
        '<div class="petit-form"><input class="entree arrivage" inputmode="numeric" placeholder="Quantité reçue"><button class="bouton vert btn-arrivage">+ Ajouter au stock</button></div>' +
        (offres.length ? '<p class="info">Prix des offres :</p>' + offres.map(function (o) {
          return '<div class="offre-prix"><span>' + esc(o.nom) + (o.unites > 1 ? " (" + o.unites + " pièces)" : "") + '</span><input class="prix" data-o="' + esc(o.id) + '" inputmode="numeric" value="' + o.prix + '"> Ar</div>';
        }).join("") + '<button class="bouton leger btn-prix">Enregistrer les prix</button>' : "") +
        '<button class="bouton leger btn-histo">Voir l\'historique du stock</button></section>';
    }).join("");

    document.getElementById("nouveauProduit").onclick = formNouveauProduit;
    app.querySelectorAll("section[data-p]").forEach(function (sec) {
      var id = sec.dataset.p;
      var pp = produits.filter(function (x) { return x.id === id; })[0];
      sec.querySelector(".btn-copier").onclick = function () { copier(lienSite("/p/" + (pp.code_live || pp.slug)), "Lien du produit copié"); };
      sec.querySelector(".btn-code").onclick = function () {
        var code = parseInt(sec.querySelector(".code-l").value, 10) || null;
        var sur = sec.querySelector(".surnoms").value.split(",").map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
        api("/rest/v1/produits?id=eq." + id, { method: "PATCH", body: JSON.stringify({ code_live: code, surnoms: sur }) })
          .then(function () { toast("Numéro et surnoms enregistrés"); return recharger(); })
          .catch(function (x) { toast(/duplicate|unique/i.test(x.message) ? "Ce numéro est déjà pris" : x.message); });
      };
      sec.querySelector(".visible").onchange = function (e) {
        api("/rest/v1/produits?id=eq." + id, { method: "PATCH", body: JSON.stringify({ visible: e.target.checked }) })
          .then(function () { toast(e.target.checked ? "Produit en vente" : "Produit caché"); return recharger(); })
          .catch(function (x) { toast(x.message); });
      };
      sec.querySelector(".btn-arrivage").onclick = function () {
        var q = parseInt(sec.querySelector(".arrivage").value, 10);
        if (!q || q < 1) { toast("Indiquez une quantité"); return; }
        api("/rest/v1/rpc/entree_stock", { method: "POST", body: JSON.stringify({ p_produit: id, p_quantite: q }) })
          .then(function (n) { toast("Stock : " + n); return recharger(); }).catch(function (x) { toast(x.message); });
      };
      var bp = sec.querySelector(".btn-prix");
      if (bp) bp.onclick = function () {
        var maj = Array.prototype.map.call(sec.querySelectorAll(".prix"), function (i) {
          var v = parseInt(i.value.replace(/[^0-9]/g, ""), 10);
          return api("/rest/v1/offres?id=eq." + i.dataset.o, { method: "PATCH", body: JSON.stringify({ prix: v }) });
        });
        Promise.all(maj).then(function () { toast("Prix enregistrés"); return recharger(); }).catch(function (x) { toast(x.message); });
      };
      sec.querySelector(".btn-histo").onclick = function () { historique(id); };
      var prod = produits.filter(function (x) { return x.id === id; })[0];
      sec.querySelector(".ajout-photo").onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        toast("Envoi de la photo…");
        var chemin = boutiqueId + "/" + id + "/" + Date.now() + ".jpg";
        D.reduireImage(f).then(function (b) { return D.envoyerPhoto(C, session.access_token, "produits", chemin, b); })
          .then(function () {
            var liste = (prod.photos_reelles || []).concat([D.urlPublique(C, "produits", chemin)]);
            return api("/rest/v1/produits?id=eq." + id, { method: "PATCH", body: JSON.stringify({ photos_reelles: liste }) });
          }).then(function () { toast("Photo ajoutée"); return recharger(); }).catch(function (x) { toast(x.message); });
      };
      sec.querySelectorAll(".suppr").forEach(function (b) {
        b.onclick = function () {
          if (!window.confirm("Retirer cette photo de la page produit ?")) return;
          var liste = (prod.photos_reelles || []).filter(function (_, i) { return i !== +b.dataset.i; });
          api("/rest/v1/produits?id=eq." + id, { method: "PATCH", body: JSON.stringify({ photos_reelles: liste }) })
            .then(function () { toast("Photo retirée"); return recharger(); }).catch(function (x) { toast(x.message); });
        };
      });
    });
  }

  function historique(id) {
    var p = produits.filter(function (x) { return x.id === id; })[0];
    var RAISONS = { arrivage: "Arrivage", vente: "Vente", annulation: "Annulation", retour_recu: "Retour reçu", correction: "Correction" };
    api("/rest/v1/mouvements_stock?select=*,commandes(numero)&produit_id=eq." + id + "&order=created_at.desc&limit=30").then(function (m) {
      fContenu.innerHTML = '<div class="f-pad"><h3>Historique : ' + esc(p.nom) + '</h3><div class="histo">' +
        (m.length ? m.map(function (x) {
          return "<div><span>" + date(x.created_at) + " · " + esc(RAISONS[x.raison] || x.raison) + (x.commandes ? " " + esc(x.commandes.numero) : "") + '</span><span class="' + (x.quantite > 0 ? "plus" : "moins") + '">' + (x.quantite > 0 ? "+" : "") + x.quantite + "</span></div>";
        }).join("") : '<p class="vide">Aucun mouvement.</p>') + "</div></div>";
      if (!fen.open) { if (fen.showModal) fen.showModal(); else fen.setAttribute("open", ""); }
    }).catch(function (x) { toast(x.message); });
  }

  // ---------- étiquettes ----------
  function largeur() { return localStorage.getItem("doubi_largeur") || "58"; }
  function vueEtiquettes() {
    var aImprimer = commandes.filter(function (c) { return c.statut === "confirmee" || c.statut === "preparee"; });
    var h = '<section class="bloc"><h2>Imprimante</h2><div class="deux">' + ["58", "80"].map(function (w) {
      return '<label class="choix"><input type="radio" name="largeur" value="' + w + '"' + (largeur() === w ? " checked" : "") + '><span class="t"><b>' + w + " mm</b><small>" + (w === "58" ? "petit rouleau" : "grand rouleau") + "</small></span></label>";
    }).join("") + '</div><p class="info">Étiquette colis : ' + (largeur() === "58" ? "58 × 80 mm" : "80 × 100 mm") + " · étiquette produit : " + (largeur() === "58" ? "58 × 30 mm" : "80 × 40 mm") + ".</p></section>";
    h += '<section class="bloc"><h2>Étiquettes colis</h2>';
    if (!aImprimer.length) h += '<p class="vide">Aucune commande confirmée à préparer.</p>';
    else {
      h += '<p class="info">Commandes confirmées ou préparées :</p>' + aImprimer.map(function (c) {
        return '<label class="choix"><input type="checkbox" class="sel-cmd" value="' + esc(c.id) + '"' + (c.statut === "confirmee" ? " checked" : "") + '><span class="t"><b>' + esc(c.numero) + " · " + esc(c.client_nom) + "</b><small>" + esc(c.ville) + " · " + (c.mode_paiement === "livraison" ? "à encaisser " + ar(c.total) : "déjà payé") + "</small></span>" + badge(c.statut) + "</label>";
      }).join("");
      h += '<button class="bouton principal" id="impColis">Imprimer les étiquettes cochées</button>';
      h += '<button class="bouton leger" id="marquer">Marquer les commandes cochées comme « préparées »</button>';
    }
    h += "</section>";
    h += '<section class="bloc"><h2>Étiquettes produit</h2><div class="petit-form"><select class="entree" id="selProd">' + produits.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.nom) + "</option>";
    }).join("") + '</select><input class="entree" id="nbEtq" inputmode="numeric" value="1" style="max-width:80px"></div>' +
      '<button class="bouton principal" id="impProd">Imprimer</button></section>';
    h += '<section class="bloc"><h2>Aperçu</h2><div class="apercu" id="apercu"></div></section>';
    app.innerHTML = h;

    function choisies() {
      var ids = Array.prototype.map.call(app.querySelectorAll(".sel-cmd:checked"), function (i) { return i.value; });
      return commandes.filter(function (c) { return ids.indexOf(c.id) >= 0; });
    }
    function produitChoisi() {
      var p = produits.filter(function (x) { return x.id === document.getElementById("selProd").value; })[0];
      var prix = Math.min.apply(null, (p.offres || []).map(function (o) { return o.prix; }).concat([Infinity]));
      return { p: p, prix: isFinite(prix) ? prix : 0, n: Math.max(1, Math.min(100, parseInt(document.getElementById("nbEtq").value, 10) || 1)) };
    }
    function apercu() {
      var c = choisies();
      document.getElementById("apercu").innerHTML = c.length ? D.etiquettesColis(c.slice(0, 1), boutiqueNom, largeur()) : (produits.length ? D.etiquettesProduit(produitChoisi().p, produitChoisi().prix, 1, largeur()) : "");
    }
    app.querySelectorAll('input[name="largeur"]').forEach(function (i) { i.onchange = function () { localStorage.setItem("doubi_largeur", i.value); vueEtiquettes(); }; });
    app.querySelectorAll(".sel-cmd").forEach(function (i) { i.onchange = apercu; });
    var b1 = document.getElementById("impColis");
    if (b1) b1.onclick = function () { var c = choisies(); if (!c.length) { toast("Cochez au moins une commande"); return; } D.imprimer(D.etiquettesColis(c, boutiqueNom, largeur()), largeur(), "colis"); };
    var b2 = document.getElementById("marquer");
    if (b2) b2.onclick = function () {
      var c = choisies().filter(function (x) { return x.statut === "confirmee"; });
      if (!c.length) { toast("Aucune commande confirmée cochée"); return; }
      Promise.all(c.map(function (x) { return api("/rest/v1/rpc/changer_statut", { method: "POST", body: JSON.stringify({ p_commande: x.id, p_statut: "preparee" }) }); }))
        .then(function () { toast(c.length + " commande(s) préparée(s)"); return recharger(); }).catch(function (x) { toast(x.message); });
    };
    document.getElementById("selProd").onchange = apercu;
    document.getElementById("impProd").onclick = function () { var x = produitChoisi(); D.imprimer(D.etiquettesProduit(x.p, x.prix, x.n, largeur()), largeur(), "produit"); };
    apercu();
  }

  // ---------- livreurs ----------
  // Argent encaissé par un livreur et pas encore remis à l'admin (uid null = tous)
  function aRemettre(uid) {
    var l = commandes.filter(function (c) {
      return c.statut === "livree" && (c.argent_encaisse || 0) > 0 && !c.argent_remis_le && (!uid || c.livreur_id === uid);
    });
    return { liste: l, total: l.reduce(function (t, c) { return t + c.argent_encaisse; }, 0) };
  }

  function vueLivreurs() {
    var h = '<section class="bloc"><h2>Livreurs</h2>';
    h += livreurs.length ? livreurs.map(function (l) {
      var enCours = commandes.filter(function (c) { return c.livreur_id === l.user_id && c.statut === "en_livraison"; }).length;
      var auj = new Date().toDateString();
      var argent = commandes.filter(function (c) { return c.livreur_id === l.user_id && c.statut === "livree" && new Date(c.updated_at).toDateString() === auj; })
        .reduce(function (t, c) { return t + (c.argent_encaisse || 0); }, 0);
      return '<div class="lignes"><div><span><b>' + esc(l.nom || "Livreur") + "</b> " + esc(l.telephone || "") + "</span><span>" + (l.actif ? "actif" : "désactivé") + "</span></div>" +
        "<div><span>En livraison maintenant</span><span>" + enCours + "</span></div><div><span>Encaissé aujourd'hui</span><span>" + ar(argent) + "</span></div>" +
        blocRemise(l) +
        '<div><span></span><span><button class="lien basculer" data-u="' + esc(l.user_id) + '" data-a="' + (l.actif ? "0" : "1") + '">' + (l.actif ? "Désactiver" : "Réactiver") + "</button></span></div></div>";
    }).join("") : '<p class="vide">Aucun livreur pour l\'instant.</p>';
    h += "</section>";
    h += '<section class="bloc"><h2>Ajouter un livreur ou un assistant live</h2><ol class="info"><li>Le livreur ouvre <b>livreur.html</b> (l\'assistant ouvre <b>admin.html</b>) et crée son compte (e-mail + mot de passe).</li><li>Tu tapes ici son e-mail et tu cliques « Activer ».</li></ol>' +
      '<label class="champ" for="lEmail">Son e-mail</label><input class="entree" id="lEmail" type="email">' +
      '<div class="deux"><div><label class="champ" for="lNom">Nom</label><input class="entree" id="lNom"></div><div><label class="champ" for="lTel">Téléphone</label><input class="entree" id="lTel" type="tel"></div></div>' +
      '<label class="champ" for="lRole">Rôle</label><select class="entree" id="lRole"><option value="livreur">Livreur (app livreur)</option><option value="assistant">Assistant live (onglet Live seulement, sans les montants)</option></select>' +
      '<p class="erreur" id="lErr"></p><button class="bouton principal" id="lActiver">Activer</button></section>';
    var assistants = equipe.filter(function (m) { return m.role === "assistant"; });
    if (assistants.length) h += '<section class="bloc"><h2>Assistants live</h2>' + assistants.map(function (a) {
      return '<div class="lignes"><div><span><b>' + esc(a.nom || "Assistant") + "</b> " + esc(a.telephone || "") + "</span><span>" + (a.actif ? "actif" : "désactivé") +
        ' <button class="lien basculer" data-u="' + esc(a.user_id) + '" data-a="' + (a.actif ? "0" : "1") + '">' + (a.actif ? "Désactiver" : "Réactiver") + "</button></span></div></div>";
    }).join("") + '<p class="info">L\'assistant se connecte sur la page admin avec son propre compte.</p></section>';
    app.innerHTML = h;
    document.getElementById("lActiver").onclick = function () {
      var e = document.getElementById("lEmail").value.trim();
      if (!e) { document.getElementById("lErr").textContent = "Indiquez l'e-mail du livreur."; return; }
      api("/rest/v1/rpc/activer_membre", { method: "POST", body: JSON.stringify({ p_email: e, p_role: document.getElementById("lRole").value, p_nom: document.getElementById("lNom").value.trim() || null, p_telephone: document.getElementById("lTel").value.trim() || null }) })
        .then(function () { toast("Compte activé"); return recharger(); })
        .catch(function (x) { document.getElementById("lErr").textContent = x.message; });
    };
    app.querySelectorAll(".remise").forEach(function (b) {
      b.onclick = function () {
        var r = aRemettre(b.dataset.u);
        if (!r.liste.length) return;
        if (!window.confirm("Confirmer que tu as reçu " + ar(r.total) + " en espèces de ce livreur ?")) return;
        b.disabled = true;
        api("/rest/v1/rpc/confirmer_remise", { method: "POST", body: JSON.stringify({ p_livreur: b.dataset.u, p_commandes: r.liste.map(function (c) { return c.id; }) }) })
          .then(function (x) { toast("Reçu : " + ar(x.total) + " (" + x.commandes + " commande(s))"); return recharger(); })
          .catch(function (x) { b.disabled = false; toast(x.message); });
      };
    });
    app.querySelectorAll(".basculer").forEach(function (b) {
      b.onclick = function () {
        api("/rest/v1/membres?user_id=eq." + b.dataset.u + "&boutique_id=eq." + boutiqueId, { method: "PATCH", body: JSON.stringify({ actif: b.dataset.a === "1" }) })
          .then(function () { toast("Enregistré"); return recharger(); }).catch(function (x) { toast(x.message); });
      };
    });
  }

  function blocRemise(l) {
    var r = aRemettre(l.user_id);
    if (!r.liste.length) return '<div><span>Argent à remettre</span><span class="ok">0 Ar ✓ tout est remis</span></div>';
    return '<div><span><b>Argent à remettre</b></span><span><b class="rouge">' + ar(r.total) + "</b></span></div>" +
      r.liste.map(function (c) {
        return '<div class="detail-remise"><span>' + esc(c.numero) + " · " + esc(c.client_nom) + " · " + new Date(c.updated_at).toLocaleDateString("fr-FR") + "</span><span>" + ar(c.argent_encaisse) + "</span></div>";
      }).join("") +
      '<div><span></span><span><button class="bouton vert remise" data-u="' + esc(l.user_id) + '">J\'ai reçu ' + ar(r.total) + " en espèces</button></span></div>";
  }

  // ---------- liens, client, Facebook ----------
  function lienSite(chemin) { return (location.protocol === "file:" ? "https://doubi-shop.onrender.com" : location.origin) + chemin; }
  function copier(texte, message) {
    var ok = function () { toast(message || "Copié"); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(texte).then(ok, function () { window.prompt("Copiez ce texte :", texte); });
    else window.prompt("Copiez ce texte :", texte);
  }
  function remise(c) { return (c.commande_articles || []).reduce(function (t, a) { return t + (a.prix_normal && a.prix_normal > a.prix ? (a.prix_normal - a.prix) * a.quantite : 0); }, 0); }
  function urlFacebook(v) {
    v = String(v || "").trim(); if (!v) return null;
    if (/^https?:\/\//i.test(v)) return v;
    if (/^(www\.|m\.)?facebook\.com\//i.test(v) || /^fb\.com\//i.test(v)) return "https://" + v;
    return "https://www.facebook.com/search/people/?q=" + encodeURIComponent(v);
  }
  function blocFacebook(c) {
    var h = "", fb = c.lien_facebook || c.pseudo_facebook;
    if (fb) h += '<a class="bouton fb" target="_blank" rel="noopener" href="' + esc(urlFacebook(fb)) + '">Voir le profil Facebook : ' + esc(fb.replace(/^https?:\/\/(www\.)?/, "")) + "</a>";
    if (c.lien_commentaire) h += '<a class="bouton leger" target="_blank" rel="noopener" href="' + esc(urlFacebook(c.lien_commentaire)) + '">Ouvrir le commentaire du live</a>';
    return h;
  }
  function ficheClient(c) {
    var tel = (c.client_tel || "").replace(/[^0-9]/g, "").slice(-9), fb = (c.lien_facebook || "").toLowerCase(), ps = (c.pseudo_facebook || "").toLowerCase();
    var autres = commandes.filter(function (x) {
      if (x.id === c.id) return false;
      var t = (x.client_tel || "").replace(/[^0-9]/g, "").slice(-9);
      return (tel && t === tel) || (fb && (x.lien_facebook || "").toLowerCase() === fb) || (ps && (x.pseudo_facebook || "").toLowerCase() === ps);
    });
    var tout = autres.concat([c]);
    var livrees = tout.filter(function (x) { return x.statut === "livree"; });
    var refus = tout.filter(function (x) { return x.statut === "retour" || x.statut === "retour_recu"; }).length;
    var jpPerdus = tout.filter(function (x) { return x.statut === "annulee" && /JP/.test(x.motif_retour || ""); }).length;
    var depense = livrees.reduce(function (t, x) { return t + x.total; }, 0);
    var pastille = refus >= 2 || jpPerdus >= 2 ? '<span class="pastille rouge">À vérifier</span>' : livrees.length >= 2 ? '<span class="pastille verte">Bon client</span>' : autres.length ? "" : '<span class="pastille">Nouveau client</span>';
    return '<div class="fiche-client"><div class="fc-titre">Fiche client ' + pastille + "</div>" +
      "<div>" + tout.length + " commande(s) · " + livrees.length + " livrée(s) · " + refus + " refus · " + jpPerdus + " JP non payé(s) · dépensé " + ar(depense) + "</div>" +
      (autres.length ? '<div class="fc-liste">' + autres.slice(0, 6).map(function (x) { return '<button class="lien autre-cmd" data-id="' + esc(x.id) + '">' + esc(x.numero) + "</button> " + badge(x.statut); }).join(" · ") + "</div>" : "") + "</div>";
  }
  fContenu.addEventListener("click", function (e) { var b = e.target.closest(".autre-cmd"); if (b) ouvrirCommande(b.dataset.id); });

  // ---------- nouveau produit ----------
  function formNouveauProduit() {
    var prochain = produits.reduce(function (m, p) { return Math.max(m, p.code_live || 0); }, 0) + 1;
    fContenu.innerHTML = '<div class="f-pad"><h3>Nouveau produit</h3>' +
      '<label class="champ" for="npNom">Nom</label><input class="entree" id="npNom" maxlength="80" placeholder="Ex. Sac à dos pliable">' +
      '<label class="champ" for="npAcc">Petite phrase <small>(facultatif)</small></label><input class="entree" id="npAcc" maxlength="120" placeholder="Ex. Le cadeau pratique">' +
      '<label class="champ" for="npDesc">Description <small>(facultatif)</small></label><textarea class="entree" id="npDesc" rows="2" maxlength="600"></textarea>' +
      '<div class="deux"><div><label class="champ" for="npCode">Numéro (JP)</label><input class="entree" id="npCode" inputmode="numeric" value="' + prochain + '"></div>' +
      '<div><label class="champ" for="npSur">Surnoms <small>(virgules)</small></label><input class="entree" id="npSur" placeholder="bobon, bob"></div></div>' +
      '<label class="champ" for="npStock">Stock reçu</label><input class="entree" id="npStock" inputmode="numeric" value="0">' +
      '<p class="info">Prix (une ligne par offre) :</p><div id="npOffres"></div><button class="lien" id="npPlus" type="button">+ Ajouter une offre</button>' +
      '<p class="erreur" id="npErr"></p><button class="bouton principal" id="npOk">Créer le produit</button>' +
      '<p class="info">Les photos s\'ajoutent ensuite dans la fiche du produit.</p></div>';
    var zone = document.getElementById("npOffres");
    function ligne(nom, prix) {
      var d = document.createElement("div"); d.className = "offre-prix";
      d.innerHTML = '<input class="entree np-o-nom" placeholder="Nom de l\'offre" value="' + esc(nom) + '"><input class="np-o-prix" inputmode="numeric" placeholder="Prix" value="' + esc(prix) + '"> Ar';
      zone.appendChild(d);
    }
    ligne("Prix unique", "");
    document.getElementById("npPlus").onclick = function () { ligne("", ""); };
    document.getElementById("npOk").onclick = function () {
      var err = document.getElementById("npErr");
      var offres = Array.prototype.map.call(zone.querySelectorAll(".offre-prix"), function (d) {
        return { nom: d.querySelector(".np-o-nom").value.trim(), prix: parseInt(d.querySelector(".np-o-prix").value.replace(/[^0-9]/g, ""), 10) || 0 };
      }).filter(function (o) { return o.prix > 0; });
      var nom = document.getElementById("npNom").value.trim();
      if (nom.length < 2) { err.textContent = "Indiquez le nom du produit."; return; }
      if (!offres.length) { err.textContent = "Indiquez au moins un prix."; return; }
      this.disabled = true;
      var bouton = this;
      api("/rest/v1/rpc/creer_produit", { method: "POST", body: JSON.stringify({
        p_nom: nom, p_accroche: document.getElementById("npAcc").value, p_description: document.getElementById("npDesc").value,
        p_code: parseInt(document.getElementById("npCode").value, 10) || null,
        p_surnoms: document.getElementById("npSur").value.split(",").map(function (x) { return x.trim(); }).filter(Boolean),
        p_stock: parseInt(document.getElementById("npStock").value, 10) || 0, p_offres: offres }) })
        .then(function (r) {
          fen.close(); toast("Produit créé : JP" + r.code);
          copier(lienSite("/p/" + r.code), "Produit JP" + r.code + " créé, lien copié");
          return recharger();
        }).catch(function (x) { bouton.disabled = false; err.textContent = x.message; });
    };
    if (!fen.open) { if (fen.showModal) fen.showModal(); else fen.setAttribute("open", ""); }
  }

  // ---------- live ----------
  function chargerLives() {
    return api("/rest/v1/lives?select=*&boutique_id=eq." + boutiqueId + "&order=debut.desc&limit=30").then(function (l) {
      lives = l || [];
      var enCours = liveEnCours();
      return enCours ? Promise.all([
        api("/rest/v1/live_promos?select=*&live_id=eq." + enCours.id),
        api("/rest/v1/rpc/jp_du_live", { method: "POST", body: JSON.stringify({ p_live: enCours.id }) })
      ]).then(function (r) { promosLive = r[0] || []; jpLive = r[1] || []; }) : (promosLive = [], jpLive = []);
    }).catch(function () { lives = []; });
  }
  function liveEnCours() { return lives.filter(function (l) { return l.statut === "en_cours"; })[0]; }
  function produitParId(id) { return produits.filter(function (p) { return p.id === id; })[0]; }
  function promoDe(offreId) { return promosLive.filter(function (p) { return p.offre_id === offreId; })[0]; }
  function textePromo(o, pr) {
    if (!pr) return "";
    var px = pr.prix_promo || Math.round(o.prix * (100 - pr.remise_pct) / 100 / 100) * 100;
    var fin = pr.fin ? (new Date(pr.fin) < new Date() ? " · terminée" : " · jusqu'à " + new Date(pr.fin).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })) : " · pendant le live";
    return ar(px) + (pr.remise_pct && !pr.prix_promo ? " (-" + pr.remise_pct + " %)" : "") + (pr.quantite_max ? " · " + pr.vendus + "/" + pr.quantite_max + " vendus" : "") + fin;
  }
  function bilan(l) {
    var cs = commandes.filter(function (c) { return c.live_id === l.id; });
    var ok = cs.filter(function (c) { return c.statut !== "jp" && c.statut !== "annulee"; });
    return { total: cs.length, jp: cs.filter(function (c) { return c.statut === "jp"; }).length, ok: ok.length,
      annules: cs.filter(function (c) { return c.statut === "annulee"; }).length,
      ventes: ok.reduce(function (t, c) { return t + c.total; }, 0), remise: ok.reduce(function (t, c) { return t + remise(c); }, 0) };
  }

  function vueLive() {
    var l = liveEnCours();
    if (!l) {
      var h = '<section class="bloc"><h2>Démarrer un live</h2><p class="info">Quand le live commence, la page <b>' + esc(lienSite("/jp")) + "</b> affiche les gros boutons JP en direct.</p>" +
        '<div class="petit-form"><input class="entree" id="lvTitre" placeholder="Titre (ex. Live Noël)"><button class="bouton principal" id="lvGo">Démarrer le live</button></div></section>';
      if (role === "admin") {
        h += '<section class="bloc"><h2>Lives passés</h2>' + (lives.length ? lives.map(function (x) {
          var b = bilan(x);
          return '<div class="lignes"><div><span><b>' + esc(x.titre) + "</b></span><span>" + date(x.debut) + "</span></div>" +
            "<div><span>JP + commandes</span><span>" + b.total + "</span></div><div><span>Commandes validées</span><span>" + b.ok + "</span></div>" +
            "<div><span>Annulés / expirés</span><span>" + b.annules + "</span></div><div><span>Ventes</span><span><b>" + ar(b.ventes) + "</b></span></div>" +
            "<div><span>Remise live accordée</span><span>" + ar(b.remise) + "</span></div></div>";
        }).join("") : '<p class="vide">Aucun live pour l\'instant.</p>') + "</section>";
      }
      app.innerHTML = h;
      document.getElementById("lvGo").onclick = function () {
        api("/rest/v1/rpc/demarrer_live", { method: "POST", body: JSON.stringify({ p_titre: document.getElementById("lvTitre").value }) })
          .then(function () { toast("Live démarré"); return recharger(); }).catch(function (x) { toast(x.message); });
      };
      return;
    }
    var h = '<section class="bloc live-tete"><div><span class="point-live"></span> <b>EN DIRECT</b> · ' + esc(l.titre) + ' <span class="info">depuis ' + new Date(l.debut).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) + "</span></div>" +
      '<div class="live-liens"><button class="bouton marine" id="cpJP">Copier le lien à épingler</button><a class="bouton leger" target="_blank" href="' + esc(lienSite("/ecran")) + '">Ouvrir l\'écran stock</a>' +
      '<button class="bouton rouge-leger" id="lvFin">Terminer le live</button></div>' +
      '<p class="info">Commentaire à épingler : « 🎁 Pour commander, touchez ici : ' + esc(lienSite("/jp")) + " »</p></section>";
    h += '<section class="bloc"><h2>Boutons affichés aux clients</h2><div id="lvAffiches"></div>' +
      '<div class="live-liens"><button class="bouton vert" id="lvSuivant">Produit suivant ▶</button><label class="info">Nombre de boutons <select id="lvNb">' +
      [1, 2, 3, 4, 5, 6].map(function (n) { return "<option" + (n === l.nb_boutons ? " selected" : "") + ">" + n + "</option>"; }).join("") + "</select></label></div></section>";
    h += '<section class="bloc"><h2>Saisir un JP fait en commentaire</h2><p class="info">Seulement pour les clients qui écrivent « JP 43 » sans toucher le bouton.</p>' +
      '<form id="fJP" class="jp-saisie"><input class="entree" id="jpPseudo" placeholder="Pseudo Facebook" autocomplete="off"><input class="entree" id="jpRef" placeholder="43, bobon, jp43 x2" autocomplete="off">' +
      '<input class="entree" id="jpLien" placeholder="Lien du commentaire (facultatif)" autocomplete="off"><button class="bouton principal">JP ↵</button></form><p class="erreur" id="jpErr"></p></section>';
    h += '<section class="bloc"><h2>JP et commandes de ce live</h2><div id="lvJP"></div></section>';
    h += '<section class="bloc"><h2>Produits, stock' + (role === "admin" ? " et promos" : "") + '</h2><div id="lvProduits"></div></section>';
    app.innerHTML = h;
    document.getElementById("cpJP").onclick = function () { copier("🎁 Pour commander, touchez ici : " + lienSite("/jp"), "Texte à épingler copié"); };
    document.getElementById("lvFin").onclick = function () {
      if (!window.confirm("Terminer le live ? Les promos « pendant le live » s'arrêtent dans 30 minutes.")) return;
      modifierLive({ p_terminer: true }, "Live terminé").then(function () { vue = "live"; return recharger(); });
    };
    document.getElementById("lvSuivant").onclick = function () { produitSuivant(l); };
    document.getElementById("lvNb").onchange = function (e) {
      var n = +e.target.value;
      modifierLive({ p_nb_boutons: n, p_affiches: (l.affiches || []).slice(0, n) }, n + " bouton(s)");
    };
    document.getElementById("fJP").addEventListener("submit", function (e) {
      e.preventDefault();
      var err = document.getElementById("jpErr"), ps = document.getElementById("jpPseudo"), rf = document.getElementById("jpRef"), li = document.getElementById("jpLien");
      var txt = rf.value.trim(), q = 1, m = txt.match(/\s*[x×*]\s*(\d+)\s*$/i);
      if (m) { q = parseInt(m[1], 10); txt = txt.slice(0, m.index); }
      if (!ps.value.trim()) { err.textContent = "Tapez le pseudo Facebook."; ps.focus(); return; }
      if (!txt) { err.textContent = "Tapez le numéro ou le surnom."; rf.focus(); return; }
      err.textContent = "";
      api("/rest/v1/rpc/creer_jp", { method: "POST", body: JSON.stringify({ p_live: l.id, p_pseudo: ps.value.trim(), p_ref: txt, p_quantite: q, p_lien: li.value.trim() || null }) })
        .then(function (r) { toast("JP" + r.code + " pour " + ps.value.trim() + " ✓"); ps.value = ""; rf.value = ""; li.value = ""; ps.focus(); rafraichirLive(); })
        .catch(function (x) { err.textContent = x.message; });
    });
    dessinerLiveParties(l);
  }

  function modifierLive(params, message) {
    var l = liveEnCours();
    params.p_live = l.id;
    return api("/rest/v1/rpc/modifier_live", { method: "POST", body: JSON.stringify(params) })
      .then(function () { if (message) toast(message); return rafraichirLive(); }).catch(function (x) { toast(x.message); });
  }
  function produitSuivant(l) {
    var dispo = produits.filter(function (p) { return p.visible && p.stock > 0; }).sort(function (a, b) { return (a.code_live || 0) - (b.code_live || 0); });
    if (!dispo.length) { toast("Aucun produit en stock"); return; }
    var aff = (l.affiches || []).slice();
    var dernier = produitParId(aff[aff.length - 1]);
    var apres = dispo.filter(function (p) { return aff.indexOf(p.id) < 0 && (!dernier || (p.code_live || 0) > (dernier.code_live || 0)); });
    var suivant = apres[0] || dispo.filter(function (p) { return aff.indexOf(p.id) < 0; })[0];
    if (!suivant) { toast("Tous les produits sont déjà affichés"); return; }
    aff.push(suivant.id);
    while (aff.length > l.nb_boutons) aff.shift();
    modifierLive({ p_affiches: aff }, "JP" + suivant.code_live + " affiché");
  }
  function rafraichirLive() {
    return Promise.all([api("/rest/v1/produits?select=*,offres(*)&boutique_id=eq." + boutiqueId + "&order=code_live"), chargerLives()]).then(function (r) {
      produits = r[0] || produits;
      var l = liveEnCours();
      if (vue !== "live") return;
      if (!l || !document.getElementById("lvAffiches")) { vueLive(); return; }
      dessinerLiveParties(l);
    }).catch(function () {});
  }
  function dessinerLiveParties(l) {
    // boutons affichés
    var aff = (l.affiches || []).map(produitParId).filter(Boolean);
    document.getElementById("lvAffiches").innerHTML = aff.length ? '<div class="chips">' + aff.map(function (p) {
      return '<span class="chip">JP' + esc(p.code_live) + " · " + esc(p.nom) + " · stock " + p.stock + ' <button class="retirer" data-id="' + esc(p.id) + '" aria-label="Retirer">×</button></span>';
    }).join("") + "</div>" : '<p class="vide">Aucun bouton : cochez des produits plus bas ou « Produit suivant ».</p>';
    document.querySelectorAll("#lvAffiches .retirer").forEach(function (b) {
      b.onclick = function () { modifierLive({ p_affiches: (l.affiches || []).filter(function (x) { return x !== b.dataset.id; }) }, "Bouton retiré"); };
    });
    // JP et commandes du live
    var jp = jpLive;
    var zoneJP = document.getElementById("lvJP");
    zoneJP.innerHTML = jp.length ? '<p class="info">' + jp.length + " au total · " + jp.filter(function (x) { return x.statut === "jp"; }).length + " JP en attente de paiement · " +
      jp.filter(function (x) { return x.statut !== "jp" && x.statut !== "annulee"; }).length + " commandes</p>" + jp.map(function (x) {
        var vieux = x.statut === "jp" && x.created_at && (Date.now() - new Date(x.created_at)) > 12 * 3600 * 1000;
        return '<div class="jp-ligne' + (vieux ? " vieux" : "") + '"><div><b>' + esc(x.pseudo) + "</b> · " + esc(x.articles || "") + (x.total != null ? " · " + ar(x.total) : "") +
          '<br><small>' + esc(x.numero) + " · " + date(x.created_at) + (x.source === "live-jp" ? " · saisi en commentaire" : " · bouton JP") + "</small></div><div>" + badge(x.statut) +
          (x.statut === "jp" ? ' <button class="lien cp-msg" data-t="' + esc(x.token) + '" data-p="' + esc(x.pseudo) + '" data-a="' + esc(x.articles || "") + '">Copier le message</button> <button class="lien ann-jp" data-id="' + esc(x.id) + '">Annuler</button>' : "") +
          "</div></div>";
      }).join("") : '<p class="vide">Pas encore de JP.</p>';
    zoneJP.querySelectorAll(".cp-msg").forEach(function (b) {
      b.onclick = function () {
        copier("Merci " + b.dataset.p + " pour ton JP 🎁 (" + b.dataset.a + ") ! Termine ta commande ici, l'article est réservé pour toi : " + lienSite("/j/" + b.dataset.t), "Message copié : colle-le dans Messenger");
      };
    });
    zoneJP.querySelectorAll(".ann-jp").forEach(function (b) {
      b.onclick = function () {
        if (!window.confirm("Annuler ce JP ? Le stock revient.")) return;
        api("/rest/v1/rpc/annuler_jp", { method: "POST", body: JSON.stringify({ p_commande: b.dataset.id }) }).then(function () { toast("JP annulé"); rafraichirLive(); }).catch(function (x) { toast(x.message); });
      };
    });
    // produits : afficher + promos
    var zoneP = document.getElementById("lvProduits");
    var actif = document.activeElement && zoneP.contains(document.activeElement);
    if (actif) return; // ne pas effacer une promo en cours de saisie
    zoneP.innerHTML = produits.filter(function (p) { return p.visible; }).map(function (p) {
      var dedans = (l.affiches || []).indexOf(p.id) >= 0;
      var offres = (p.offres || []).filter(function (o) { return o.actif; }).sort(function (a, b) { return a.ordre - b.ordre; });
      return '<div class="lv-prod"><div class="lv-p-tete"><label class="interrupteur"><input type="checkbox" class="aff" data-id="' + esc(p.id) + '"' + (dedans ? " checked" : "") + "> <b>JP" + esc(p.code_live) + "</b> " + esc(p.nom) + "</label>" +
        '<span class="stock' + (p.stock ? "" : " zero") + '">' + p.stock + "</span></div>" +
        (role === "admin" ? offres.map(function (o) {
          var pr = promoDe(o.id);
          return '<div class="lv-promo" data-o="' + esc(o.id) + '"><span class="lv-o">' + esc(o.nom) + " · " + ar(o.prix) + (pr ? '<br><b class="prix-live">Promo : ' + esc(textePromo(o, pr)) + "</b>" : "") + "</span>" +
            '<input class="p-prix" inputmode="numeric" placeholder="Prix promo" value="' + (pr && pr.prix_promo ? pr.prix_promo : "") + '">' +
            '<input class="p-pct" inputmode="numeric" placeholder="ou -%" value="' + (pr && pr.remise_pct && !pr.prix_promo ? pr.remise_pct : "") + '">' +
            '<input class="p-qte" inputmode="numeric" placeholder="Qté max" value="' + (pr && pr.quantite_max ? pr.quantite_max : "") + '">' +
            '<select class="p-duree"><option value="">Pendant le live</option><option value="10">Flash 10 min</option><option value="30">30 min</option><option value="60">1 h</option><option value="180">3 h</option></select>' +
            '<button class="bouton vert p-ok">Appliquer</button>' + (pr ? '<button class="bouton leger p-non">Retirer</button>' : "") + "</div>";
        }).join("") : "") + "</div>";
    }).join("") || '<p class="vide">Aucun produit en vente.</p>';
    zoneP.querySelectorAll(".aff").forEach(function (c) {
      c.onchange = function () {
        var aff2 = (l.affiches || []).slice();
        if (c.checked) { aff2.push(c.dataset.id); while (aff2.length > l.nb_boutons) aff2.shift(); }
        else aff2 = aff2.filter(function (x) { return x !== c.dataset.id; });
        modifierLive({ p_affiches: aff2 }, c.checked ? "Bouton ajouté" : "Bouton retiré");
      };
    });
    zoneP.querySelectorAll(".lv-promo").forEach(function (d) {
      function envoyer(efface) {
        var num = function (cl) { var v = parseInt((d.querySelector(cl).value || "").replace(/[^0-9]/g, ""), 10); return v > 0 ? v : null; };
        var corps = { p_live: l.id, p_offre: d.dataset.o, p_prix: efface ? null : num(".p-prix"), p_pct: efface ? null : num(".p-pct"),
          p_quantite: efface ? null : num(".p-qte"), p_minutes: efface ? null : (parseInt(d.querySelector(".p-duree").value, 10) || null) };
        if (!efface && !corps.p_prix && !corps.p_pct) { toast("Indiquez un prix promo ou un pourcentage"); return; }
        document.activeElement && document.activeElement.blur();
        api("/rest/v1/rpc/definir_promo", { method: "POST", body: JSON.stringify(corps) })
          .then(function () { toast(efface ? "Promo retirée" : "Promo appliquée"); rafraichirLive(); }).catch(function (x) { toast(x.message); });
      }
      d.querySelector(".p-ok").onclick = function () { envoyer(false); };
      var non = d.querySelector(".p-non"); if (non) non.onclick = function () { envoyer(true); };
    });
  }

  // ---------- démarrage ----------
  document.getElementById("onglets").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-vue]"); if (!b) return;
    vue = b.dataset.vue; dessiner();
  });
  document.getElementById("deconnexion").onclick = deconnecter;
  try { session = JSON.parse(localStorage.getItem(CLE) || "null"); } catch (e) { session = null; }
  if (session && session.access_token) {
    (session.expire && session.expire < Date.now() + 60000 ? rafraichir() : Promise.resolve()).then(demarrer).catch(function () { ecranConnexion(); });
  } else ecranConnexion();
})();
