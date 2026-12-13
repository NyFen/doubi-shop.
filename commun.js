// Outils partagés par l'admin et l'app livreur : QR, étiquettes, photos.
window.DoubiCommun = (function () {
  "use strict";
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function ar(n) { return Number(n || 0).toLocaleString("fr-FR").replace(/ | /g, " ") + " Ar"; }

  function qrSvg(texte) {
    var q = window.qrcode(0, "M");
    q.addData(texte); q.make();
    return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }

  // tailles des étiquettes (mm) selon la largeur du rouleau
  var TAILLES = { "58": { colis: [58, 80], produit: [58, 30] }, "80": { colis: [80, 100], produit: [80, 40] } };

  function etiquettesColis(liste, boutique, largeur) {
    var t = TAILLES[largeur] || TAILLES["80"];
    return liste.map(function (c) {
      var aEncaisser = c.mode_paiement === "livraison";
      var articles = (c.commande_articles || []).map(function (a) { return esc(a.quantite) + " × " + esc(a.nom); }).join("<br>");
      return '<div class="etq etq-colis" style="width:' + t.colis[0] + "mm;height:" + t.colis[1] + 'mm">' +
        '<div class="etq-haut"><b>' + esc(boutique) + '</b><span>' + esc(c.numero) + "</span></div>" +
        '<div class="etq-milieu"><div class="etq-qr">' + qrSvg("DOUBI " + c.numero) + "</div>" +
        '<div class="etq-client"><b>' + esc(c.client_nom) + "</b><br>" + esc(c.client_tel) + "<br>" + esc(c.ville) + (c.quartier ? "<br>" + esc(c.quartier) : "") +
        (c.zone === "province" ? "<br><i>Taxi-brousse</i>" : "") + "</div></div>" +
        '<div class="etq-articles">' + articles + "</div>" +
        (c.mot_cadeau ? '<div class="etq-mot">« ' + esc(c.mot_cadeau) + " »</div>" : "") +
        '<div class="etq-argent' + (aEncaisser ? " encaisser" : "") + '">' + (aEncaisser ? "À ENCAISSER : " + ar(c.total) : "DÉJÀ PAYÉ") + "</div></div>";
    }).join("");
  }

  function etiquettesProduit(p, prix, n, largeur) {
    var t = TAILLES[largeur] || TAILLES["80"];
    var une = '<div class="etq etq-produit" style="width:' + t.produit[0] + "mm;height:" + t.produit[1] + 'mm">' +
      '<div class="etq-qr">' + qrSvg("DOUBI " + (p.code || p.slug)) + '</div><div><b>' + esc(p.nom) + "</b><br>" + esc(p.code || "") +
      '<div class="etq-prix">' + ar(prix) + "</div><small>Doubi</small></div></div>";
    var h = ""; for (var i = 0; i < n; i++) h += une;
    return h;
  }

  function imprimer(html, largeur, type) {
    var t = (TAILLES[largeur] || TAILLES["80"])[type];
    var zone = document.getElementById("impression");
    zone.innerHTML = '<style>@page{size:' + t[0] + "mm " + t[1] + "mm;margin:0}</style>" + html;
    setTimeout(function () { window.print(); }, 150);
  }

  // réduit une photo avant envoi (max 1200 px, JPEG)
  function reduireImage(fichier, max) {
    max = max || 1200;
    return new Promise(function (ok, ko) {
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.width, img.height));
        var cv = document.createElement("canvas");
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        cv.toBlob(function (b) { b ? ok(b) : ko(new Error("Photo illisible")); }, "image/jpeg", 0.85);
        URL.revokeObjectURL(img.src);
      };
      img.onerror = function () { ko(new Error("Photo illisible")); };
      img.src = URL.createObjectURL(fichier);
    });
  }

  function envoyerPhoto(C, jeton, bucket, chemin, blob) {
    return fetch(C.supabaseUrl + "/storage/v1/object/" + bucket + "/" + chemin, {
      method: "POST",
      headers: { apikey: C.supabaseKey, Authorization: "Bearer " + jeton, "Content-Type": "image/jpeg", "x-upsert": "false" },
      body: blob
    }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) { throw new Error(d.message || "Envoi de la photo impossible"); });
      return chemin;
    });
  }

  function lienPhotoPrivee(C, jeton, bucket, chemin) {
    return fetch(C.supabaseUrl + "/storage/v1/object/sign/" + bucket + "/" + chemin, {
      method: "POST", headers: { apikey: C.supabaseKey, Authorization: "Bearer " + jeton, "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn: 3600 })
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.signedURL) throw new Error("Photo introuvable");
      return C.supabaseUrl + "/storage/v1" + d.signedURL;
    });
  }

  function urlPublique(C, bucket, chemin) { return C.supabaseUrl + "/storage/v1/object/public/" + bucket + "/" + chemin; }

  return { esc: esc, ar: ar, qrSvg: qrSvg, etiquettesColis: etiquettesColis, etiquettesProduit: etiquettesProduit, imprimer: imprimer,
    reduireImage: reduireImage, envoyerPhoto: envoyerPhoto, lienPhotoPrivee: lienPhotoPrivee, urlPublique: urlPublique };
})();
