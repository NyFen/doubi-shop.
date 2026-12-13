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
  var D = window.DoubiCommun;

  var STATUTS = {
    nouvelle: "Nouvelle", confirmee: "Confirmée", preparee: "Préparée", en_livraison: "En livraison",
    livree: "Livrée", retour: "Retour", retour_recu: "Retour reçu", annulee: "Annulée"
  };
  var MODES = { mvola: "Mvola", orange: "Orange Money", airtel: "Airtel Money", livraison: "À la livraison" };
  var FILTRES = [
    ["a_traiter", "À traiter", ["nouvelle", "confirmee", "preparee", "en_livraison", "retour"]],
    ["nouvelle", "Nouvelles", ["nouvelle"]], ["confirmee", "Confirmées", ["confirmee"]], ["preparee", "Préparées", ["preparee"]],
    ["en_livraison", "En livraison", ["en_livraison"]], ["retour", "Retours", ["retour"]],
    ["livree", "Livrées", ["livree"]], ["annulee", "Annulées", ["annulee", "retour_recu"]], ["toutes", "Toutes", null]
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
    api("/rest/v1/membres?select=boutique_id,role,boutiques(nom)&role=eq.admin&actif=eq.true&user_id=eq." + uid).then(function (m) {
      if (!m || !m.length) { localStorage.removeItem(CLE); session = null; ecranConnexion("Ce compte n'a pas encore l'accès admin. Prévenez Claude."); return; }
      boutiqueId = m[0].boutique_id; if (m[0].boutiques) boutiqueNom = m[0].boutiques.nom;
      document.getElementById("qui").textContent = (m[0].boutiques ? m[0].boutiques.nom + " · " : "") + (session.user.email || "");
      document.getElementById("onglets").hidden = false;
      document.getElementById("deconnexion").hidden = false;
      return recharger();
    }).catch(function (e) { ecranConnexion(e.message); });
  }

  function recharger() {
    app.innerHTML = '<p class="chargement">Chargement…</p>';
    return Promise.all([
      api("/rest/v1/commandes?select=*,commande_articles(nom,prix,quantite)&boutique_id=eq." + boutiqueId + "&order=created_at.desc&limit=300"),
      api("/rest/v1/produits?select=*,offres(*)&boutique_id=eq." + boutiqueId + "&order=ordre"),
      api("/rest/v1/membres?select=user_id,nom,telephone,actif&role=eq.livreur&boutique_id=eq." + boutiqueId)
    ]).then(function (r) { commandes = r[0] || []; produits = r[1] || []; livreurs = r[2] || []; dessiner(); })
      .catch(function (e) { app.innerHTML = '<p class="erreur-page">Impossible de charger : ' + esc(e.message) + "</p>"; });
  }

  // Mise à jour automatique (toutes les 20 s, et au retour sur l'onglet)
  var dernierIds = null;
  function signature(l) { return l.map(function (c) { return c.id + c.statut + (c.updated_at || ""); }).join("|"); }
  function majAuto() {
    if (!boutiqueId || document.hidden) return;
    if (document.querySelector("dialog[open]")) return;
    var a = document.activeElement;
    if (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) return;
    api("/rest/v1/commandes?select=*,commande_articles(nom,prix,quantite)&boutique_id=eq." + boutiqueId + "&order=created_at.desc&limit=300").then(function (l) {
      l = l || [];
      if (signature(l) === signature(commandes)) return;
      var anciens = {}; commandes.forEach(function (c) { anciens[c.id] = 1; });
      var nouvelles = l.filter(function (c) { return !anciens[c.id]; }).length;
      commandes = l;
      if (vue === "tableau" || vue === "commandes") dessiner();
      if (nouvelles) { toast(nouvelles + " nouvelle(s) commande(s) !"); bip(); }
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
    else vueProduits();
  }

  // ---------- tableau de bord ----------
  function compter(s) { return commandes.filter(function (c) { return c.statut === s; }).length; }
  function vueTableau() {
    var auj = new Date().toDateString();
    var duJour = commandes.filter(function (c) { return new Date(c.created_at).toDateString() === auj && c.statut !== "annulee"; });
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
      return '<button class="cmd" data-id="' + esc(c.id) + '"><span class="n">' + esc(c.numero) + " · " + esc(c.client_nom) + '</span><span class="m">' + ar(c.total) + "</span>" +
        '<span class="d">' + date(c.created_at) + " · " + esc(c.ville) + " · " + esc(MODES[c.mode_paiement]) + "</span><span>" + badge(c.statut) + "</span></button>";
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
    var h = '<div class="f-pad"><h3>' + esc(c.numero) + " " + badge(c.statut) + '</h3><p class="info">' + date(c.created_at) + (c.source ? " · pub : " + esc(c.source) : "") + "</p>";
    h += '<div class="lignes"><div><span>Client</span><span><b>' + esc(c.client_nom) + "</b></span></div><div><span>Téléphone</span><span>" + esc(c.client_tel) + "</span></div>" +
      "<div><span>Livraison</span><span>" + esc(c.ville) + (c.quartier ? ", " + esc(c.quartier) : "") + (c.zone === "province" ? " (taxi-brousse)" : "") + "</span></div>" +
      (c.mot_cadeau ? "<div><span>Mot cadeau</span><span>« " + esc(c.mot_cadeau) + " »</span></div>" : "") + "</div>";
    h += '<div class="contact"><a class="bouton marine" href="tel:' + esc(c.client_tel) + '">Appeler</a><a class="bouton vert" target="_blank" rel="noopener" href="https://wa.me/' + esc(telInter(c.client_tel)) + '">WhatsApp</a></div>';
    h += '<div class="lignes">' + (c.commande_articles || []).map(function (a) { return "<div><span>" + esc(a.quantite) + " × " + esc(a.nom) + "</span><span>" + ar(a.prix * a.quantite) + "</span></div>"; }).join("") +
      "<div><span>Livraison</span><span>" + ar(c.frais_livraison) + "</span></div><div><span><b>Total</b></span><span><b>" + ar(c.total) + "</b></span></div>" +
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
    if (!produits.length) { app.innerHTML = '<p class="vide">Aucun produit.</p>'; return; }
    app.innerHTML = produits.map(function (p) {
      var img = (p.photos_reelles && p.photos_reelles[0]) || (p.photos && p.photos[0]) || "img/logo.jpg";
      var offres = (p.offres || []).sort(function (a, b) { return a.ordre - b.ordre; });
      return '<section class="bloc" data-p="' + esc(p.id) + '"><div class="produit-ligne"><img alt="" src="' + esc(img) + '"><div>' +
        "<h2>" + esc(p.nom) + '</h2><div><span class="stock' + (p.stock ? "" : " zero") + '">' + p.stock + "</span> en stock" + (p.code ? ' <span class="info">· code ' + esc(p.code) + "</span>" : "") + "</div>" +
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

    app.querySelectorAll("section[data-p]").forEach(function (sec) {
      var id = sec.dataset.p;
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
    h += '<section class="bloc"><h2>Ajouter un livreur</h2><ol class="info"><li>Le livreur ouvre <b>livreur.html</b> sur son téléphone et crée son compte (e-mail + mot de passe).</li><li>Tu tapes ici son e-mail et tu cliques « Activer ».</li></ol>' +
      '<label class="champ" for="lEmail">E-mail du livreur</label><input class="entree" id="lEmail" type="email">' +
      '<div class="deux"><div><label class="champ" for="lNom">Nom</label><input class="entree" id="lNom"></div><div><label class="champ" for="lTel">Téléphone</label><input class="entree" id="lTel" type="tel"></div></div>' +
      '<p class="erreur" id="lErr"></p><button class="bouton principal" id="lActiver">Activer le livreur</button></section>';
    app.innerHTML = h;
    document.getElementById("lActiver").onclick = function () {
      var e = document.getElementById("lEmail").value.trim();
      if (!e) { document.getElementById("lErr").textContent = "Indiquez l'e-mail du livreur."; return; }
      api("/rest/v1/rpc/activer_membre", { method: "POST", body: JSON.stringify({ p_email: e, p_role: "livreur", p_nom: document.getElementById("lNom").value.trim() || null, p_telephone: document.getElementById("lTel").value.trim() || null }) })
        .then(function () { toast("Livreur activé"); return recharger(); })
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
