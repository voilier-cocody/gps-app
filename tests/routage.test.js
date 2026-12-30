const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "../routage.html"), "utf8");

function extraireFonction(nom) {
  const debutFunction = html.indexOf(`function ${nom}(`);
  assert.notEqual(debutFunction, -1, `Fonction ${nom} introuvable`);
  const debut = html.slice(debutFunction - 6, debutFunction) === "async "
    ? debutFunction - 6
    : debutFunction;
  const fins = [
    html.indexOf("\n      function ", debut + 1),
    html.indexOf("\n      async function ", debut + 1),
  ].filter((index) => index !== -1);
  assert.ok(fins.length > 0, `Fin de ${nom} introuvable`);
  return html.slice(debut, Math.min(...fins));
}

function creerPolling({ tempsInitial = null, reponses }) {
  let callback = null;
  let index = 0;
  let chargements = 0;
  const cleared = [];
  const logs = [];
  const setInterval = (fn, ms) => {
    callback = fn;
    assert.equal(ms, 30000);
    return 17;
  };
  const clearInterval = (id) => cleared.push(id);
  const fetchSansCache = async () => {
    const reponse = reponses[Math.min(index++, reponses.length - 1)];
    if (reponse instanceof Error) throw reponse;
    return { ok: reponse.ok, text: async () => reponse.texte };
  };
  const api = new Function(
    "tempsInitial", "setInterval", "clearInterval", "fetchSansCache", "urlGpx", "modeleCourant", "charger", "logAction",
    `let pollEnCours = null;
     let dernierTempsGpx = tempsInitial;
     ${extraireFonction("lancerPolling")}
     return { lancerPolling, getPoll: () => pollEnCours };`
  )(tempsInitial, setInterval, clearInterval, fetchSansCache, () => "route.gpx", "gfs_seamless",
    async () => { chargements++; }, (message, ok) => logs.push({ message, ok }));
  api.lancerPolling();
  return {
    executer: () => callback(),
    get chargements() { return chargements; },
    get cleared() { return cleared; },
    get logs() { return logs; },
    get poll() { return api.getPoll(); },
  };
}

function creerBasculeAutomate(ecrireAutomate, { actifInitial = true, chargeInitiale = true, token = "pat" } = {}) {
  const caseAutomate = { checked: actifInitial, disabled: false };
  const classes = new Set();
  const statut = {
    textContent: "",
    classList: {
      add: (nom) => classes.add(nom),
      remove: (nom) => classes.delete(nom),
    },
  };
  const logs = [];
  const basculer = new Function(
    "$", "cfg", "ecrireAutomate", "logAction", "actifInitial", "chargeInitiale",
    `let automateExistant = true;
     let automateActif = actifInitial;
     let automateCharge = chargeInitiale;
     ${extraireFonction("basculerAutomate")}
     return basculerAutomate;`
  )(
    (id) => id === "automateActif" ? caseAutomate : statut,
    () => ({ token, repo: "owner/repo" }),
    ecrireAutomate,
    (message, ok) => logs.push({ message, ok }),
    actifInitial,
    chargeInitiale
  );
  return { basculer, caseAutomate, statut, logs, classes };
}

test("construit une requête Open-Meteo avec des coordonnées appariées et le modèle choisi", () => {
  const fabriquerUrl = new Function(`${extraireFonction("construireUrlOpenMeteo")}\nreturn construireUrlOpenMeteo;`)();
  const url = new URL(fabriquerUrl(43.5, [5.5, 6], "icon_seamless"));

  assert.equal(url.searchParams.get("latitude"), "43.5,43.5");
  assert.equal(url.searchParams.get("longitude"), "5.5,6");
  assert.equal(url.searchParams.get("models"), "icon_seamless");
  assert.equal(url.searchParams.get("wind_speed_unit"), "kn");
});

test("utilise le mode moteur explicite avant l’ancien repli basé sur la vitesse", () => {
  const fabriquerEstMoteur = new Function("VITESSE_MOTEUR_ND", `${extraireFonction("estMoteur")}\nreturn estMoteur;`);
  const estMoteur = fabriquerEstMoteur(5);

  assert.equal(estMoteur({ vitesse: "5", moteur: "0" }), false);
  assert.equal(estMoteur({ vitesse: "4", moteur: "1" }), true);
  assert.equal(estMoteur({ vitesse: "5" }), true);
  assert.equal(estMoteur({ vitesse: "4" }), false);
});

test("lit et formate les périodes de vagues et de houle optionnelles", () => {
  const extensions = {
    vagues_m: "0.8",
    dir_vagues_deg: "0",
    periode_vagues_s: "8.3",
    houle_m: "0.5",
    dir_houle_deg: "180",
    periode_houle_s: "12.3",
    mode_mer: "total",
  };
  const pt = {
    getAttribute: (nom) => ({ lat: "43.5", lon: "5.5" })[nom],
    getElementsByTagName: (nom) => nom === "time" ? [{ textContent: "2026-12-21T06:00:00Z" }] : [],
  };
  const racine = { getElementsByTagName: (nom) => nom === "trkpt" ? [pt] : [] };
  const extraire = new Function("lireExtension", `${extraireFonction("extrairePoints")}\nreturn extrairePoints;`)(
    (point, nom) => extensions[nom] ?? null
  );
  const [point] = extraire(racine);
  assert.equal(point.periodeVagues, "8.3");
  assert.equal(point.periodeHoule, "12.3");
  assert.equal(point.modeMer, "total");

  const formater = new Function(`${extraireFonction("formatPeriodeMer")}\nreturn formatPeriodeMer;`)();
  assert.equal(formater("8.34"), " · 8.3 s");
  assert.equal(formater(12), " · 12.0 s");
  for (const invalide of [null, undefined, "", "abc", "8s", NaN, Infinity, 0, -1]) {
    assert.equal(formater(invalide), "");
  }
});

test("affiche les périodes et la vague totale sans changer les anciens GPX", () => {
  const tab = { innerHTML: "" };
  const elements = {
    "bandeau-point": { classList: { remove: () => {} } },
    "bandeau-tab": tab,
    "infos-alertes": { innerHTML: "" },
  };
  const point = {
    time: null,
    cap: null,
    vitesse: null,
    vagues: "0.8",
    dirVagues: "0",
    periodeVagues: "8.3",
    houle: "0.5",
    dirHoule: "180",
    periodeHoule: "12.3",
  };
  const maj = new Function(
    "$", "pointsRoutage", "distCumRoute", "distTotaleRoute", "depassementsPoint",
    "roseDesVents", "ventAfficheAuPoint", "fmtHeure", "modePoint",
    `${extraireFonction("formatPeriodeMer")}\n${extraireFonction("majBandeauPoint")}\nreturn majBandeauPoint;`
  )(
    (id) => elements[id], [point], [0], 0, () => [],
    (deg) => deg === 0 ? "N" : "S", () => null, () => "", () => ""
  );

  maj(0);
  assert.match(tab.innerHTML, /0\.8 m de N · 8\.3 s/);
  assert.match(tab.innerHTML, /0\.5 m de S · 12\.3 s/);

  point.periodeVagues = "invalide";
  point.periodeHoule = null;
  maj(0);
  assert.match(tab.innerHTML, /0\.8 m de N<\/td>/);
  assert.match(tab.innerHTML, /0\.5 m de S<\/td>/);
  assert.doesNotMatch(tab.innerHTML, /NaN|undefined|invalide/);

  point.modeMer = "total";
  point.periodeVagues = "8.3";
  point.houle = null;
  point.dirHoule = null;
  point.periodeHoule = null;
  maj(0);
  assert.match(tab.innerHTML, /🌊 Vague totale/);
  assert.match(tab.innerHTML, /0\.8 m de N · 8\.3 s/);
  assert.doesNotMatch(tab.innerHTML, /<td>Houle<\/td>|🌊 Vagues/);
});

test("dessine uniquement la flèche de vague totale quand la houle est absente", () => {
  const fleche = new Function("SEUILS_METEO", `${extraireFonction("flecheMerSvg")}\nreturn flecheMerSvg;`)([
    { code: "vagues", seuil: 2 },
    { code: "houle", seuil: 2 },
  ]);
  const total = fleche(1.2, 180, null, null);
  assert.equal((total.match(/<line /g) || []).length, 1);
  assert.equal((total.match(/<polygon /g) || []).length, 1);
  assert.doesNotMatch(total, /NaN|undefined/);

  const partitions = fleche(1.2, 180, 0.8, 190);
  assert.equal((partitions.match(/<line /g) || []).length, 2);
  assert.equal((partitions.match(/<polygon /g) || []).length, 2);
});

test("accepte uniquement une grille compatible avec le GPX affiché", () => {
  const compatible = new Function(`${extraireFonction("estSourceNoaa")}\n${extraireFonction("grilleVentCompatible")}\nreturn grilleVentCompatible;`)();
  const now = Date.parse("2026-01-01T12:00:00Z");
  const tempsGpx = new Date(now).toISOString();
  const data = { updatedAt: tempsGpx, runId: "run-1" };

  assert.equal(compatible(data, "run-1", tempsGpx, now), true);
  assert.equal(compatible(data, "run-2", tempsGpx, now), false);
  assert.equal(compatible(data, null, tempsGpx, now), false);
  assert.equal(compatible({ updatedAt: tempsGpx }, null, tempsGpx, now), true);
  assert.equal(compatible({ updatedAt: new Date(now - 31 * 60000).toISOString() }, null, tempsGpx, now), true);
  assert.equal(compatible({ ...data, updatedAt: new Date(now - 2 * 3600000).toISOString() }, "run-1", tempsGpx, now), true);
  assert.equal(compatible({ ...data, updatedAt: new Date(now - 7 * 3600000).toISOString() }, "run-1", tempsGpx, now), false);
  assert.match(html, /lireExtension\(meta, "donnees_run_id"\)\s*\|\|\s*lireExtension\(meta, "run_id"\)/);
});

test("filtre les modèles publiables et masque les anciens modèles NOAA", () => {
  const modeles = [
    { id: "gfs_seamless", label: "GFS" },
    { id: "icon_seamless", label: "ICON" },
    { id: "ecmwf_ifs025", label: "ECMWF" },
  ];
  const filtrer = new Function("MODELES_TOUS", `${extraireFonction("modelesDisponibles")}\nreturn modelesDisponibles;`)(modeles);
  assert.deepEqual(filtrer({ modeles_disponibles: ["gfs_seamless"] }).map((m) => m.id), ["gfs_seamless"]);
  assert.equal(filtrer({}).length, 3);
  assert.equal(filtrer({ modeles_disponibles: [] }).length, 0);

  const radios = modeles.map((m) => ({
    value: m.id,
    disabled: false,
    checked: false,
    hidden: null,
    parentElement: {
      classList: {
        toggle: (name, force) => { radios.find((r) => r.value === m.id).hidden = force; },
      },
    },
  }));
  const contexte = new Function("MODELES_TOUS", "document", `
    let MODELES = MODELES_TOUS.slice();
    let sourceMeteo = null;
    let secoursMeteo = null;
    let modeleCourant = "icon_seamless";
    ${extraireFonction("modelesDisponibles")}
    ${extraireFonction("appliquerModelesDisponibles")}
    return {
      appliquer: appliquerModelesDisponibles,
      get MODELES() { return MODELES; },
      get modeleCourant() { return modeleCourant; },
      get sourceMeteo() { return sourceMeteo; },
      get secoursMeteo() { return secoursMeteo; },
    };
  `)(modeles, { querySelectorAll: () => radios });
  contexte.appliquer({
    source: "NOAA NOMADS GFS + GFS-Wave",
    modeles_disponibles: ["gfs_seamless"],
    secours: { actif: true, source_nominale: "Open-Meteo ecmwf_ifs025", raison: "timeout" },
  });
  assert.equal(contexte.modeleCourant, "gfs_seamless");
  assert.equal(contexte.sourceMeteo, "NOAA NOMADS GFS + GFS-Wave");
  assert.equal(contexte.secoursMeteo.actif, true);
  assert.equal(radios[0].checked, true);
  assert.equal(radios[0].disabled, false);
  assert.equal(radios[1].disabled, true);
  assert.equal(radios[1].hidden, true);
  assert.equal(radios[2].hidden, true);
});

test("accepte une grille NOAA selon son cycle et refuse son expiration après 12 h", () => {
  const compatible = new Function(`${extraireFonction("estSourceNoaa")}\n${extraireFonction("grilleVentCompatible")}\nreturn grilleVentCompatible;`)();
  const now = Date.parse("2026-12-21T12:00:00Z");
  const data = {
    updatedAt: new Date(now - 7 * 3600000).toISOString(),
    runId: "run-1",
    source: "NOAA NOMADS GFS",
    cycle_debut: new Date(now - 7 * 3600000).toISOString(),
    times: [now - 3600000, now + 3600000].map((ms) => new Date(ms).toISOString().slice(0, 16)),
  };
  const tempsGpx = new Date(now).toISOString();
  assert.equal(compatible(data, "run-1", tempsGpx, now), true);
  assert.equal(compatible({ ...data, cycle_debut: undefined }, "run-1", tempsGpx, now), false);
  assert.equal(compatible({ ...data, times: [data.times[1], data.times[1]] }, "run-1", tempsGpx, now), false);
  assert.equal(compatible(data, "run-1", tempsGpx, now + 6 * 3600000), false);
  assert.equal(compatible(data, "run-2", tempsGpx, now), false);
  assert.equal(compatible({ ...data, source: "Open-Meteo" }, "run-1", tempsGpx, now), false);
});

test("autorise un routage NOAA de deux jours en visualisation si la grille couvre le routage affiché", () => {
  const compatible = new Function(`${extraireFonction("estSourceNoaa")}\n${extraireFonction("grilleVentCompatible")}\nreturn grilleVentCompatible;`)();
  const now = Date.parse("2026-12-23T12:00:00Z");
  const cycleMs = now - 2 * 86400000;
  const data = {
    updatedAt: new Date(cycleMs + 7 * 3600000).toISOString(),
    runId: "run-1",
    source: "NOAA NOMADS GFS",
    cycle_debut: new Date(cycleMs).toISOString(),
    times: [new Date(cycleMs).toISOString().slice(0, 16), new Date(now + 3600000).toISOString().slice(0, 16)],
  };
  const tempsGpx = new Date(cycleMs + 7 * 3600000).toISOString();

  assert.equal(compatible(data, "run-1", tempsGpx, now), false);
  assert.equal(compatible(data, "run-1", tempsGpx, now, true), true);
  assert.equal(compatible(data, "run-2", tempsGpx, now, true), false);
  assert.equal(compatible({
    ...data,
    times: [new Date(now + 3600000).toISOString().slice(0, 16), new Date(now + 7200000).toISOString().slice(0, 16)],
  }, "run-1", tempsGpx, now, true), false);
  const historiqueHorsHorizonCourant = {
    ...data,
    times: [new Date(cycleMs).toISOString().slice(0, 16), new Date(cycleMs + 86400000).toISOString().slice(0, 16)],
  };
  assert.equal(compatible(historiqueHorsHorizonCourant, "run-1", tempsGpx, now + 3 * 86400000, true), true);
});

test("affiche un avertissement pour une grille NOAA ancienne en visualisation", () => {
  const element = { textContent: "" };
  const majAvertissement = new Function("$", `
    ${extraireFonction("estSourceNoaa")}
    ${extraireFonction("estCycleNoaaAncien")}
    ${extraireFonction("majAvertissementVentAncien")}
    return majAvertissementVentAncien;
  `)(() => element);
  const now = Date.parse("2026-12-23T12:00:00Z");
  const data = {
    source: "NOAA NOMADS GFS",
    cycle_id: "2026122100",
    cycle_debut: new Date(now - 2 * 86400000).toISOString(),
  };

  majAvertissement(data, now);
  assert.match(element.textContent, /2026122100/);
  assert.match(element.textContent, /visualisation seulement, pas pour un nouveau routage/);
  majAvertissement(null, now);
  assert.equal(element.textContent, "");
  assert.match(html, /id="avertissement-vent-ancien"/);
  assert.match(html, /grilleVentCompatible\(data, runIdGpx, dernierTempsGpx, Date.now\(\), true\)/);
});

test("affiche le secours NOAA GFS et efface le bandeau en mode nominal", () => {
  const element = { textContent: "" };
  const maj = new Function("$", `${extraireFonction("majAvertissementSecoursMeteo")}\nreturn majAvertissementSecoursMeteo;`)(() => element);

  maj({ actif: true, source_nominale: "Open-Meteo ecmwf_ifs025", raison: "timeout" });
  assert.match(element.textContent, /Secours NOAA GFS/);
  assert.match(element.textContent, /Open-Meteo ecmwf_ifs025 indisponible — timeout/);
  assert.match(element.textContent, /Routage et alertes basés sur NOAA/);

  maj({ actif: false });
  assert.equal(element.textContent, "");
  assert.match(html, /id="avertissement-secours-meteo"/);
});

test("utilise la source et l’heure du modèle comme titre du panneau", () => {
  const element = { textContent: "" };
  const maj = new Function("$", "estSourceNoaa", `${extraireFonction("heureModeleMeteo")}\n${extraireFonction("majAttributionMeteo")}\nreturn majAttributionMeteo;`)(
    () => element,
    (source) => typeof source === "string" && source.startsWith("NOAA NOMADS")
  );

  maj({ source: "Open-Meteo ecmwf_ifs025", modeleMeteo: "ecmwf_ifs025", modeleMarin: "ecmwf_wam025" });
  assert.equal(element.textContent, "Données : Open-Meteo · ecmwf_ifs025 + ecmwf_wam025");
  maj({ source: "Open-Meteo ecmwf_ifs025", modeleMeteo: "ecmwf_ifs025", modeleMarin: "ecmwf_wam025", mode_mer: "total", current: { time: "2026-12-29T07:00" } });
  assert.equal(element.textContent, "Données : Open-Meteo · ecmwf_ifs025 + ecmwf_wam025 · vague totale · modèle 29/12 07:00 UTC");
  maj({ source: "Open-Meteo ecmwf_ifs025", modeleMeteo: "ecmwf_ifs025", hourly: [{ time: "2026-12-29T00:00" }] });
  assert.equal(element.textContent, "Données : Open-Meteo · ecmwf_ifs025 · modèle 29/12 00:00 UTC");
  maj({ source: "NOAA NOMADS GFS + GFS-Wave" });
  assert.equal(element.textContent, "Données : NOAA/NCEP GFS + GFS-Wave");
  maj({ source: "NOAA NOMADS GFS + GFS-Wave", cycle_debut: "2026-12-27T12:00:00.000Z" });
  assert.equal(element.textContent, "Données : NOAA/NCEP GFS + GFS-Wave · modèle 27/12 12:00 UTC");
  assert.equal((html.match(/id="source-meteo"/g) || []).length, 1);
  assert.match(html, /<div id="source-meteo" class="infos-titre">Données : source inconnue<\/div>\s*<div id="infos-alertes">/);
  assert.doesNotMatch(html, /<div class="infos-titre">⚠️ Alertes<\/div>/);
});

test("aligne Settings sur les marges du panneau Alertes", () => {
  const menu = html.match(/#panneau-menu\s*\{([^}]*)\}/);
  assert.ok(menu, "Panneau Settings introuvable");
  assert.match(menu[1], /top:\s*12px/);
  assert.match(menu[1], /left:\s*12px/);
  assert.match(menu[1], /right:\s*auto/);
  assert.match(menu[1], /margin:\s*0/);
  assert.match(menu[1], /width:\s*min\(calc\(86vw - 70px\), 250px\)/);
  assert.doesNotMatch(menu[1], /top:\s*80px|right:\s*12px/);
  assert.match(html, /#panneau-infos\s*\{[^}]*top:\s*12px; left:\s*12px/);
  assert.match(html, /#panneau-infos\s*\{[^}]*max-width:\s*min\(72vw, 250px\)/);
  const media = html.match(/@media \(max-width: 600px\) \{([\s\S]*?)\n      \}/);
  assert.ok(media, "Media query petit écran absente");
  const css = media[1];
  assert.match(css, /#menu-haut\s*\{[^}]*flex-direction:\s*column/);
  assert.match(css, /#btnMenu\s*\{[^}]*order:\s*0/);
  assert.match(css, /#btnUpdate\s*\{[^}]*order:\s*1/);
  assert.match(css, /#btnQuitter\s*\{[^}]*order:\s*2/);
  assert.doesNotMatch(css, /#panneau-menu\s*\{/);
  assert.match(css, /#panneau-infos\s*\{[^}]*max-width:\s*calc\(100vw - 134px\)/);
});

test("limite le panneau Alertes complet à dix lignes visibles avec défilement", () => {
  const panneau = html.match(/#panneau-infos\s*\{([^}]*)\}/);
  assert.ok(panneau, "Panneau Alertes introuvable");
  assert.match(panneau[1], /max-height:\s*160px/);
  assert.match(panneau[1], /line-height:\s*16px/);
  assert.match(panneau[1], /overflow-y:\s*auto/);
  assert.match(html, /#infos-alertes \.danger\s*\{[^}]*margin-bottom:\s*0/);
  assert.match(html, /\.infos-titre\s*\{[^}]*margin-bottom:\s*0/);
  assert.match(html, /#comparaison-routages\s*\{[^}]*line-height:\s*16px[^}]*margin:\s*0/);
  assert.match(html, /#actions-texte\s*\{[^}]*line-height:\s*16px/);
  assert.match(html, /#actions-texte div\s*\{\s*margin:\s*0;\s*\}/);
});

test("construit des URLs distinctes pour les routes classique et évitement", () => {
  const fabriquerUrls = new Function("BASE", "modeRoute", `
    ${extraireFonction("urlGpx")}
    ${extraireFonction("urlRoutageJson")}
    return { urlGpx, urlRoutageJson };
  `);
  const urls = fabriquerUrls("https://example.test/", "classique");
  assert.equal(urls.urlGpx("gfs_seamless"), "https://example.test/routage/routage-gfs_seamless.gpx");
  assert.equal(urls.urlGpx("gfs_seamless", "evitement"), "https://example.test/routage/routage-evitement-gfs_seamless.gpx");
  assert.equal(urls.urlRoutageJson("gfs_seamless"), "https://example.test/routage-gfs_seamless.json");
  assert.equal(urls.urlRoutageJson("gfs_seamless", "evitement"), "https://example.test/routage-evitement-gfs_seamless.json");
});

test("compare les ETA et affiche explicitement un évitement inactif sans repli", () => {
  const element = { textContent: "" };
  const afficherSynthese = new Function("$", "modeRoute", "comparaisonRoutes", `
    ${extraireFonction("resumeRouteJson")}
    ${extraireFonction("afficherSyntheseComparaison")}
    return afficherSyntheseComparaison;
  `)((id) => {
    assert.equal(id, "comparaison-routages");
    return element;
  }, "evitement", true);

  afficherSynthese(
    { active: true, eta: "2026-01-01T12:00:00.000Z", duree_h: 12, dangersRoute: [{ code: "vent_fort" }] },
    { active: false, message: "Aucune route sûre dans l’horizon." }
  );
  assert.match(element.textContent, /Classique : 2026-01-01 12:00 UTC · 12 h · 1 danger\(s\) rouge\(s\)/);
  assert.match(element.textContent, /Évitement : Aucune route sûre dans l’horizon\./);
  assert.match(element.textContent, /Trait plein : évitement · pointillés : classique/);
  assert.doesNotMatch(element.textContent, /Évitement :[^\n]*ETA/);
  assert.match(html, /dashArray: "7 5"/);
  assert.match(html, /if \(!erreurRoute && \(routeComplete === "0"/);
});

test("signale explicitement un évitement qui réutilise la route classique", () => {
  const resume = new Function(`${extraireFonction("resumeRouteJson")}\nreturn resumeRouteJson;`)();
  const texte = resume({
    active: true,
    eta: "2026-12-23T18:35:18.638Z",
    duree_h: 31,
    dangersRoute: [],
    reutilise_routage_classique: true,
  }, "Évitement");

  assert.match(texte, /Évitement : 2026-12-23 18:35 UTC · 31 h · 0 danger\(s\) rouge\(s\) · route classique réutilisée \(déjà sûre\)/);
  assert.doesNotMatch(resume({ active: true, eta: null, duree_h: 31, dangersRoute: [] }, "Évitement"), /réutilisée/);
});

test("limite le panneau Alertes aux quatre messages les plus récents", () => {
  const actions = {
    children: [],
    get firstChild() { return this.children[0]; },
    appendChild(ligne) { this.children.push(ligne); },
    removeChild(ligne) { this.children.splice(this.children.indexOf(ligne), 1); },
  };
  const panneau = {
    classList: { remove: () => {} },
    scrollTop: 0,
    scrollHeight: 42,
  };
  const document = {
    createElement: () => ({
      children: [],
      appendChild(enfant) { this.children.push(enfant); },
    }),
  };
  const logAction = new Function("$", "document", `
    ${extraireFonction("logAction")}
    return logAction;
  `)((id) => id === "actions-texte" ? actions : panneau, document);

  for (let i = 1; i <= 6; i += 1) logAction(`message ${i}`, true);

  assert.equal(actions.children.length, 4);
  assert.deepEqual(
    actions.children.map((ligne) => ligne.children[0].textContent),
    ["message 3", "message 4", "message 5", "message 6"]
  );
  assert.equal(panneau.scrollTop, panneau.scrollHeight);
});

test("distingue les temps d’attente de la navigation à la voile et au moteur", () => {
  const modePoint = new Function("VITESSE_MOTEUR_ND", `
    ${extraireFonction("estMoteur")}
    ${extraireFonction("modePoint")}
    return modePoint;
  `)(5);

  assert.equal(modePoint({ attente: "1", moteur: "0", vitesse: "0" }), "⏸ Attente");
  assert.equal(modePoint({ attente: null, moteur: "1", vitesse: "5" }), "🚤 Moteur");
  assert.equal(modePoint({ attente: null, moteur: "0", vitesse: "6" }), "⛵ Voile");
  assert.match(html, /attente: lireExtension\(pt, "attente"\)/);
  assert.match(html, /lig\("Mode", modePoint\(p\)\)/);
});

test("utilise le mode du point de départ pour les segments moteur", () => {
  const estSegmentMoteur = new Function("VITESSE_MOTEUR_ND", `
    ${extraireFonction("estMoteur")}
    ${extraireFonction("estSegmentMoteur")}
    return estSegmentMoteur;
  `)(5);
  const voile = { moteur: "0", vitesse: "5" };
  const moteur = { moteur: "1", vitesse: "4" };

  assert.equal(estSegmentMoteur(voile, moteur), false);
  assert.equal(estSegmentMoteur(moteur, voile), true);
  assert.equal(estSegmentMoteur({ vitesse: "5" }, { vitesse: "4" }), true);
  assert.equal(estSegmentMoteur({ vitesse: "4" }, { vitesse: "6" }), false);
});

test("regroupe les segments moteur contigus en sections", () => {
  const sectionsMoteur = new Function("VITESSE_MOTEUR_ND", `
    ${extraireFonction("estMoteur")}
    ${extraireFonction("estSegmentMoteur")}
    ${extraireFonction("sectionsMoteur")}
    return sectionsMoteur;
  `)(5);
  const points = [
    { lat: 43, lon: 5, moteur: "0" },
    { lat: 43, lon: 5.1, moteur: "1" },
    { lat: 43, lon: 5.2, moteur: "1" },
    { lat: 43, lon: 5.3, moteur: "0" },
    { lat: 43, lon: 5.4, moteur: "1" },
    { lat: 43, lon: 5.5, moteur: "0" },
  ];

  assert.deepEqual(sectionsMoteur(points), [{ debut: 1, fin: 3 }, { debut: 4, fin: 5 }]);
  assert.deepEqual(sectionsMoteur(points.map((p) => ({ ...p, moteur: "0" }))), []);
});

test("dessine une ligne pointillée et un repère par section moteur", () => {
  const lignes = [];
  const marqueurs = [];
  const couche = {};
  const L = {
    polyline: (points, options) => {
      const appel = { points, options, couche: null };
      lignes.push(appel);
      return { addTo: (c) => { appel.couche = c; } };
    },
    marker: (latlng, options) => {
      const appel = { latlng, options, couche: null };
      marqueurs.push(appel);
      return { addTo: (c) => { appel.couche = c; } };
    },
    divIcon: (options) => options,
  };
  const ajouterIndicateursMoteur = new Function("L", "COULEUR_MOTEUR", "VITESSE_MOTEUR_ND", `
    ${extraireFonction("estMoteur")}
    ${extraireFonction("estSegmentMoteur")}
    ${extraireFonction("sectionsMoteur")}
    ${extraireFonction("ajouterIndicateursMoteur")}
    return ajouterIndicateursMoteur;
  `)(L, "#2563eb", 5);
  const points = [
    { lat: 43, lon: 5, moteur: "0" },
    { lat: 43, lon: 5.1, moteur: "1" },
    { lat: 43, lon: 5.2, moteur: "1" },
    { lat: 43, lon: 5.3, moteur: "0" },
    { lat: 43, lon: 5.4, moteur: "1" },
    { lat: 43, lon: 5.5, moteur: "0" },
  ];

  ajouterIndicateursMoteur(points, couche);

  assert.equal(lignes.length, 2);
  assert.equal(marqueurs.length, 2);
  assert.deepEqual(lignes[0].points, [[43, 5.1], [43, 5.2], [43, 5.3]]);
  assert.equal(lignes[0].options.color, "#2563eb");
  assert.equal(lignes[0].options.dashArray, "3 6");
  assert.equal(lignes[0].options.pane, "moteur");
  assert.equal(lignes[0].couche, couche);
  assert.deepEqual(marqueurs.map((m) => m.latlng), [[43, 5.1], [43, 5.4]]);
  assert.equal(marqueurs[0].options.icon.html, "🚤");
  assert.equal(marqueurs[0].options.pane, "moteur");
});

test("affiche la légende et les indicateurs sur les routes active et comparée", () => {
  assert.match(html, /id="legende-allures"/);
  assert.match(html, /<span class="legende-voile">⛵ Voile<\/span>/);
  assert.match(html, /<span class="legende-moteur">🚤 Moteur<\/span>/);
  assert.match(html, /<span class="legende-alerte">⚠️ Alerte<\/span>/);
  assert.match(html, /<span class="legende-danger">🔴 Danger<\/span>/);
  assert.match(html, /ajouterIndicateursMoteur\(points, coucheRoutage\)/);
  assert.match(html, /ajouterIndicateursMoteur\(points, coucheComparaison/);
  assert.match(html, /paneMoteur\.style\.zIndex = 450/);
});

test("détecte le premier routage disponible après Update sans GPX initial", async () => {
  const polling = creerPolling({ reponses: [
    { ok: true, texte: "<metadata><time>2026-12-22T12:00:00Z</time></metadata>" },
  ] });

  await polling.executer();

  assert.equal(polling.chargements, 1);
  assert.deepEqual(polling.cleared, [17]);
  assert.equal(polling.poll, null);
  assert.match(polling.logs[0].message, /Nouveau routage détecté/);
});

test("ne recharge que lorsque l’horodatage du routage change", async () => {
  const ancien = "<metadata><time>2026-12-22T11:00:00Z</time></metadata>";
  const nouveau = "<metadata><time>2026-12-22T12:00:00Z</time></metadata>";
  const polling = creerPolling({
    tempsInitial: "2026-12-22T11:00:00Z",
    reponses: [{ ok: true, texte: ancien }, { ok: true, texte: ancien }, { ok: true, texte: nouveau }],
  });

  await polling.executer();
  await polling.executer();
  assert.equal(polling.chargements, 0);
  assert.equal(polling.poll, 17);

  await polling.executer();
  assert.equal(polling.chargements, 1);
  assert.equal(polling.poll, null);
});

test("ne recharge pas tant que le routage est indisponible", async () => {
  const polling = creerPolling({ reponses: [{ ok: false, texte: "" }] });

  await polling.executer();

  assert.equal(polling.chargements, 0);
  assert.equal(polling.poll, 17);
  assert.match(polling.logs[0].message, /Attente du nouveau routage/);
});

test("ne répète l’alerte position périmée qu’une fois par épisode", () => {
  const messages = [];
  const contexte = new Function("logAction", `
    let positionPerimeeSignalee = false;
    ${extraireFonction("signalerPositionPerimee")}
    return {
      signaler: signalerPositionPerimee,
      get signalee() { return positionPerimeeSignalee; },
    };
  `)((message) => messages.push(message));

  contexte.signaler("1", "420");
  contexte.signaler("1", "421");
  assert.equal(messages.length, 1);
  assert.match(messages[0], /Position de départ périmée/);
  assert.equal(contexte.signalee, true);

  contexte.signaler("0", null);
  assert.equal(contexte.signalee, false);
  contexte.signaler("1", "500");
  contexte.signaler("1", "501");
  assert.equal(messages.length, 2);
});

test("lit AUTOMATE_METEO avec activation par défaut et valeurs false ou true", async () => {
  const reponses = [
    { status: 404, ok: false },
    { status: 200, ok: true, json: async () => ({ value: "false" }) },
    { status: 200, ok: true, json: async () => ({ value: "true" }) },
    { status: 200, ok: true, json: async () => ({ value: "FALSE" }) },
    { status: 500, ok: false },
  ];
  const appels = [];
  const gh = async (c, path) => {
    appels.push({ c, path });
    return reponses.shift();
  };
  const lire = new Function(
    "gh", "VARIABLE_AUTOMATE",
    `${extraireFonction("erreurAutomate")}\n${extraireFonction("lireAutomate")}\nreturn lireAutomate;`
  )(gh, "AUTOMATE_METEO");
  const c = { repo: "owner/repo" };

  assert.deepEqual(await lire(c), { existe: false, actif: true });
  assert.deepEqual(await lire(c), { existe: true, actif: false });
  assert.deepEqual(await lire(c), { existe: true, actif: true });
  assert.deepEqual(await lire(c), { existe: true, actif: true });
  await assert.rejects(() => lire(c), /lecture automate 500/);
  assert.ok(appels.every((appel) => appel.path === "/repos/owner/repo/actions/variables/AUTOMATE_METEO"));
});

test("explique les 403 de lecture et d’écriture avec la permission Variables requise", async () => {
  const gh = async () => ({ status: 403, ok: false });
  const lire = new Function(
    "gh", "VARIABLE_AUTOMATE",
    `${extraireFonction("erreurAutomate")}\n${extraireFonction("lireAutomate")}\nreturn lireAutomate;`
  )(gh, "AUTOMATE_METEO");
  const ecrire = new Function(
    "gh", "VARIABLE_AUTOMATE",
    `${extraireFonction("erreurAutomate")}\n${extraireFonction("ecrireAutomate")}\nreturn ecrireAutomate;`
  )(gh, "AUTOMATE_METEO");
  const c = { repo: "owner/repo" };

  await assert.rejects(() => lire(c), /lecture automate 403.*accès au dépôt.*Variables: Read and write/);
  await assert.rejects(() => ecrire(c, false, false), /écriture automate 403.*accès au dépôt.*Variables: Read and write/);
});

test("crée la variable absente avec 201 puis la met à jour avec PATCH et 204", async () => {
  const appels = [];
  const gh = async (c, path, opts) => {
    appels.push({ path, opts });
    return { status: opts.method === "POST" ? 201 : 204 };
  };
  const ecrire = new Function(
    "gh", "VARIABLE_AUTOMATE",
    `${extraireFonction("erreurAutomate")}\n${extraireFonction("ecrireAutomate")}\nreturn ecrireAutomate;`
  )(gh, "AUTOMATE_METEO");
  const c = { repo: "owner/repo" };

  await ecrire(c, false, false);
  await ecrire(c, true, true);

  assert.equal(appels[0].path, "/repos/owner/repo/actions/variables");
  assert.equal(appels[0].opts.method, "POST");
  assert.deepEqual(JSON.parse(appels[0].opts.body), { name: "AUTOMATE_METEO", value: "false" });
  assert.equal(appels[1].path, "/repos/owner/repo/actions/variables/AUTOMATE_METEO");
  assert.equal(appels[1].opts.method, "PATCH");
  assert.deepEqual(JSON.parse(appels[1].opts.body), { value: "true" });
});

test("refuse une écriture de la variable avec un statut inattendu", async () => {
  const ecrire = new Function(
    "gh", "VARIABLE_AUTOMATE",
    `${extraireFonction("erreurAutomate")}\n${extraireFonction("ecrireAutomate")}\nreturn ecrireAutomate;`
  )(async () => ({ status: 200 }), "AUTOMATE_METEO");

  await assert.rejects(
    () => ecrire({ repo: "owner/repo" }, true, true),
    /écriture automate 200/
  );
});

test("désactive la case pendant l’écriture et confirme que Update manuel reste possible", async () => {
  let terminer;
  const contexte = creerBasculeAutomate(() => new Promise((resolve) => { terminer = resolve; }));
  contexte.caseAutomate.checked = false;

  const promotion = contexte.basculer();
  assert.equal(contexte.caseAutomate.disabled, true);
  terminer();
  await promotion;

  assert.equal(contexte.caseAutomate.checked, false);
  assert.equal(contexte.caseAutomate.disabled, false);
  assert.equal(contexte.statut.textContent, "Planification coupée — Update manuel possible");
  assert.match(contexte.logs[0].message, /Update manuel reste possible/);
  assert.equal(contexte.logs[0].ok, true);
});

test("restaure la valeur précédente de la case si l’écriture échoue", async () => {
  const contexte = creerBasculeAutomate(async () => { throw new Error("refus"); });
  contexte.caseAutomate.checked = false;

  await contexte.basculer();

  assert.equal(contexte.caseAutomate.checked, true);
  assert.equal(contexte.caseAutomate.disabled, false);
  assert.match(contexte.statut.textContent, /Échec de modification/);
  assert.equal(contexte.classes.has("erreur"), true);
  assert.equal(contexte.logs[0].ok, false);
});

test("charge l’automate une fois sans conditionner le bouton Update manuel", () => {
  assert.equal((html.match(/chargerAutomate\(\);/g) || []).length, 1);
  assert.match(html, /\$\("automateActif"\)\.addEventListener\("change", basculerAutomate\)/);
  assert.match(html, /id="automateActif" disabled/);
  assert.match(html, /PAT requis pour gérer l’automate/);
  assert.doesNotMatch(extraireFonction("relancerWorkflow"), /automateCharge|automateActif|AUTOMATE_METEO/);
});

test("centre le bateau sur le point courant sans décalage de 100 px", () => {
  assert.match(html, /coqueMarker\.setLatLng\(m\.getLatLng\(\)\);\s*carte\.panTo\(m\.getLatLng\(\)\);/);
  assert.doesNotMatch(html, /\.add\(\[0, 100\]\)/);
});

test("conserve une syntaxe JavaScript valide dans les scripts inline", () => {
  for (const match of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (!/\bsrc\s*=/.test(match[1])) {
      assert.doesNotThrow(() => new Function(match[2]));
    }
  }
});
