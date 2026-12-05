// TF-3019 (re-audit 20261201a, constat « run-oracles-design --rendu FAIL sur le gabarit : radar sous 3:1 ») — le radar du rapport
// POC-to-Prod passe `oracle-contraste-series` (forge-design, CS1 : une marque de série tient 3:1 contre son fond, WCAG 1.4.11).
// Mesuré avant correction sur le rapport rendu : 4 constats CS1 en thème clair et sombre — les cinq anneaux de la grille (#DCE3EC sur
// blanc, 1,29:1) et le polygone des données, dont le remplissage translucide (18 %) rendait #D3DCE5 sur blanc (1,39:1) : l'oracle lit
// la couleur d'une marque dans son remplissage avant son trait.
//
// La correction ne touche ni une couleur ni un seuil : les anneaux se déclarent GRILLE (classe `radar-grille`, que l'oracle exclut
// des séries), l'aire translucide devient un polygone de FOND (`radar-aire-fond`, sans trait) et le polygone des données ne garde que
// son trait plein de 2 px. Deux familles de preuves : statiques (le balisage), et exécutée (l'oracle, si forge-design est sur le poste).
//
// Lancer : node --test tests/oracles/rapport-radar-contraste.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DESIGN = process.env.FORGE_DESIGN_ROOT ?? path.resolve(RACINE, '..', 'digit-ai-forge-design');
const oracle = path.join(DESIGN, 'oracles', 'oracle-contraste-series.mjs');
const sautSansDesign = fs.existsSync(oracle) ? false : 'forge-design absente de ce poste (FORGE_DESIGN_ROOT ou ../digit-ai-forge-design) — contrôle exécuté non jouable ici';
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 240000, maxBuffer: 1e8 });
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tf3019-radar-'));
const html = path.join(dossier, 'rapport.html');
const g = node([path.join(RACINE, 'tools', 'build-rapport.mjs'), path.join(RACINE, 'tests', 'fixtures', 'rapport-data-valid.json'),
  '--tenant', path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml'), '--out', html]);
assert.equal(g.status, 0, g.stderr);
const page = fs.readFileSync(html, 'utf8');
const radar = /<svg viewBox="0 0 460 290" class="radar"[\s\S]*?<\/svg>/.exec(page)?.[0] ?? '';

test('TF-3019 statique — les cinq anneaux sont une grille, l\'aire un fond sans trait, les données un trait plein sans remplissage', () => {
  assert.ok(radar, 'radar absent du rendu');
  assert.equal((radar.match(/<polygon id="radar-anneau-\d" class="radar-grille"/g) ?? []).length, 5);
  assert.match(radar, /<polygon id="radar-aire" class="radar-aire-fond"[^>]*fill="var\(--r-bleu\)" fill-opacity="0\.18" stroke="none"\/>/);
  assert.match(radar, /<polygon id="radar-donnees"[^>]*fill="none" stroke="var\(--r-bleu\)" stroke-width="2"\/>/);
});

test('TF-3019 statique — la correction ne baisse aucun seuil et ne change aucune couleur : mêmes jetons qu\'avant', () => {
  assert.match(radar, /stroke="var\(--r-trait\)"/);
  assert.match(radar, /fill="var\(--r-bleu\)"/);
  assert.doesNotMatch(radar, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'aucune couleur en dur dans le radar');
});

test('TF-3019 exécuté — oracle-contraste-series ne relève plus aucun CS1 sur le radar, en thème clair et sombre', { skip: sautSansDesign }, () => {
  const r = node([oracle, html, '--json-only']);
  const rapport = JSON.parse(r.stdout);
  const cs1 = (rapport.findings ?? []).filter((f) => f.regle === 'CS1' && /radar/.test(f.msg));
  assert.deepEqual(cs1.map((f) => f.msg.slice(0, 120)), [], `CS1 sur le radar : ${cs1.length}`);
  assert.notEqual(rapport.verdict, 'FAIL', JSON.stringify(rapport.findings).slice(0, 400));
});
