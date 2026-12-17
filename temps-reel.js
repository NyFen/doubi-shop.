// Temps réel Doubi : écoute les changements Supabase (stock, live, promos, commandes).
// Repli : si la connexion temps réel ne marche pas, la page revérifie toute seule.
(function () {
  "use strict";
  var client = null;
  function obtenir() {
    if (client) return client;
    if (!window.supabase || !window.DOUBI_CONFIG) return null;
    var C = window.DOUBI_CONFIG;
    client = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
    return client;
  }
  // tables : ["produits","lives"] ; rappel : fonction appelée (au plus 1 fois par seconde) ; jeton : session admin (facultatif)
  window.DoubiDirect = {
    ecouter: function (nom, tables, rappel, jeton, secoursMs) {
      var attente = null;
      function declencher() { if (attente) return; attente = setTimeout(function () { attente = null; rappel(); }, 700); }
      var cl = obtenir();
      if (cl) {
        try {
          if (jeton) cl.realtime.setAuth(jeton);
          var canal = cl.channel(nom);
          tables.forEach(function (t) { canal = canal.on("postgres_changes", { event: "*", schema: "public", table: t }, declencher); });
          canal.subscribe();
        } catch (e) { /* repli ci-dessous */ }
      }
      setInterval(function () { if (!document.hidden) rappel(); }, secoursMs || 15000);
      document.addEventListener("visibilitychange", function () { if (!document.hidden) rappel(); });
    },
    jeton: function (j) { var cl = obtenir(); if (cl && j) cl.realtime.setAuth(j); }
  };
})();
