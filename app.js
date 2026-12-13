// App Doubi : page produit + commande + page « commande reçue ».
// Pas de framework : appels directs à l'API de Supabase.
(function () {
  "use strict";
  var C = window.DOUBI_CONFIG;
  var app = document.getElementById("app");
  var MODES = {
    mvola: "Mvola",
    orange: "Orange Money",
    airtel: "Airtel Money",
    livraison: "À la livraison (espèces)"
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function ar(n) { return Number(n || 0).toLocaleString("fr-FR").replace(/ | /g, " ") + " Ar"; }

  function api(chemin, options) {
    options = options || {};
    var h = { apikey: C.supabaseKey, Authorization: "Bearer " + C.supabaseKey, "Content-Type": "application/json" };
    return fetch(C.supabaseUrl + chemin, { method: options.method || "GET", headers: h, body: options.body })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (data) {
          if (!r.ok) {
            var msg = (data && (data.message || data.hint)) || "Erreur réseau";
            throw new Error(msg);
          }
          return data;
        });
      });
  }

  // ---------- adresse de la page ----------
  function route() {
    var q = new URLSearchParams(location.search);
    var m = location.pathname.match(/\/(p|c)\/([^\/?#]+)/);
    if (m) return { type: m[1], id: decodeURIComponent(m[2]), src: q.get("src") };
    if (q.get("c")) return { type: "c", id: q.get("c") };
    return { type: "p", id: q.get("p") || null, src: q.get("src") };
  }
  function lienCommande(token) {
    return location.protocol === "file:" ? "?c=" + encodeURIComponent(token) : "/c/" + encodeURIComponent(token);
  }

  var boutique = null;
  function chargerBoutique() {
    return api("/rest/v1/boutiques?select=*&slug=eq." + encodeURIComponent(C.boutique)).then(function (r) {
      boutique = r && r[0];
      if (!boutique) throw new Error("Boutique introuvable");
      document.getElementById("nomBoutique").textContent = boutique.nom;
      if (boutique.logo_url) document.getElementById("logo").src = boutique.logo_url;
      return boutique;
    });
  }

  function lienWhatsApp(texte) {
    if (!boutique || !boutique.whatsapp) return null;
    var n = String(boutique.whatsapp).replace(/[^0-9]/g, "");
    if (n.indexOf("0") === 0) n = "261" + n.slice(1);
    return "https://wa.me/" + n + "?text=" + encodeURIComponent(texte);
  }

  // ---------- page produit ----------
  function pageProduit(r) {
    var champs = "select=*,offres(*)&boutique_id=eq." + boutique.id + "&offres.actif=eq.true&order=ordre";
    var filtre = r.id ? "&slug=eq." + encodeURIComponent(r.id) : "&limit=1";
    return api("/rest/v1/produits?" + champs + filtre).then(function (liste) {
      var p = liste && liste[0];
      if (!p) { app.innerHTML = '<p class="erreur-page">Ce produit n\'existe pas ou n\'est plus en vente.</p>'; return; }
      p.offres.sort(function (a, b) { return a.ordre - b.ordre; });
      document.title = p.nom + " · " + boutique.nom;
      var ids = (p.suggestions || []).filter(Boolean);
      var sug = ids.length
        ? api("/rest/v1/produits?select=id,slug,nom,accroche,photos,photos_reelles,stock,offres(id,nom,prix,actif,ordre)&id=in.(" + ids.join(",") + ")&stock=gt.0")
        : Promise.resolve([]);
      return sug.catch(function () { return []; }).then(function (s) { dessinerProduit(p, s || [], r.src); });
    });
  }

  function dessinerProduit(p, suggestions, source) {
    var photos = (p.photos_reelles || []).map(function (u) { return { u: u, reel: true }; })
      .concat((p.photos || []).map(function (u) { return { u: u, reel: false }; }));
    var minPrix = Math.min.apply(null, p.offres.map(function (o) { return o.prix; }));
    var enStock = p.stock > 0;
    var wa = lienWhatsApp("Bonjour Doubi, pouvez-vous m'envoyer une photo réelle de : " + p.nom + " ?");

    var h = "";
    h += '<section class="galerie">';
    if (photos.length) {
      h += '<img class="vue" id="vue" alt="' + esc(p.nom) + '" src="' + esc(photos[0].u) + '">';
      h += '<span class="badge-reel" id="badgeReel"' + (photos[0].reel ? "" : " hidden") + '>Photo réelle</span>';
    }
    h += '<span class="ruban">Idée cadeau</span></section>';
    if (photos.length > 1) {
      h += '<div class="vignettes">' + photos.map(function (ph, i) {
        return '<button type="button" data-i="' + i + '"' + (i === 0 ? ' class="actif"' : "") + ' aria-label="Photo ' + (i + 1) + '"><img alt="" src="' + esc(ph.u) + '"></button>';
      }).join("") + "</div>";
    }

    h += '<section class="bloc haut"><h1>' + esc(p.nom) + "</h1>";
    if (p.accroche) h += '<p class="accroche">' + esc(p.accroche) + "</p>";
    if (p.description) h += '<p class="description">' + esc(p.description) + "</p>";
    h += '<div class="prix-depuis">À partir de <b>' + ar(minPrix) + "</b></div>";
    if (!p.photos_reelles || !p.photos_reelles.length) {
      h += '<p class="info">Photos réelles de l\'article : bientôt en ligne.</p>';
    }
    if (wa) h += '<a class="bouton leger" target="_blank" rel="noopener" href="' + esc(wa) + '">Demander une photo réelle sur WhatsApp</a>';
    h += "</section>";

    if (!enStock) {
      h += '<section class="bloc rupture"><b>Bientôt de retour</b><p class="info">Cet article est en rupture. Revenez dans quelques jours.</p></section>';
      app.innerHTML = h; brancherGalerie(photos); return;
    }

    h += '<form id="form" novalidate>';
    h += '<section class="bloc"><h2><span class="etape">1</span>Votre choix</h2>';
    p.offres.forEach(function (o, i) {
      h += '<label class="choix"><input type="radio" name="offre" value="' + esc(o.id) + '"' + (i === Math.min(1, p.offres.length - 1) ? " checked" : "") + '>' +
        '<span class="t"><b>' + esc(o.nom) + "</b>" + (o.detail ? "<small>" + esc(o.detail) + "</small>" : "") + "</span>" +
        '<span class="p">' + ar(o.prix) + "</span></label>";
    });
    h += '<label class="champ">Quantité</label><div class="qte"><button type="button" id="moins" aria-label="Moins">−</button><output id="qte">1</output><button type="button" id="plus" aria-label="Plus">+</button></div>';
    h += "</section>";

    if (suggestions.length) {
      h += '<section class="bloc"><h2>Ajoutez un autre cadeau</h2>';
      suggestions.forEach(function (s) {
        var offres = (s.offres || []).filter(function (o) { return o.actif; }).sort(function (a, b) { return a.ordre - b.ordre; });
        if (!offres.length) return;
        var img = (s.photos_reelles && s.photos_reelles[0]) || (s.photos && s.photos[0]) || "img/logo.jpg";
        h += '<label class="sugg"><img alt="" src="' + esc(img) + '"><span class="t"><b>' + esc(s.nom) + "</b><br><small>" + esc(s.accroche || offres[0].nom) + "</small><br><b>+ " + ar(offres[0].prix) + "</b></span>" +
          '<input type="checkbox" name="sugg" value="' + esc(offres[0].id) + '" data-prix="' + offres[0].prix + '"></label>';
      });
      h += "</section>";
    }

    h += '<section class="bloc"><h2><span class="etape">2</span>Livraison</h2>';
    h += '<label class="champ" for="nom">Votre nom</label><input class="entree" id="nom" autocomplete="name" maxlength="80" required>';
    h += '<label class="champ" for="tel">Téléphone</label><input class="entree" id="tel" type="tel" inputmode="tel" autocomplete="tel" placeholder="034 00 000 00" maxlength="20" required>';
    h += '<label class="champ">Où livrer ?</label><div class="deux">' +
      '<label class="choix"><input type="radio" name="zone" value="tana" checked><span class="t"><b>Antananarivo</b><small>' + ar(boutique.frais_tana) + "</small></span></label>" +
      '<label class="choix"><input type="radio" name="zone" value="province"><span class="t"><b>Autre ville</b><small>par taxi-brousse</small></span></label></div>';
    h += '<div id="blocVille" hidden><label class="champ" for="ville">Ville</label><input class="entree" id="ville" maxlength="60" placeholder="Ex. Toamasina"></div>';
    h += '<label class="champ" for="quartier">Quartier et repère <small>(ou gare routière pour la province)</small></label><input class="entree" id="quartier" maxlength="80" placeholder="Ex. Analakely, près de la pharmacie">';
    h += '<p class="info" id="infoZone"></p>';
    h += '<label class="champ" for="cadeau">Petit mot pour le cadeau <small>(facultatif)</small></label><input class="entree" id="cadeau" maxlength="200" placeholder="Joyeux Noël Papa !">';
    h += "</section>";

    h += '<section class="bloc"><h2><span class="etape">3</span>Paiement</h2>';
    h += '<div class="resume" id="resume"></div>';
    h += '<p class="info">Choisissez votre moyen de paiement :</p><div class="modes" id="modes"></div>';
    h += '<p class="erreur" id="erreur" role="alert"></p>';
    h += "</section></form>";
    h += '<dialog class="fenetre" id="fenetre" aria-labelledby="fTitre"><form method="dialog" class="f-ferme"><button aria-label="Fermer">×</button></form>' +
      '<div class="f-entete" id="fEntete"><h3 id="fTitre"></h3></div><div class="f-corps"><div class="f-total"><span>Total à payer</span><b id="fTotal"></b></div>' +
      '<ol class="f-etapes" id="fEtapes"></ol>' +
      '<label class="cgv"><input type="checkbox" id="cgv"><span>J\'ai compris qu\'<b>un article payé n\'est pas remboursé</b>, même si je refuse le colis.</span></label>' +
      '<p class="erreur" id="fErreur" role="alert"></p>' +
      '<button class="bouton principal" id="valider" type="button">Commander</button>' +
      '<form method="dialog"><button class="bouton leger">Choisir un autre paiement</button></form></div></dialog>';
    h += '<div class="confiance"><div><b>Livraison</b>Tana et province</div><div><b>Mobile Money</b>Mvola, Orange, Airtel</div><div><b>Emballé</b>prêt à offrir</div></div>';
    app.innerHTML = h;
    brancherGalerie(photos);
    brancherFormulaire(p, source);
  }

  function brancherGalerie(photos) {
    app.querySelectorAll(".vignettes button").forEach(function (b) {
      b.addEventListener("click", function () {
        var ph = photos[+b.dataset.i];
        document.getElementById("vue").src = ph.u;
        document.getElementById("badgeReel").hidden = !ph.reel;
        app.querySelectorAll(".vignettes button").forEach(function (x) { x.classList.toggle("actif", x === b); });
      });
    });
  }

  function brancherFormulaire(p, source) {
    var f = document.getElementById("form");
    var qte = 1;
    var sortie = document.getElementById("qte");
    function offreChoisie() {
      var id = (f.querySelector('input[name="offre"]:checked') || {}).value;
      return p.offres.filter(function (o) { return o.id === id; })[0];
    }
    function zone() { return f.querySelector('input[name="zone"]:checked').value; }
    var modeChoisi = null, totalActuel = 0;
    var NUMS = { mvola: boutique.mvola, orange: boutique.orange_money, airtel: boutique.airtel_money };

    function dessinerModes() {
      var liste = ["mvola", "orange", "airtel"];
      if (zone() === "tana") liste.push("livraison");
      document.getElementById("modes").innerHTML = liste.map(function (m) {
        return '<button type="button" class="mode mode-' + m + '" data-mode="' + m + '"><b>' + MODES[m].replace(" (espèces)", "") + "</b><small>" +
          (m === "livraison" ? "espèces, Tana seulement" : "avant l'envoi") + "</small></button>";
      }).join("");
    }

    function ouvrirFenetre(m) {
      modeChoisi = m;
      var fen = document.getElementById("fenetre");
      document.getElementById("fEntete").className = "f-entete mode-" + m;
      document.getElementById("fTitre").textContent = m === "livraison" ? "Payer à la livraison" : "Payer avec " + MODES[m];
      document.getElementById("fTotal").textContent = ar(totalActuel) + (zone() === "province" ? " + trajet" : "");
      var etapes = m === "livraison"
        ? ["Vous validez la commande avec le bouton ci-dessous.",
           "Notre livreur vous appelle avant de passer.",
           "Vous payez " + ar(totalActuel) + " en espèces au livreur, à la réception du colis."]
        : ["Vous validez la commande avec le bouton ci-dessous : vous recevez votre numéro de commande (DB-…).",
           "Vous envoyez " + ar(totalActuel) + " par " + MODES[m] + (NUMS[m] ? " au " + NUMS[m] : " au numéro Doubi affiché après la commande") + ", avec le numéro de commande en référence.",
           "Vous envoyez la capture du paiement sur WhatsApp. Nous expédions dès réception."];
      document.getElementById("fEtapes").innerHTML = etapes.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("");
      document.getElementById("fErreur").textContent = "";
      document.getElementById("valider").textContent = m === "livraison" ? "Commander, je paie à la livraison" : "Commander et payer avec " + MODES[m];
      if (fen.showModal) fen.showModal(); else fen.setAttribute("open", "");
    }

    function maj() {
      var o = offreChoisie();
      var max = Math.max(1, Math.floor(p.stock / (o ? o.unites : 1)));
      if (qte > max) qte = max;
      sortie.textContent = qte;
      var sous = (o ? o.prix * qte : 0);
      f.querySelectorAll('input[name="sugg"]:checked').forEach(function (c) { sous += +c.dataset.prix; });
      var z = zone();
      document.getElementById("blocVille").hidden = z !== "province";
      var frais = z === "tana" ? boutique.frais_tana : (boutique.frais_depot_taxi_brousse || 0);
      var info = document.getElementById("infoZone");
      info.textContent = z === "tana"
        ? "Livraison à domicile à Antananarivo : " + ar(boutique.frais_tana) + "."
        : "Nous déposons le colis au taxi-brousse. Le prix du trajet est payé par vous à l'arrivée. Paiement avant l'envoi.";
      var lignes = [["Articles", ar(sous)]];
      if (z === "tana") lignes.push(["Livraison Tana", ar(frais)]);
      else lignes.push(["Dépôt au taxi-brousse", boutique.frais_depot_taxi_brousse ? ar(frais) : "à confirmer"], ["Trajet taxi-brousse", "payé à l'arrivée"]);
      lignes.push(["Total à payer", ar(sous + frais)]);
      totalActuel = sous + frais;
      document.getElementById("resume").innerHTML = lignes.map(function (l) { return "<div><span>" + esc(l[0]) + "</span><span>" + esc(l[1]) + "</span></div>"; }).join("");
    }

    document.getElementById("moins").onclick = function () { if (qte > 1) { qte--; maj(); } };
    document.getElementById("plus").onclick = function () { qte++; maj(); };
    f.addEventListener("change", function (e) {
      if (e.target.name === "zone") dessinerModes();
      maj();
    });
    f.addEventListener("submit", function (e) { e.preventDefault(); });
    dessinerModes(); maj();

    var v = function (id) { return document.getElementById(id).value.trim(); };
    function verifier() {
      var ville = zone() === "tana" ? "Antananarivo" : v("ville");
      if (v("nom").length < 2) return ["nom", "Merci d'indiquer votre nom."];
      if (v("tel").replace(/[^0-9+]/g, "").length < 9) return ["tel", "Merci d'indiquer un numéro de téléphone valide."];
      if (ville.length < 2) return ["ville", "Merci d'indiquer votre ville."];
      return null;
    }
    document.getElementById("modes").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-mode]");
      if (!b) return;
      var pb = verifier(), err = document.getElementById("erreur");
      if (pb) { err.textContent = pb[1]; var champ = document.getElementById(pb[0]); champ.focus(); champ.scrollIntoView({ block: "center" }); return; }
      err.textContent = "";
      ouvrirFenetre(b.dataset.mode);
    });

    document.getElementById("valider").addEventListener("click", function () {
      var err = document.getElementById("fErreur");
      var z = zone();
      var ville = z === "tana" ? "Antananarivo" : v("ville");
      var tel = v("tel").replace(/[^0-9+]/g, "");
      if (!document.getElementById("cgv").checked) { err.textContent = "Merci de cocher la case sur le remboursement."; return; }
      err.textContent = "";
      var articles = [{ offre_id: offreChoisie().id, quantite: qte }];
      f.querySelectorAll('input[name="sugg"]:checked').forEach(function (c) { articles.push({ offre_id: c.value, quantite: 1 }); });
      var bouton = document.getElementById("valider");
      bouton.disabled = true; bouton.textContent = "Envoi en cours…";
      api("/rest/v1/rpc/passer_commande", {
        method: "POST",
        body: JSON.stringify({
          p_boutique: C.boutique,
          p_client: { nom: v("nom"), telephone: tel, ville: ville, quartier: v("quartier"), zone: z, mode_paiement: modeChoisi, mot_cadeau: v("cadeau"), cgv: true },
          p_articles: articles,
          p_source: source || null
        })
      }).then(function (res) {
        location.href = lienCommande(res.token);
      }).catch(function (x) {
        err.textContent = x.message || "La commande n'a pas pu être envoyée. Réessayez.";
        bouton.disabled = false; bouton.textContent = "Réessayer";
      });
    });
  }

  // ---------- page commande reçue ----------
  function pageCommande(r) {
    return api("/rest/v1/rpc/voir_commande", { method: "POST", body: JSON.stringify({ p_token: r.id }) }).then(function (c) {
      if (!c) { app.innerHTML = '<p class="erreur-page">Commande introuvable.</p>'; return; }
      document.title = "Commande " + c.numero + " · " + boutique.nom;
      var b = c.boutique || {};
      var num = { mvola: b.mvola, orange: b.orange_money, airtel: b.airtel_money }[c.mode_paiement];
      var h = '<section class="bloc merci"><div class="rond" aria-hidden="true">✓</div><h1>Merci ' + esc(c.client_nom) + " !</h1>" +
        "<p>Votre commande est bien reçue.</p><div class=\"numero\">" + esc(c.numero) + "</div></section>";

      h += '<section class="bloc"><h2>Récapitulatif</h2><div class="resume">';
      (c.articles || []).forEach(function (a) { h += "<div><span>" + esc(a.quantite) + " × " + esc(a.nom) + "</span><span>" + ar(a.prix * a.quantite) + "</span></div>"; });
      h += "<div><span>" + (c.zone === "tana" ? "Livraison Tana" : "Dépôt au taxi-brousse") + "</span><span>" + (c.zone === "province" && !c.frais_livraison ? "à confirmer" : ar(c.frais_livraison)) + "</span></div>";
      h += "<div><span>Total</span><span>" + ar(c.total) + "</span></div></div>";
      if (c.zone === "province") h += '<p class="info">Le trajet en taxi-brousse est payé par vous à l\'arrivée.</p>';
      h += "</section>";

      h += '<section class="bloc payer"><h2>' + (c.mode_paiement === "livraison" ? "Paiement à la livraison" : "Comment payer") + "</h2>";
      if (c.mode_paiement === "livraison") {
        h += "<p>Préparez <b>" + ar(c.total) + "</b> en espèces. Notre livreur vous appelle avant de passer.</p>";
      } else {
        h += "<ol><li>Envoyez <b>" + ar(c.total) + "</b> par " + esc(MODES[c.mode_paiement]) + ' au numéro <span class="num-paiement">' + (num ? esc(num) : "communiqué par WhatsApp") + "</span>.</li>" +
          "<li>Écrivez la référence <b>" + esc(c.numero) + "</b> dans le motif du paiement.</li>" +
          "<li>Envoyez la capture du paiement sur WhatsApp avec le bouton ci-dessous.</li></ol>";
      }
      var wa = lienWhatsApp("Bonjour Doubi, voici ma " + (c.mode_paiement === "livraison" ? "commande " : "preuve de paiement pour la commande ") + c.numero + " (" + ar(c.total) + ").");
      if (wa) h += '<a class="bouton wa" target="_blank" rel="noopener" href="' + esc(wa) + '">' + (c.mode_paiement === "livraison" ? "Nous écrire sur WhatsApp" : "Envoyer la preuve sur WhatsApp") + "</a>";
      h += '<p class="info alerte">Rappel : un article payé n\'est pas remboursé.</p></section>';
      h += '<section class="bloc"><a class="bouton leger" href="' + (location.protocol === "file:" ? "index.html" : "/") + '">Retour à la boutique</a></section>';
      app.innerHTML = h;
    });
  }

  var r = route();
  chargerBoutique()
    .then(function () { return r.type === "c" ? pageCommande(r) : pageProduit(r); })
    .catch(function (e) {
      app.innerHTML = '<p class="erreur-page">Impossible de charger la page. Vérifiez votre connexion puis réessayez.<br><small>' + esc(e.message) + "</small></p>";
    });
})();
