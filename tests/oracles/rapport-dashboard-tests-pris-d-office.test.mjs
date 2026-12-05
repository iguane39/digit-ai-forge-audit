// TF-2931 (consigne du porteur du 30/11/2026) — « Il doit alors être intégré au prochain rapport d'audit s'il a lieu. »
// forge-tests écrit le Dashboard tests dans output/ du produit à chaque audit de tests (TF-2926). Quand build-rapport
// dépose le rendu chez le produit (`--copie-output <output/05-audits>`) sans `--dashboard-tests`, il prend d'office le
// plus récent de output/, et le dit. Sens prouvés :
//   · VERT  — deux dashboards dans output/ : le plus récent (date, puis indice, « z » avant « aa ») est embarqué ;
//   · ROUGE construit — même dépôt sans aucun dashboard dans output/ : rien n'est embarqué, le manifeste le déclare ;
//   · l'option explicite garde la main : `--dashboard-tests` désigne un autre fichier, c'est lui qui est embarqué ;
//   · sans `--copie-output`, rien n'est deviné.
//
// Lancer : node --test tests/oracles/rapport-dashboard-tests-pris-d-office.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TENANT = path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml');
const DASHBOARD = path.join(RACINE, 'tests', 'fixtures', 'dashboard-tests-exemple.html');
const RICHE = path.join(RACINE, 'tests', 'fixtures', 'rapport-data-riche.json');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 180000, maxBuffer: 1e8 });

/** Un produit jetable : output/ (avec les dashboards demandés) et output/05-audits/ vide. */
function produit(dashboards) {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'tf2931-'));
  const output = path.join(racine, 'output');
  fs.mkdirSync(path.join(output, '05-audits'), { recursive: true });
  for (const nom of dashboards) fs.copyFileSync(DASHBOARD, path.join(output, nom));
  return { racine, output, audits: path.join(output, '05-audits') };
}
const rendre = (p, ...opts) => {
  const out = path.join(p.racine, 'espace', 'rapport.html');
  const r = node([path.join(RACINE, 'tools', 'build-rapport.mjs'), RICHE, '--tenant', TENANT, '--out', out, ...opts]);
  return { r, html: r.status === 0 ? fs.readFileSync(out, 'utf8') : '' };
};
const nomEmbarque = (html) => {
  const m = /<script type="application\/json" id="dashboard-tests-donnees">([\s\S]*?)<\/script>/.exec(html);
  return m ? JSON.parse(m[1]).nom : null;
};

test('TF-2931 vert — le plus récent Dashboard tests de output/ est pris d office et embarqué', () => {
  const p = produit([
    'Produit-99 - Dashboard tests - 20261129a.html',
    'Produit-99 - Dashboard tests - 20261130z.html',
    'Produit-99 - Dashboard tests - 20261130aa.html',
  ]);
  const { r, html } = rendre(p, '--copie-output', p.audits);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /Dashboard tests du produit pris d'office \(TF-2931\)/);
  assert.match(r.stdout, /rapport de tests détaillé embarqué/);
  assert.equal(nomEmbarque(html), 'Produit-99 - Dashboard tests - 20261130aa.html');
});

test('TF-2931 rouge construit — aucun Dashboard tests dans output/ : rien d embarqué, le manque est déclaré', () => {
  const p = produit([]);
  const { r, html } = rendre(p, '--copie-output', p.audits);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.doesNotMatch(r.stdout, /pris d'office/);
  assert.match(r.stdout, /rapport de tests détaillé non joint/);
  assert.equal(nomEmbarque(html), null);
});

test('TF-2931 — l option explicite garde la main sur le dashboard de output/', () => {
  const p = produit(['Produit-99 - Dashboard tests - 20261130a.html']);
  const { r, html } = rendre(p, '--copie-output', p.audits, '--dashboard-tests', DASHBOARD);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.doesNotMatch(r.stdout, /pris d'office/);
  assert.equal(nomEmbarque(html), 'dashboard-tests-exemple.html');
});

test('TF-2931 — sans --copie-output, rien n est deviné', () => {
  const p = produit(['Produit-99 - Dashboard tests - 20261130a.html']);
  const { r, html } = rendre(p);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.doesNotMatch(r.stdout, /pris d'office/);
  assert.equal(nomEmbarque(html), null);
});

// TF-3019 (re-audit 20261201a) — « copie-output prend un dashboard antérieur au commit audité » : le plus récent de output/ était
// embarqué même daté d'AVANT l'audit, donc d'un état du produit que le rapport n'audite pas. La fixture riche est datée du 10/08/2026.
test('TF-3019 rouge — le Dashboard tests le plus récent de output/ est ANTÉRIEUR à l audit : non pris d office, le refus est dit, le manque déclaré', () => {
  const p = produit(['Produit-99 - Dashboard tests - 20260701a.html', 'Produit-99 - Dashboard tests - 20260809z.html']);
  const { r, html } = rendre(p, '--copie-output', p.audits);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.doesNotMatch(r.stdout, /Dashboard tests du produit pris d'office/);
  assert.match(r.stdout, /ANTÉRIEUR à l'audit \(20260810\)/);
  assert.match(r.stdout, /20260809z\.html/, 'le refus doit nommer le dashboard écarté');
  assert.match(r.stdout, /rapport de tests détaillé non joint/);
  assert.equal(nomEmbarque(html), null);
});

test('TF-3019 vert — le Dashboard tests du JOUR de l audit, ou postérieur, reste pris d office (le sens vert du même cas)', () => {
  const p = produit(['Produit-99 - Dashboard tests - 20260701a.html', 'Produit-99 - Dashboard tests - 20260810a.html']);
  const { r, html } = rendre(p, '--copie-output', p.audits);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /pris d'office/);
  assert.equal(nomEmbarque(html), 'Produit-99 - Dashboard tests - 20260810a.html');
});
