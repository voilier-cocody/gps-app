const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "../routage.html"), "utf8");

function extraireFonction(nom) {
  const debut = html.indexOf(`function ${nom}(`);
  assert.notEqual(debut, -1, `Fonction ${nom} introuvable`);
  const fins = [
    html.indexOf("\n      function ", debut + 1),
    html.indexOf("\n      async function ", debut + 1),
  ].filter((index) => index !== -1);
  assert.ok(fins.length > 0, `Fin de ${nom} introuvable`);
  return html.slice(debut, Math.min(...fins));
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

test("accepte uniquement une grille compatible avec le GPX affiché", () => {
  const compatible = new Function(`${extraireFonction("grilleVentCompatible")}\nreturn grilleVentCompatible;`)();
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

test("place Update et Retour sous Menu sans déplacer Settings sur petit écran", () => {
  assert.match(html, /#panneau-menu\s*\{[^}]*top:\s*80px/);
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

test("conserve une syntaxe JavaScript valide dans les scripts inline", () => {
  for (const match of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (!/\bsrc\s*=/.test(match[1])) {
      assert.doesNotThrow(() => new Function(match[2]));
    }
  }
});
