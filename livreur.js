// App livreur Doubi : ses livraisons, scan du QR, livrée / retour / reporter, photo.
(function () {
  "use strict";
  var C = window.DOUBI_CONFIG, D = window.DoubiCommun, esc = D.esc, ar = D.ar;
  var app = document.getElementById("app");
  var fen = document.getElementById("fenetre"), fContenu = document.getElementById("fContenu");
  var CLE = "doubi_livreur_session";
  var session = null, mesCommandes = [], livreesAujourdhui = [], enMain = [];

  function toast(t) {
    var d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.appendChild(d);
    setTimeout(function () { d.remove(); }, 2600);
  }
  function telInter(t) { var n = String(t || "").replace(/[^0-9]/g, ""); return n.indexOf("0") === 0 ? "261" + n.slice(1) : n; }
  function ouvrir(d) { if (!d.open) { if (d.showModal) d.showModal(); else d.setAttribute("open", ""); } }

  // ---------- API ----------
  function api(chemin, opt, deja) {
    opt = opt || {};
    return fetch(C.supabaseUrl + chemin, {
      method: opt.method || "GET", body: opt.body,
      headers: { apikey: C.supabaseKey, Authorization: "Bearer " + (session ? session.access_token : C.supabaseKey), "Content-Type": "application/json" }
    }).then(function (r) {
      if (r.status === 401 && session && !deja) return rafraichir().then(function () { return api(chemin, opt, true); });
      return r.text().then(function (t) {
        var data = t ? JSON.parse(t) : null;
        if (!r.ok) throw new Error((data && (data.message || data.msg)) || "Erreur " + r.status);
        return data;
      });
    });
  }
  function garder(s) { session = s; s.expire = Date.now() + (s.expires_in || 3600) * 1000; localStorage.setItem(CLE, JSON.stringify(s)); }
  function rafraichir() {
    return fetch(C.supabaseUrl + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST", headers: { apikey: C.supabaseKey, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: session.refresh_token })
    }).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error("Session expirée"); garder(d); }); })
      .catch(function (e) { sortir(); throw e; });
  }
  function sortir() {
    localStorage.removeItem(CLE); session = null;
    document.getElementById("deconnexion").hidden = true; document.getElementById("qui").textContent = "";
    connexion();
  }

  // ---------- connexion ----------
  function connexion(message) {
    app.innerHTML = '<section class="bloc"><h2>Connexion livreur</h2>' + (message ? '<p class="info alerte">' + esc(message) + "</p>" : "") +
      '<form id="fc"><label class="champ" for="email">E-mail</label><input class="entree" id="email" type="email" autocomplete="username">' +
      '<label class="champ" for="mdp">Mot de passe</label><input class="entree" id="mdp" type="password" autocomplete="current-password">' +
      '<p class="erreur" id="err"></p><button class="bouton principal">Se connecter</button>' +
      '<button class="bouton leger" type="button" id="creer">Première fois : créer mon compte</button></form></section>';
    var err = document.getElementById("err");
    function envoyer(inscription) {
      var email = document.getElementById("email").value.trim(), mdp = document.getElementById("mdp").value;
      if (!email || mdp.length < 8) { err.textContent = "E-mail et mot de passe d'au moins 8 caractères."; return; }
      fetch(C.supabaseUrl + (inscription ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password"), {
        method: "POST", headers: { apikey: C.supabaseKey, "Content-Type": "application/json" }, body: JSON.stringify({ email: email, password: mdp })
      }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); }).then(function (x) {
        if (!x.ok) {
          var m = x.d.error_description || x.d.msg || x.d.message || "Connexion impossible";
          if (/invalid login/i.test(m)) m = "E-mail ou mot de passe incorrect.";
          if (/not confirmed/i.test(m)) m = "Compte pas encore activé : demandez à Ravi de l'activer.";
          if (/already registered/i.test(m)) m = "Ce compte existe déjà : utilisez « Se connecter ».";
          err.textContent = m; return;
        }
        if (inscription && x.d && x.d.identities && x.d.identities.length === 0) {
          err.textContent = "Cet e-mail a déjà un compte. Utilisez « Se connecter » avec son mot de passe, ou créez le compte avec un autre e-mail."; return;
        }
        if (inscription && !x.d.access_token) {
          app.innerHTML = '<section class="bloc"><h2>Compte créé</h2><p>Donnez votre e-mail <b>' + esc(email) + "</b> à Ravi. Il active votre compte, puis vous pourrez vous connecter.</p>" +
            '<button class="bouton principal" id="retour">Retour à la connexion</button></section>';
          document.getElementById("retour").onclick = function () { connexion(); };
          return;
        }
        garder(x.d); demarrer();
      }).catch(function () { err.textContent = "Pas de connexion Internet ?"; });
    }
    document.getElementById("fc").addEventListener("submit", function (e) { e.preventDefault(); envoyer(false); });
    document.getElementById("creer").onclick = function () { envoyer(true); };
  }

  function demarrer() {
    api("/rest/v1/membres?select=nom,boutique_id&role=eq.livreur&actif=eq.true&user_id=eq." + session.user.id).then(function (m) {
      if (!m || !m.length) { localStorage.removeItem(CLE); session = null; connexion("Votre compte n'est pas encore activé : demandez à Ravi."); return; }
      document.getElementById("qui").textContent = m[0].nom || session.user.email;
      document.getElementById("deconnexion").hidden = false;
      return charger();
    }).catch(function (e) { connexion(e.message); });
  }

  function charger() {
    var debut = new Date(); debut.setHours(0, 0, 0, 0);
    return Promise.all([
      api("/rest/v1/commandes?select=*,commande_articles(nom,quantite)&livreur_id=eq." + session.user.id + "&statut=eq.en_livraison&order=created_at"),
      api("/rest/v1/commandes?select=id,argent_encaisse,statut,argent_remis_le&livreur_id=eq." + session.user.id + "&statut=in.(livree,retour)&updated_at=gte." + debut.toISOString()),
      api("/rest/v1/commandes?select=id,numero,argent_encaisse&livreur_id=eq." + session.user.id + "&statut=eq.livree&argent_encaisse=gt.0&argent_remis_le=is.null&order=updated_at")
    ]).then(function (r) { mesCommandes = r[0] || []; livreesAujourdhui = r[1] || []; enMain = r[2] || []; liste(); })
      .catch(function (e) { app.innerHTML = '<p class="erreur-page">Chargement impossible : ' + esc(e.message) + "</p>"; });
  }

  // Mise à jour automatique de la liste (toutes les 20 s, et au retour sur l'app)
  function majAuto() {
    if (!session || document.hidden || !document.getElementById("scan")) return;
    if (document.querySelector("dialog[open]")) return;
    var a = document.activeElement;
    if (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) return;
    var avant = mesCommandes.length;
    charger().then(function () { if (mesCommandes.length > avant) toast("Nouvelle livraison !"); });
  }
  setInterval(majAuto, 20000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) majAuto(); });

  // ---------- liste ----------
  function liste() {
    var argent = livreesAujourdhui.reduce(function (t, c) { return t + (c.argent_encaisse || 0); }, 0);
    var faites = livreesAujourdhui.filter(function (c) { return c.statut === "livree"; }).length;
    var tri = mesCommandes.slice().sort(function (a, b) { return (a.reporte_le ? 1 : 0) - (b.reporte_le ? 1 : 0); });
    var h = '<div class="resume-jour"><div><b>' + mesCommandes.length + "</b><span>à livrer</span></div><div><b>" + ar(argent) + "</b><span>encaissé aujourd'hui (" + faites + " livrée" + (faites > 1 ? "s" : "") + ")</span></div></div>";
    var totalMain = enMain.reduce(function (t, c) { return t + c.argent_encaisse; }, 0);
    if (totalMain) h += '<div class="remise attente"><b>' + ar(totalMain) + "</b> à remettre à l'admin (" + enMain.length + " commande" + (enMain.length > 1 ? "s" : "") + " : " + enMain.map(function (c) { return esc(c.numero); }).join(", ") + ")<small>L'admin confirme dans son app quand il a reçu l'argent.</small></div>";
    else if (argent) h += '<div class="remise ok">✓ Argent remis à l\'admin et confirmé</div>';
    h += '<button class="bouton marine" id="scan">Scanner une étiquette</button>';
    h += '<div class="petit-form"><input class="entree" id="numero" placeholder="ou tapez le n° (DB-0001)"><button class="bouton leger" id="chercher">Ouvrir</button></div>';
    h += '<h2 style="margin:18px 0 10px">Mes livraisons</h2>';
    h += tri.length ? tri.map(function (c) {
      return '<button class="carte" data-id="' + esc(c.id) + '"><div class="l1"><span>' + esc(c.client_nom) + "</span><span>" + esc(c.numero) + "</span></div>" +
        '<div class="l2">' + esc(c.ville) + (c.quartier ? " · " + esc(c.quartier) : "") + "</div><div class=\"l3\">" +
        (c.mode_paiement === "livraison" ? '<span class="tag argent">À encaisser ' + ar(c.total) + "</span>" : '<span class="tag paye">Déjà payé</span>') +
        (c.zone === "province" ? '<span class="tag tb">Taxi-brousse</span>' : "") + (c.reporte_le ? '<span class="tag rep">Reportée</span>' : "") + "</div></button>";
    }).join("") : '<p class="vide">Aucune livraison pour le moment.</p>';
    h += '<button class="bouton leger" id="actualiser">Actualiser</button>';
    app.innerHTML = h;
    app.querySelectorAll(".carte").forEach(function (b) { b.onclick = function () { fiche(b.dataset.id); }; });
    document.getElementById("actualiser").onclick = charger;
    document.getElementById("scan").onclick = scanner;
    document.getElementById("chercher").onclick = function () { ouvrirNumero(document.getElementById("numero").value); };
  }

  function ouvrirNumero(texte) {
    var m = String(texte || "").toUpperCase().match(/DB-?\s*(\d+)/);
    if (!m) { toast("Numéro non reconnu"); return; }
    var num = "DB-" + ("0000" + m[1]).slice(-Math.max(4, m[1].length));
    var c = mesCommandes.filter(function (x) { return x.numero === num; })[0];
    if (c) fiche(c.id); else toast(num + " n'est pas dans vos livraisons");
  }

  // ---------- scan du QR (Chrome Android) ----------
  function scanner() {
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices) { toast("Scan impossible sur ce téléphone : tapez le numéro"); return; }
    var dlg = document.getElementById("scanner"), video = document.getElementById("video"), flux = null, fini = false;
    var detecteur = new window.BarcodeDetector({ formats: ["qr_code"] });
    function arreter() { fini = true; if (flux) flux.getTracks().forEach(function (t) { t.stop(); }); }
    dlg.addEventListener("close", arreter, { once: true });
    ouvrir(dlg);
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then(function (s) {
      flux = s; video.srcObject = s; return video.play();
    }).then(function boucle() {
      if (fini) return;
      detecteur.detect(video).then(function (codes) {
        if (codes.length && /DB-?\s*\d+/i.test(codes[0].rawValue)) { dlg.close(); ouvrirNumero(codes[0].rawValue); }
        else setTimeout(boucle, 250);
      }).catch(function () { setTimeout(boucle, 400); });
    }).catch(function () { document.getElementById("scanInfo").textContent = "Caméra refusée. Autorisez la caméra ou tapez le numéro."; });
  }

  // ---------- fiche d'une livraison ----------
  function fiche(id) {
    var c = mesCommandes.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    var province = c.zone === "province", encaisser = c.mode_paiement === "livraison";
    var h = '<div class="f-pad"><h3>' + esc(c.numero) + " · " + esc(c.client_nom) + "</h3>";
    h += '<div class="lignes"><div><span>Adresse</span><span>' + esc(c.ville) + (c.quartier ? ", " + esc(c.quartier) : "") + "</span></div>" +
      "<div><span>Téléphone</span><span>" + esc(c.client_tel) + "</span></div>" +
      "<div><span>Colis</span><span>" + (c.commande_articles || []).map(function (a) { return esc(a.quantite) + " × " + esc(a.nom); }).join("<br>") + "</span></div>" +
      "<div><span>Paiement</span><span><b>" + (encaisser ? "À encaisser : " + ar(c.total) : "Déjà payé") + "</b></span></div>" +
      (province ? "<div><span>Livraison</span><span>Déposer au taxi-brousse</span></div>" : "") + "</div>";
    h += '<div class="contact"><a class="bouton marine" href="tel:' + esc(c.client_tel) + '">Appeler</a><a class="bouton vert" target="_blank" rel="noopener" href="https://wa.me/' + esc(telInter(c.client_tel)) + '">WhatsApp</a></div>';
    h += '<div class="photo-preuve"><img id="apPhoto" alt="" hidden><label class="bouton leger" style="margin:0">' + (province ? "Photo du reçu taxi-brousse" : "Photo du colis remis") + ' (facultatif)<input type="file" accept="image/*" capture="environment" id="photo" hidden></label></div>';
    h += '<div class="actions">';
    if (encaisser) h += '<label class="champ" for="montant">Argent reçu (Ar)</label><input class="entree" id="montant" inputmode="numeric" value="' + c.total + '">';
    h += '<button class="bouton vert" data-a="livree">' + (province ? "Remis au taxi-brousse" : (encaisser ? "Livrée, argent reçu" : "Livrée")) + "</button>";
    h += '<div class="petit-form"><select class="entree" id="motif"><option>Refus du client</option><option>Client absent</option><option>Client injoignable</option><option>Mauvaise adresse</option></select><button class="bouton rouge-leger" data-a="retour">Retour</button></div>';
    h += '<button class="bouton leger" data-a="reporter">Reporter à plus tard</button></div><p class="erreur" id="fErr"></p></div>';
    fContenu.innerHTML = h;
    var blob = null;
    document.getElementById("photo").onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      D.reduireImage(f, 1000).then(function (b) {
        blob = b; var im = document.getElementById("apPhoto"); im.src = URL.createObjectURL(b); im.hidden = false;
      }).catch(function (x) { toast(x.message); });
    };
    fContenu.querySelectorAll("button[data-a]").forEach(function (b) {
      b.onclick = function () {
        var a = b.dataset.a, err = document.getElementById("fErr");
        var corps = { p_commande: c.id, p_action: a };
        if (a === "livree" && encaisser) {
          corps.p_montant = parseInt(document.getElementById("montant").value.replace(/[^0-9]/g, ""), 10);
          if (isNaN(corps.p_montant)) { err.textContent = "Indiquez l'argent reçu."; return; }
          if (corps.p_montant < c.total && !window.confirm("Montant inférieur au total (" + ar(c.total) + "). Continuer ?")) return;
        }
        if (a === "livree" && province) corps.p_info = "Remis au taxi-brousse";
        if (a === "retour") corps.p_info = document.getElementById("motif").value;
        b.disabled = true; err.textContent = "";
        var etape = blob ? D.envoyerPhoto(C, session.access_token, "preuves", c.boutique_id + "/" + c.id + "/" + Date.now() + ".jpg", blob) : Promise.resolve(null);
        etape.then(function (chemin) {
          if (chemin) corps.p_photo = chemin;
          return api("/rest/v1/rpc/livreur_action", { method: "POST", body: JSON.stringify(corps) });
        }).then(function () {
          fen.close();
          toast(c.numero + " : " + (a === "livree" ? "livrée" : a === "retour" ? "retour" : "reportée"));
          return charger();
        }).catch(function (x) { b.disabled = false; err.textContent = x.message; });
      };
    });
    ouvrir(fen);
  }

  document.getElementById("deconnexion").onclick = sortir;
  try { session = JSON.parse(localStorage.getItem(CLE) || "null"); } catch (e) { session = null; }
  if (session && session.access_token) {
    (session.expire && session.expire < Date.now() + 60000 ? rafraichir() : Promise.resolve()).then(demarrer).catch(function () { connexion(); });
  } else connexion();
})();
