// App Doubi : page produit + commande + page « commande reçue ».
// Pas de framework : appels directs à l'API de Supabase.
window.addEventListener("error", function (ev) {
  var a = document.getElementById("app");
  if (a && /Chargement/.test(a.textContent)) a.innerHTML = '<p class="erreur-page">Erreur sur ce navigateur : ' + String(ev.message || "inconnue").replace(/</g, "&lt;") + '<br><small>Essayez d\'ouvrir le lien dans Chrome (menu ⋮ puis « Ouvrir dans Chrome »).</small></p>';
});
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
  // le temps réel se charge après la page (pour ne pas la ralentir) : on attend qu'il soit prêt
  function direct() {
    var args = arguments, essais = 0;
    (function essayer() {
      if (window.DoubiDirect) return window.DoubiDirect.ecouter.apply(null, args);
      if (++essais < 120) setTimeout(essayer, 500);
    })();
  }
  function ar(n) { return Number(n || 0).toLocaleString("fr-FR").replace(/ | /g, " ") + " Ar"; }

  function api(chemin, options) {
    options = options || {};
    var h = { apikey: C.supabaseKey, Authorization: "Bearer " + C.supabaseKey, "Content-Type": "application/json" };
    var attente = new Promise(function (_, non) { setTimeout(function () { non(new Error("Le serveur ne répond pas (réseau lent ou coupé).")); }, 20000); });
    return Promise.race([fetch(C.supabaseUrl + chemin, { method: options.method || "GET", headers: h, body: options.body }), attente])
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
  var FICHIER = location.protocol === "file:";
  function route() {
    var q = new URLSearchParams(location.search);
    var m = location.pathname.match(/\/(p|c|j)\/([^\/?#]+)/);
    if (m) return { type: m[1], id: decodeURIComponent(m[2]), src: q.get("src") };
    if (/\/jp\/?$/i.test(location.pathname) || q.has("jp")) return { type: "jp" };
    if (/\/ecran\/?$/i.test(location.pathname) || q.has("ecran")) return { type: "ecran" };
    if (q.get("c")) return { type: "c", id: q.get("c") };
    if (q.get("j")) return { type: "j", id: q.get("j") };
    return { type: "p", id: q.get("p") || null, src: q.get("src") };
  }
  function lienCommande(token) { return FICHIER ? "?c=" + encodeURIComponent(token) : "/c/" + encodeURIComponent(token); }
  function lienProduit(ref, src) { return (FICHIER ? "?p=" + encodeURIComponent(ref) + (src ? "&src=" + src : "") : "/p/" + encodeURIComponent(ref) + (src ? "?src=" + src : "")); }
  function lienJP() { return FICHIER ? "?jp=1" : "/jp"; }

  // ---------- live : promos et produits affichés ----------
  var etat = { live: null, affiches: [], promos: {} };
  function chargerLive() {
    return api("/rest/v1/rpc/live_en_cours", { method: "POST", body: JSON.stringify({ p_boutique: C.boutique }) })
      .then(function (e) { etat = e || etat; return etat; }).catch(function () { return etat; });
  }
  function promo(o) { return etat.promos && etat.promos[o.id]; }
  function prix(o) { var pr = promo(o); return pr ? pr.prix_live : o.prix; }
  function htmlPrix(o, q) {
    q = q || 1;
    var pr = promo(o);
    return pr ? '<s class="prix-barre">' + ar(o.prix * q) + '</s> <b class="prix-live">' + ar(pr.prix_live * q) + "</b>" : ar(o.prix * q);
  }
  function htmlStock(stock) {
    if (stock <= 0) return '<span class="stock-info vide">Épuisé</span>';
    if (stock <= 5) return '<span class="stock-info peu">Plus que ' + stock + " !</span>";
    return '<span class="stock-info ok">En stock</span>';
  }
  var SELECT_PRODUIT = "select=*,offres(*)&offres.actif=eq.true";
  function filtreRef(ref) {
    ref = String(ref || "").trim().toLowerCase().replace(/^jp\s*/, "");
    if (/^[0-9]+$/.test(ref)) return "&code_live=eq." + ref;
    return "&or=(slug.eq." + encodeURIComponent(ref) + ",surnoms.cs.%7B" + encodeURIComponent(ref) + "%7D)";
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
    var filtre = r.id ? filtreRef(r.id) : "&visible=eq.true&order=ordre&limit=1";
    return Promise.all([api("/rest/v1/produits?" + SELECT_PRODUIT + "&boutique_id=eq." + boutique.id + filtre), chargerLive()]).then(function (res) {
      var p = res[0] && res[0][0];
      if (!p) {
        app.innerHTML = '<p class="erreur-page">Le produit « ' + esc(r.id) + ' » n\'existe pas ou n\'est plus en vente.</p>' +
          '<section class="bloc"><a class="bouton principal" href="' + lienJP() + '">Taper un autre numéro</a></section>';
        return;
      }
      p.offres.sort(function (a, b) { return a.ordre - b.ordre; });
      document.title = p.nom + " · " + boutique.nom;
      var ids = (p.suggestions || []).filter(Boolean);
      var sug = ids.length
        ? api("/rest/v1/produits?select=id,slug,nom,accroche,photos,photos_reelles,stock,offres(id,nom,prix,actif,ordre)&id=in.(" + ids.join(",") + ")&stock=gt.0")
        : Promise.resolve([]);
      return sug.catch(function () { return []; }).then(function (s) {
        dessinerProduit(p, s || [], r.src);
        direct("produit", ["produits", "lives", "live_promos"], function () {
          Promise.all([api("/rest/v1/produits?select=stock&id=eq." + p.id), chargerLive()]).then(function (x) {
            if (x[0] && x[0][0]) p.stock = x[0][0].stock;
            if (rafraichirProduit) rafraichirProduit(p);
          }).catch(function () {});
        });
      });
    });
  }
  var rafraichirProduit = null;

  function dessinerProduit(p, suggestions, source) {
    var photos = (p.photos_reelles || []).map(function (u) { return { u: u, reel: true }; })
      .concat((p.photos || []).map(function (u) { return { u: u, reel: false }; }));
    var moinsCher = p.offres.slice().sort(function (a, b) { return prix(a) - prix(b); })[0];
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

    h += '<section class="bloc haut">' + (p.code_live ? '<span class="code-jp">JP' + esc(p.code_live) + "</span>" : "") + "<h1>" + esc(p.nom) + "</h1>";
    if (p.accroche) h += '<p class="accroche">' + esc(p.accroche) + "</p>";
    if (p.description) h += '<p class="description">' + esc(p.description) + "</p>";
    h += '<div class="prix-depuis" id="prixDepuis">' + htmlDepuis(moinsCher) + "</div>";
    h += '<div id="stockLigne">' + htmlStock(p.stock) + "</div>";
    if (!p.photos_reelles || !p.photos_reelles.length) {
      h += '<p class="info">Photos réelles de l\'article : bientôt en ligne.</p>';
    }
    if (wa) h += '<a class="bouton leger" target="_blank" rel="noopener" href="' + esc(wa) + '">Demander une photo réelle sur WhatsApp</a>';
    h += "</section>";

    if (!enStock) {
      h += '<section class="bloc rupture"><b>Épuisé, bientôt de retour</b><p class="info">Cet article est en rupture. Revenez dans quelques jours.</p><a class="bouton leger" href="' + lienJP() + '">Voir les autres produits</a></section>';
      app.innerHTML = h; brancherGalerie(photos); return;
    }

    h += '<form id="form" novalidate>';
    h += '<section class="bloc"><h2><span class="etape">1</span>Votre choix</h2>';
    p.offres.forEach(function (o, i) {
      h += '<label class="choix"><input type="radio" name="offre" value="' + esc(o.id) + '"' + (i === Math.min(1, p.offres.length - 1) ? " checked" : "") + '>' +
        '<span class="t"><b>' + esc(o.nom) + "</b>" + (o.detail ? "<small>" + esc(o.detail) + "</small>" : "") + "</span>" +
        '<span class="p" data-offre="' + esc(o.id) + '">' + htmlPrix(o) + "</span></label>";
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

    h += htmlLivraisonPaiement(2, "");
    h += "</form>";
    h += '<div class="confiance"><div><b>Livraison</b>Tana et province</div><div><b>Mobile Money</b>Mvola, Orange, Airtel</div><div><b>Emballé</b>prêt à offrir</div></div>';
    app.innerHTML = h;
    brancherGalerie(photos);
    brancherFormulaire(p, source);
  }

  function htmlDepuis(o) {
    var pr = promo(o);
    var h = "À partir de " + (pr ? '<s class="prix-barre">' + ar(o.prix) + '</s> <b class="prix-live">' + ar(pr.prix_live) + "</b>" : "<b>" + ar(o.prix) + "</b>");
    if (pr) h += '<div class="bandeau-live">Prix live' + (pr.fin ? " jusqu'à " + new Date(pr.fin).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "") + (pr.reste != null ? " · plus que " + pr.reste + " à ce prix" : "") + "</div>";
    return h;
  }

  function htmlLivraisonPaiement(n, pseudo) {
    var h = '<section class="bloc"><h2><span class="etape">' + n + '</span>Livraison</h2>';
    h += '<label class="champ" for="nom">Votre nom</label><input class="entree" id="nom" autocomplete="name" maxlength="80" required value="' + esc(pseudo) + '">';
    h += '<label class="champ" for="tel">Téléphone</label><input class="entree" id="tel" type="tel" inputmode="tel" autocomplete="tel" placeholder="034 00 000 00" maxlength="20" required>';
    h += '<label class="champ" for="facebook">Votre nom ou lien Facebook <small>(facultatif)</small></label><input class="entree" id="facebook" maxlength="200" placeholder="Ex. Hery Rakoto ou facebook.com/hery" value="' + esc(pseudo) + '">';
    h += '<label class="champ">Où livrer ?</label><div class="deux">' +
      '<label class="choix"><input type="radio" name="zone" value="tana" checked><span class="t"><b>Antananarivo</b><small>' + ar(boutique.frais_tana) + "</small></span></label>" +
      '<label class="choix"><input type="radio" name="zone" value="province"><span class="t"><b>Autre ville</b><small>par taxi-brousse</small></span></label></div>';
    h += '<div id="blocVille" hidden><label class="champ" for="ville">Ville</label><input class="entree" id="ville" maxlength="60" placeholder="Ex. Toamasina"></div>';
    h += '<label class="champ" for="quartier">Quartier et repère <small>(ou gare routière pour la province)</small></label><input class="entree" id="quartier" maxlength="80" placeholder="Ex. Analakely, près de la pharmacie">';
    h += '<p class="info" id="infoZone"></p>';
    h += '<label class="champ" for="cadeau">Petit mot pour le cadeau <small>(facultatif)</small></label><input class="entree" id="cadeau" maxlength="200" placeholder="Joyeux Noël Papa !">';
    h += "</section>";
    h += '<section class="bloc"><h2><span class="etape">' + (n + 1) + '</span>Paiement</h2>';
    h += '<div class="resume" id="resume"></div>';
    h += '<p class="info">Choisissez votre moyen de paiement :</p><div class="modes" id="modes"></div>';
    h += '<p class="erreur" id="erreur" role="alert"></p>';
    h += "</section>";
    h += '<dialog class="fenetre" id="fenetre" aria-labelledby="fTitre"><form method="dialog" class="f-ferme"><button aria-label="Fermer">×</button></form>' +
      '<div class="f-entete" id="fEntete"><h3 id="fTitre"></h3></div><div class="f-corps"><div class="f-total"><span>Total à payer</span><b id="fTotal"></b></div>' +
      '<ol class="f-etapes" id="fEtapes"></ol>' +
      '<label class="cgv"><input type="checkbox" id="cgv"><span>J\'ai compris qu\'<b>un article payé n\'est pas remboursé</b>, même si je refuse le colis.</span></label>' +
      '<p class="erreur" id="fErreur" role="alert"></p>' +
      '<button class="bouton principal" id="valider" type="button">Commander</button>' +
      '<form method="dialog"><button class="bouton leger">Choisir un autre paiement</button></form></div></dialog>';
    return h;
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

  // Formulaire livraison + paiement, commun à la page produit et à la page JP.
  // o.sousTotal() : montant des articles ; o.avantMaj() : facultatif ; o.envoyer(client) : promesse -> {token}
  function brancherPaiement(f, o) {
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
        ? ["Vous validez la commande avec le bouton ci-dessous.", "Notre livreur vous appelle avant de passer.",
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
      if (o.avantMaj) o.avantMaj();
      var sous = o.sousTotal();
      var z = zone();
      document.getElementById("blocVille").hidden = z !== "province";
      var frais = z === "tana" ? boutique.frais_tana : (boutique.frais_depot_taxi_brousse || 0);
      document.getElementById("infoZone").textContent = z === "tana"
        ? "Livraison à domicile à Antananarivo : " + ar(boutique.frais_tana) + "."
        : "Nous déposons le colis au taxi-brousse. Le prix du trajet est payé par vous à l'arrivée. Paiement avant l'envoi.";
      var lignes = [["Articles", ar(sous)]];
      if (z === "tana") lignes.push(["Livraison Tana", ar(frais)]);
      else lignes.push(["Dépôt au taxi-brousse", boutique.frais_depot_taxi_brousse ? ar(frais) : "à confirmer"], ["Trajet taxi-brousse", "payé à l'arrivée"]);
      lignes.push(["Total à payer", ar(sous + frais)]);
      totalActuel = sous + frais;
      document.getElementById("resume").innerHTML = lignes.map(function (l) { return "<div><span>" + esc(l[0]) + "</span><span>" + esc(l[1]) + "</span></div>"; }).join("");
    }
    f.addEventListener("change", function (e) { if (e.target.name === "zone") dessinerModes(); maj(); });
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
      if (!document.getElementById("cgv").checked) { err.textContent = "Merci de cocher la case sur le remboursement."; return; }
      err.textContent = "";
      var bouton = document.getElementById("valider");
      bouton.disabled = true; bouton.textContent = "Envoi en cours…";
      o.envoyer({ nom: v("nom"), telephone: v("tel").replace(/[^0-9+]/g, ""), ville: z === "tana" ? "Antananarivo" : v("ville"), quartier: v("quartier"),
        zone: z, mode_paiement: modeChoisi, mot_cadeau: v("cadeau"), facebook: v("facebook"), cgv: true })
        .then(function (res) { location.href = lienCommande(res.token); })
        .catch(function (x) {
          err.textContent = x.message || "La commande n'a pas pu être envoyée. Réessayez.";
          bouton.disabled = false; bouton.textContent = "Réessayer";
        });
    });
    return maj;
  }

  function brancherFormulaire(p, source) {
    var f = document.getElementById("form");
    var qte = 1;
    var sortie = document.getElementById("qte");
    function offreChoisie() {
      var id = (f.querySelector('input[name="offre"]:checked') || {}).value;
      return p.offres.filter(function (o) { return o.id === id; })[0];
    }
    var maj = brancherPaiement(f, {
      avantMaj: function () {
        var o = offreChoisie();
        var max = Math.max(1, Math.floor(p.stock / (o ? o.unites : 1)));
        if (qte > max) qte = max;
        sortie.textContent = qte;
      },
      sousTotal: function () {
        var o = offreChoisie(), sous = o ? prix(o) * qte : 0;
        f.querySelectorAll('input[name="sugg"]:checked').forEach(function (c) { sous += +c.dataset.prix; });
        return sous;
      },
      envoyer: function (client) {
        var articles = [{ offre_id: offreChoisie().id, quantite: qte }];
        f.querySelectorAll('input[name="sugg"]:checked').forEach(function (c) { articles.push({ offre_id: c.value, quantite: 1 }); });
        var src = source || (etat.live ? "live" : null);
        return api("/rest/v1/rpc/passer_commande", { method: "POST", body: JSON.stringify({ p_boutique: C.boutique, p_client: client, p_articles: articles, p_source: src }) });
      }
    });
    document.getElementById("moins").onclick = function () { if (qte > 1) { qte--; maj(); } };
    document.getElementById("plus").onclick = function () { qte++; maj(); };
    rafraichirProduit = function (pp) {
      p.offres.forEach(function (o) { var el = app.querySelector('.p[data-offre="' + o.id + '"]'); if (el) el.innerHTML = htmlPrix(o); });
      var moinsCher = p.offres.slice().sort(function (a, b) { return prix(a) - prix(b); })[0];
      var d = document.getElementById("prixDepuis"); if (d) d.innerHTML = htmlDepuis(moinsCher);
      var s = document.getElementById("stockLigne"); if (s) s.innerHTML = htmlStock(pp.stock);
      maj();
    };
  }

  // ---------- page JP : les boutons du live ----------
  function produitsAffiches() {
    var ids = etat.affiches || [];
    if (!ids.length) return Promise.resolve([]);
    return api("/rest/v1/produits?" + SELECT_PRODUIT + "&id=in.(" + ids.join(",") + ")").then(function (l) {
      l = l || [];
      return ids.map(function (id) { return l.filter(function (p) { return p.id === id; })[0]; }).filter(Boolean);
    });
  }
  function htmlBoutonJP(p, grand) {
    var offres = (p.offres || []).slice().sort(function (a, b) { return prix(a) - prix(b); });
    var o = offres[0];
    var img = (p.photos_reelles && p.photos_reelles[0]) || (p.photos && p.photos[0]) || "img/logo.jpg";
    var tag = p.stock > 0 ? "a" : "div";
    return "<" + tag + ' class="jp-bouton' + (p.stock > 0 ? "" : " epuise") + (grand ? " grand" : "") + '"' + (p.stock > 0 ? ' href="' + lienProduit(p.code_live || p.slug, "live") + '"' : "") + ">" +
      '<img alt="" src="' + esc(img) + '"><span class="jp-code">JP' + esc(p.code_live) + "</span>" +
      '<span class="jp-nom">' + esc(p.nom) + "</span>" +
      '<span class="jp-prix">' + (o ? htmlPrix(o) : "") + "</span>" + htmlStock(p.stock) + "</" + tag + ">";
  }
  function pageJP() {
    document.title = "JP · " + boutique.nom;
    var saisie = "";
    function dessiner(liste) {
      var champ = document.getElementById("numero");
      if (champ) saisie = champ.value;
      var h = "";
      if (etat.live && liste.length) {
        h += '<section class="jp-entete"><span class="point-live"></span> EN DIRECT · ' + esc(etat.live.titre) + "</section>";
        h += '<p class="jp-aide">Touchez le produit que vous voulez :</p>';
        h += '<div class="jp-grille">' + liste.map(function (p) { return htmlBoutonJP(p, false); }).join("") + "</div>";
      } else {
        h += '<section class="bloc"><h1>Commander par numéro</h1><p class="info">' + (etat.live ? "Le live commence, les produits arrivent…" : "Pas de live en ce moment.") + " Tapez le numéro du produit (ex. 43) ou son nom.</p></section>";
      }
      h += '<section class="bloc"><form id="fNum" class="petit-form"><input class="entree" id="numero" inputmode="text" placeholder="Autre numéro : 43 ou bobon" autocomplete="off"><button class="bouton principal">OK</button></form><p class="erreur" id="errNum"></p></section>';
      app.innerHTML = h;
      var c = document.getElementById("numero"); c.value = saisie;
      document.getElementById("fNum").addEventListener("submit", function (e) {
        e.preventDefault();
        var ref = c.value.trim().replace(/^jp\s*/i, "");
        if (!ref) { document.getElementById("errNum").textContent = "Tapez un numéro."; return; }
        location.href = lienProduit(ref, etat.live ? "live" : null);
      });
    }
    function charger() { return chargerLive().then(produitsAffiches).then(dessiner); }
    return charger().then(function () {
      direct("jp", ["lives", "live_promos", "produits"], function () { charger().catch(function () {}); });
    });
  }

  // ---------- écran stock à montrer dans le live ----------
  function pageEcran() {
    document.body.classList.add("mode-ecran");
    document.title = "Écran live · " + boutique.nom;
    function charger() {
      return chargerLive().then(produitsAffiches).then(function (liste) {
        var h = '<div class="ecran-haut"><span class="point-live"></span> Commandez : <b>' + esc(location.host || "doubi-shop.com") + "/jp</b></div>";
        h += liste.length ? '<div class="ecran-grille n' + liste.length + '">' + liste.map(function (p) { return htmlBoutonJP(p, true); }).join("") + "</div>"
          : '<p class="ecran-vide">' + (etat.live ? "Choisissez les produits à afficher dans l'admin." : "Aucun live en cours.") + "</p>";
        app.innerHTML = h;
      });
    }
    return charger().then(function () {
      direct("ecran", ["lives", "live_promos", "produits"], function () { charger().catch(function () {}); }, null, 8000);
    });
  }

  // ---------- lien personnel d'un JP : /j/<jeton> ----------
  function pageJPPerso(r) {
    return api("/rest/v1/rpc/voir_jp", { method: "POST", body: JSON.stringify({ p_token: r.id }) }).then(function (j) {
      if (!j) { app.innerHTML = '<p class="erreur-page">Ce lien n\'est pas valide.</p>'; return; }
      if (j.statut !== "jp" && j.statut !== "annulee") { location.replace(lienCommande(r.id)); return; }
      if (j.statut === "annulee") {
        app.innerHTML = '<section class="bloc"><h1>JP expiré</h1><p>Ce JP (' + esc(j.numero) + ') n\'a pas été payé à temps et l\'article a été remis en vente.</p><a class="bouton principal" href="' + lienJP() + '">Voir les produits</a></section>';
        return;
      }
      document.title = "Ton JP " + j.numero + " · " + boutique.nom;
      var h = '<section class="bloc"><span class="code-jp">TON JP</span><h1>Merci ' + esc(j.pseudo || "") + " !</h1><p>Termine ta commande pour recevoir ton article.</p>";
      h += '<div class="resume">' + (j.articles || []).map(function (a) {
        return "<div><span>" + esc(a.quantite) + " × " + esc(a.nom) + "</span><span style=\"text-align:right;white-space:nowrap\">" + (a.prix_normal && a.prix_normal > a.prix ? '<s class="prix-barre">' + ar(a.prix_normal * a.quantite) + "</s><br>" : "") + "<b>" + ar(a.prix * a.quantite) + "</b></span></div>";
      }).join("") + "</div>";
      if (j.expire_le) h += '<p class="info alerte">Article réservé pour toi jusqu\'au ' + new Date(j.expire_le).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" }) + ".</p>";
      h += "</section><form id=\"form\" novalidate>" + htmlLivraisonPaiement(1, j.pseudo || "") + "</form>";
      app.innerHTML = h;
      brancherPaiement(document.getElementById("form"), {
        sousTotal: function () { return j.sous_total; },
        envoyer: function (client) { return api("/rest/v1/rpc/completer_jp", { method: "POST", body: JSON.stringify({ p_token: r.id, p_client: client }) }); }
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
    .then(function () {
      if (r.type === "c") return pageCommande(r);
      if (r.type === "j") return pageJPPerso(r);
      if (r.type === "jp") return pageJP();
      if (r.type === "ecran") return pageEcran();
      return pageProduit(r);
    })
    .catch(function (e) {
      app.innerHTML = '<p class="erreur-page">Impossible de charger la page. Vérifiez votre connexion puis réessayez.<br><small>' + esc(e.message) + '</small></p><p style="text-align:center"><button class="bouton" onclick="location.reload()">Réessayer</button></p>';
    });
})();
