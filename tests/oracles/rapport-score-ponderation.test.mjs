// TF-3019 (re-audit 20261201a, constat « pondération du score non publiée ») — le rapport PUBLIE la pondération de son score global.
// Le score global est la moyenne arithmétique des dimensions instruites (`calculs`, tools/rapport-poc-to-prod.mjs : somme des scores
// divisée par leur nombre, arrondie à 0,1) : à pondération égale, sans aucun coefficient. Le gabarit Markdown et dimensions.yaml
// parlent d'une « moyenne pondérée » sans publier de poids ; le rendu doit dire ce qui est calculé, au KPI et en vue Méthode.
//
// Lancer : node --test tests/oracles/rapport-score-ponderation.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RES } from '../../tools/rapport-engine.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('TF-3019 — le repère du KPI « score global » dit la pondération et le poids de chaque dimension, en français et en anglais', () => {
  assert.match(RES.fr.kpi.score[2](17, 18), /pondération égale : chaque dimension instruite pèse 1\/17, aucun coefficient/);
  assert.match(RES.en.kpi.score[2](17, 18), /equal weighting: each assessed dimension weighs 1\/17, no coefficient/);
  assert.match(RES.fr.kpi.score[2](0, 18), /1\/1/, 'aucune dimension instruite : pas de division par zéro dans le texte');
});

test('TF-3019 — la légende de la vue Méthode dit la même pondération, en français et en anglais', () => {
  assert.match(RES.fr.leg.score, /à pondération égale \(chaque dimension instruite pèse 1\/N, sans aucun coefficient\)/);
  assert.match(RES.en.leg.score, /with equal weighting \(each assessed dimension weighs 1\/N, no coefficient is applied\)/);
});

test('TF-3019 — le rapport rendu porte la pondération au KPI et en vue Méthode, avec le N réellement calculé', () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tf3019-pond-'));
  const html = path.join(dossier, 'rapport.html');
  const r = spawnSync(process.execPath, [path.join(RACINE, 'tools', 'build-rapport.mjs'), path.join(RACINE, 'tests', 'fixtures', 'rapport-data-valid.json'),
    '--tenant', path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml'), '--out', html], { encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const page = fs.readFileSync(html, 'utf8');
  const n = /(\d+) dimension\(s\) instruite\(s\) sur \d+ du référentiel — pondération égale : chaque dimension instruite pèse 1\/(\d+)/.exec(page);
  assert.ok(n, 'le repère du KPI ne publie pas la pondération');
  assert.equal(n[1], n[2], 'le poids publié (1/N) doit être celui du nombre de dimensions instruites');
  assert.match(page, /moyenne arithmétique des seules dimensions instruites, à pondération égale/);
});
