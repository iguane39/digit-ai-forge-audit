// TF-2925 (décision du porteur « A1 » du 30/11/2026) — l'onglet Tests du rapport d'audit porte le « Dashboard tests » HTML
// de forge-tests : embarqué compressé dans le rapport, ou lié au-delà du plafond ; son absence se dit au manifeste d'écarts.
//
// Ce banc prouve, à double sens quand une règle est en jeu :
//   · l'aller-retour est EXACT : la charge embarquée, décompressée, rend la source octet pour octet, et l'empreinte publiée
//     est celle de la source ; la préparation est déterministe (octet « système » de l'en-tête gzip fixé à 0xff) ;
//   · une page qui n'est pas du HTML, ou un fichier absent, est refusée (sortie 2 de build-rapport, rien d'écrit) ;
//   · avec l'option, l'onglet Tests existe même sans ligne dans tests[], et le rendu passe verifier-rapport-html ;
//     sans l'option, le manifeste d'écarts déclare le rapport de tests non joint (rouge construit : avec, il ne le dit pas) ;
//   · au-delà du plafond, le rapport LIE le fichier (lien relatif au rendu) et le manifeste dit qu'il doit voyager à côté ;
//   · la forme `vues` refuse l'option (sortie 2).
//
// Lancer : node --test tests/oracles/rapport-dashboard-tests.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { preparerDashboardTests, rendreRapportPocToProd, construireDonnees, PLAFOND_DASHBOARD_TESTS_OCTETS } from '../../tools/rapport-poc-to-prod.mjs';
import { loadYaml } from '../../tools/lib.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TENANT = path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml');
const DASHBOARD = path.join(RACINE, 'tests', 'fixtures', 'dashboard-tests-exemple.html');
const RICHE = path.join(RACINE, 'tests', 'fixtures', 'rapport-data-riche.json');
const VALIDE = path.join(RACINE, 'tests', 'fixtures', 'rapport-data-valid.json');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 180000, maxBuffer: 1e8 });
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'dashboard-tests-'));
const rendre = (nom, json, ...opts) => {
  const out = path.join(dossier, `${nom}.html`);
  const r = node([path.join(RACINE, 'tools', 'build-rapport.mjs'), json, '--tenant', TENANT, '--out', out, ...opts]);
  return { r, out, html: r.status === 0 ? fs.readFileSync(out, 'utf8') : '' };
};
const pack = loadYaml(path.join(RACINE, 'core', 'dimensions', 'dimensions.yaml'));
const OPTS = { dimensions: pack.dimensions, families: pack.families, lang: 'fr' };
const lireJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
/** La charge embarquée dans un rendu, décompressée. */
const chargeDuRendu = (html) => {
  const m = /<script type="application\/json" id="dashboard-tests-donnees">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, 'bloc de données du rapport de tests absent du rendu');
  const d = JSON.parse(m[1]);
  return { d, octets: zlib.gunzipSync(Buffer.from(d.gzip_base64, 'base64')) };
};

test('TF-2925 — préparation : aller-retour exact, empreinte de la source, déterministe, en-tête gzip indépendant de la plateforme', () => {
  const source = fs.readFileSync(DASHBOARD);
  const a = preparerDashboardTests(DASHBOARD), b = preparerDashboardTests(DASHBOARD);
  assert.equal(a.mode, 'embarque');
  assert.equal(a.gzip_base64, b.gzip_base64, 'deux préparations de la même source doivent donner la même charge');
  const gz = Buffer.from(a.gzip_base64, 'base64');
  assert.equal(gz[9], 0xff, 'octet « système » de l\'en-tête gzip fixé à 0xff (RFC 1952, inconnu)');
  assert.ok(zlib.gunzipSync(gz).equals(source), 'la charge décompressée doit rendre la source octet pour octet');
  assert.equal(a.sha256, crypto.createHash('sha256').update(source).digest('hex'));
  assert.equal(a.octets, source.length);
  assert.equal(PLAFOND_DASHBOARD_TESTS_OCTETS, 10 * 1024 * 1024);
});

test('TF-2925 — préparation : fichier absent, extension autre que .html, page sans balise <html> : refusés', () => {
  assert.throws(() => preparerDashboardTests(path.join(dossier, 'absent.html')), /introuvable/);
  const txt = path.join(dossier, 'pas-une-page.txt'); fs.writeFileSync(txt, '<html></html>');
  assert.throws(() => preparerDashboardTests(txt), /\.html est attendue/);
  const nu = path.join(dossier, 'nu.html'); fs.writeFileSync(nu, 'rien de HTML ici');
  assert.throws(() => preparerDashboardTests(nu), /<html>/);
});

test('TF-2925 — build-rapport --dashboard-tests : onglet Tests avec le bloc embarqué, charge exacte, porte de rendu verte', () => {
  const { r, out, html } = rendre('embarque', RICHE, '--dashboard-tests', DASHBOARD);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /rapport de tests détaillé embarqué/);
  assert.match(html, /<section class="vue" id="v-tests"/);
  assert.match(html, /id="dashboardTests" data-dt-mode="embarque"/);
  for (const geste of ['afficher', 'ouvrir', 'telecharger']) assert.match(html, new RegExp(`data-dt="${geste}"`), `bouton ${geste} absent`);
  assert.match(html, /<iframe class="dt-cadre" id="dt-cadre"[^>]*sandbox="allow-scripts" hidden>/);
  const { d, octets } = chargeDuRendu(html);
  assert.ok(octets.equals(fs.readFileSync(DASHBOARD)), 'la charge du rendu doit rendre la source octet pour octet');
  assert.equal(d.nom, 'dashboard-tests-exemple.html');
  assert.doesNotMatch(html, /Rapport de tests détaillé de forge-tests non joint/, 'joint, il ne doit pas être déclaré absent');
  const g = node([path.join(RACINE, 'tools', 'verifier-rapport-html.mjs'), out, '--sans-oracles-design']);
  assert.equal(g.status, 0, `${g.stdout}\n${g.stderr}`);
});

test('TF-2925 — l\'onglet Tests existe avec le seul rapport de tests, sans ligne dans tests[] ; sans lui, il n\'existe pas', () => {
  const data = lireJson(VALIDE); delete data.tests;
  const dt = preparerDashboardTests(DASHBOARD);
  const avec = rendreRapportPocToProd(data, { ...OPTS, tenant: 'Exemple', dashboardTests: dt });
  assert.ok(avec.vues.some((v) => v.id === 'v-tests' && v.meta === 'rapport détaillé'), 'onglet Tests attendu avec le seul rapport de tests');
  const sans = rendreRapportPocToProd(data, { ...OPTS, tenant: 'Exemple' });
  assert.ok(!sans.vues.some((v) => v.id === 'v-tests'), 'sans tests[] ni rapport de tests, pas d\'onglet Tests');
});

test('TF-2925 — manifeste d\'écarts : non joint, déclaré ; embarqué, rien ; lié, il dit que le fichier voyage à côté', () => {
  const data = lireJson(RICHE);
  const sans = construireDonnees(data, OPTS).ecarts;
  assert.ok(sans.some((e) => /Rapport de tests détaillé de forge-tests non joint/.test(e)), 'l\'absence doit être déclarée');
  const embarque = construireDonnees(data, { ...OPTS, dashboardTests: preparerDashboardTests(DASHBOARD) }).ecarts;
  assert.ok(!embarque.some((e) => /Rapport de tests détaillé/.test(e)), 'embarqué, aucun écart');
  const lie = construireDonnees(data, { ...OPTS, dashboardTests: preparerDashboardTests(DASHBOARD, { plafond: 10 }) }).ecarts;
  assert.ok(lie.some((e) => /lié, non embarqué/.test(e) && /dashboard-tests-exemple\.html/.test(e)), 'le lien doit être déclaré avec le fichier à joindre');
});

test('TF-2925 — au-delà du plafond : lien relatif au rendu, aucune charge embarquée', () => {
  const sortie = path.join(dossier, 'sous', 'rapport.html');
  const dt = preparerDashboardTests(DASHBOARD, { sortie, plafond: 10 });
  assert.equal(dt.mode, 'lien');
  assert.equal(dt.gzip_base64, undefined);
  assert.equal(dt.lien, path.relative(path.dirname(sortie), DASHBOARD).split(path.sep).join('/'));
  const { html } = rendreRapportPocToProd(lireJson(RICHE), { ...OPTS, tenant: 'Exemple', dashboardTests: dt });
  assert.match(html, /id="dashboardTests" data-dt-mode="lien"/);
  assert.match(html, /<a class="btn" href="[^"]*dashboard-tests-exemple\.html" target="_blank" rel="noopener">/);
  assert.doesNotMatch(html, /id="dashboard-tests-donnees"/);
});

test('TF-2925 — option refusée en forme vues, et sur un fichier absent (sortie 2, rien d\'écrit)', () => {
  const vues = rendre('vues', RICHE, '--forme', 'vues', '--dashboard-tests', DASHBOARD);
  assert.equal(vues.r.status, 2);
  assert.match(vues.r.stderr, /forme « vues » ne porte pas/);
  const absent = rendre('absent', RICHE, '--dashboard-tests', path.join(dossier, 'nulle-part.html'));
  assert.equal(absent.r.status, 2);
  assert.match(absent.r.stderr, /introuvable/);
  assert.ok(!fs.existsSync(absent.out), 'aucun rendu ne doit être écrit quand le rapport de tests est refusé');
});
