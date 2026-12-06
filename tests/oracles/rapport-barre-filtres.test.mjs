// TF-3019 (re-audit 20261201a, constat « run-oracles-design --rendu FAIL sur le gabarit : barre de filtres à 390 px ») — la barre de
// filtres des listes du rapport POC-to-Prod (règles, plan, tests, analyses, composants, dictionnaire, matrice de traçabilité) tient
// la règle V30 de `render_page.py` (digit-ai-page-html) : un champ et son bouton d'une même rangée ont le même haut et la même
// hauteur, à 1 px près.
//
// Mesuré avant correction, sur le rapport rendu depuis `rapport-data-riche.json` et rendu déplié (voir plus bas) : le champ de
// recherche (`.adr-search`) fait 33 px, le bouton « Réinitialiser » (`.adr-reset`) 31 px, un bouton de filtre (`.adr-fbtn`) 32 px,
// parce que chaque classe a sa taille de police et que la hauteur de la boîte venait du texte. Une sonde de session sur les 104
// barres des vues et des domaines mesure 2 px d'écart à 1 280 px (104 barres sur 104) et à 390 px (64 sur 104, les autres ayant le
// champ sur sa propre rangée). V30 est bloquante : le re-audit en comptait 7 sur le rapport du produit.
//
// Pourquoi la porte ne le voyait pas : les barres vivent dans des vues et des panneaux masqués, que ni l'état initial ni
// `--matrice-etats` n'ouvrent (état « NON JOUÉ : aucun déclencheur de filtre »), et `--etats-ouverts` s'arrête sur un champ replié
// (constat porté au socle, hors de ce dépôt). Le contrôle exécuté ci-dessous déplie donc lui-même une COPIE du rapport.
//
// La correction : une seule règle de hauteur commune aux trois contrôles (`box-sizing:border-box;min-height`), aucune couleur ni
// aucun seuil changés. Deux familles de preuves : statique (la feuille du gabarit) et exécutée (V30 réel, si le socle et son
// navigateur sont sur le poste).
//
// Lancer : node --test tests/oracles/rapport-barre-filtres.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GABARIT = path.join(RACINE, 'deliverables', 'templates', 'rapport-audit-poc-to-prod.template.html');
const AGENTS = process.env.FORGE_AGENTS_ROOT ?? path.resolve(RACINE, '..', 'digit-ai-forge-agents');
const RENDER = path.join(AGENTS, '.claude', 'skills', 'digit-ai-page-html', 'scripts', 'render_page.py');
const CONTROLES = ['adr-fbtn', 'adr-search', 'adr-reset'];

/** Les déclarations d'une classe, fusionnées sur toutes les règles dont un sélecteur est EXACTEMENT `.<classe>`. */
function declarations(css, classe) {
  const decl = {};
  for (const m of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const sel = m[1].split(',').map((s) => s.trim());
    if (!sel.includes(`.${classe}`)) continue;
    for (const d of m[2].split(';')) {
      const i = d.indexOf(':');
      if (i > 0) decl[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
  }
  return decl;
}

const css = ((fs.readFileSync(GABARIT, 'utf8').match(/<style>([\s\S]*?)<\/style>/) ?? [])[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');

test('TF-3019 statique — le champ de recherche, le bouton de filtre et le bouton de réinitialisation partagent la même hauteur minimale', () => {
  assert.ok(css, 'feuille de style du gabarit introuvable');
  const hauteurs = CONTROLES.map((c) => declarations(css, c)['min-height'] ?? declarations(css, c).height);
  assert.ok(hauteurs.every(Boolean), `un contrôle de la barre sans hauteur déclarée : ${JSON.stringify(Object.fromEntries(CONTROLES.map((c, i) => [c, hauteurs[i]])))}`);
  assert.equal(new Set(hauteurs).size, 1, `hauteurs différentes entre les contrôles d'une même rangée : ${hauteurs.join(' / ')}`);
});

test('TF-3019 statique — la hauteur commune compte la bordure et le remplissage (box-sizing), sinon le champ et les boutons divergent encore', () => {
  for (const c of CONTROLES) {
    assert.equal(declarations(css, c)['box-sizing'], 'border-box', `.${c} sans box-sizing:border-box : la bordure par défaut d'un champ et d'un bouton diffère`);
  }
});

test('TF-3019 statique — la rangée garde son retour à la ligne et son alignement centré (la correction ne déplace pas la mise en page)', () => {
  const rangee = declarations(css, 'adr-filterbar');
  assert.equal(rangee['flex-wrap'], 'wrap');
  assert.equal(rangee['align-items'], 'center');
});

test('TF-3019 exécuté — V30 de render_page.py ne relève aucun champ désaligné de son bouton à 390 px, rapport déplié', (t) => {
  if (!fs.existsSync(RENDER)) return t.skip('socle digit-ai-page-html absent de ce poste (FORGE_AGENTS_ROOT ou ../digit-ai-forge-agents) — contrôle exécuté non jouable ici');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tf3019-filtres-'));
  const html = path.join(dossier, 'rapport.html');
  const g = spawnSync(process.execPath, [path.join(RACINE, 'tools', 'build-rapport.mjs'), path.join(RACINE, 'tests', 'fixtures', 'rapport-data-riche.json'),
    '--tenant', path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml'), '--out', html], { encoding: 'utf8' });
  assert.equal(g.status, 0, g.stderr);
  // Une COPIE dépliée : les vues masquées deviennent visibles, les menus de filtre restent fermés. L'original n'est pas touché.
  const deplie = path.join(dossier, 'deplie.html');
  fs.writeFileSync(deplie, fs.readFileSync(html, 'utf8').replace('</head>', '<style>[hidden]{display:block!important}.adr-fpanel{display:none!important}</style></head>'));
  const r = spawnSync('python', [RENDER, deplie, '--widths', '390', '--output', 'json', '--out', path.join(dossier, 'png'), '--hauteur-max', '200000', '--timeout', '120000'],
    { encoding: 'utf8', timeout: 240000, maxBuffer: 1e8, env: { ...process.env, PYTHONUTF8: '1' } });
  let d;
  try { d = JSON.parse(r.stdout); } catch { return t.skip(`render_page.py n'a pas rendu de JSON (python ou Playwright absent ? exit ${r.status}) : ${String(r.stderr).slice(0, 160)}`); }
  const v30 = d.breakpoints?.['390']?.issues?.champ_bouton_desaligne;
  assert.ok(Array.isArray(v30), 'la famille champ_bouton_desaligne (V30) est absente du rendu : render_page.py a changé de forme');
  assert.deepEqual(v30.map((x) => `${x.what} : ${x.detail}`.slice(0, 240)), [], `V30 : ${v30.length} champ(s) désaligné(s) de leur bouton`);
});
