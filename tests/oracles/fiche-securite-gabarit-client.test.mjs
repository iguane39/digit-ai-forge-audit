// TF-2799 — la fiche sécurité se juge CONTRE le gabarit que le client publie, et le trigramme vient de la déclaration.
// Relevé du 23/11/2026 (Produit-87, RT-2) : une fiche remplie au modèle du client (Compliance Pack du client, pseudonyme
// Client-A) rendait FAIL à FS1 (un `{{…}}` dans le script du modèle), FS2 (le modèle numérote autrement et n'a pas huit
// sections), FS4 (la ligne d'URL a un autre intitulé que « Dev »), FS5 (colonne d'intitulés à 32 % dans le modèle) et FS9 (le
// modèle ne porte pas d'identifiant `gd-`) ; PASS à FS3, FS3bis, FS6, FS7, FS8, FS10, FS11. Et `build-fiche` imprimait le code du
// tenant (« NH-SEC-DEV ») là où le prompt du client exige le trigramme du projet (« PRM-SEC-DEV »).
//
// La fixture `tests/fixtures/fiche-securite-modele-client-a.html` est un modèle FICTIF qui reprend ces cinq traits (sept sections
// en `h3` numérotées « 1. », un `{{…}}` dans son script, une ligne « Dev-team » et une ligne « Accès (URL de l'environnement) »,
// une colonne d'intitulés à 32 %, aucun identifiant `gd-`). Aucune donnée d'un client réel : tenant et projet sont inventés.
//
// À double sens : le sens ROUGE rejoue le défaut sur l'oracle d'avant (sans `--gabarit`) ; le sens VERT juge la même fiche contre le
// modèle ; et chaque règle de forme et de fond garde sa fixture rouge CONTRE le modèle (un faux positif corrigé ne perd pas le vrai).
//
// Lancer : node --test tests/oracles/fiche-securite-gabarit-client.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { juger, sectionsNumerotees } from '../../oracles/verifier-fiche-securite.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MODELE = path.join(RACINE, 'tests', 'fixtures', 'fiche-securite-modele-client-a.html');
const TENANT = path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000, maxBuffer: 1e8, cwd: RACINE });
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tf2799-'));
const statut = (r, regle) => (r.findings.find((f) => f.regle === regle) || {}).statut;

const VALEURS = {
  TRI: 'PRM', AAAAMMJJ: '20261205', i: 'a', projet: 'Produit-99 (PRM)', equipe: 'Équipe Dev-team A', url_dev: 'https://dev.produit-99.exemple.test/app',
  exposition: 'interne, derrière le portail', population: 'Collaborateurs du tenant (128)', restriction: 'assignation de rôle requise',
  invites: '0 (portail invités désactivé)', auth: 'SSO', donnees: 'aucune donnée personnelle', secrets: 'coffre de secrets', journaux: 'centralisés',
  validateur: 'Responsable sécurité',
};
/** Une fiche remplie au modèle : les champs du CORPS sont remplis, le script du modèle reste tel quel (c'est du code, pas un trou). */
function fiche(nom, { muter = (h) => h, valeurs = {} } = {}) {
  const v = { ...VALEURS, ...valeurs };
  const modele = fs.readFileSync(MODELE, 'utf8');
  const [corps, script] = [modele.slice(0, modele.indexOf('<script>')), modele.slice(modele.indexOf('<script>'))];
  const rempli = corps.replace(/\{\{(\w+)\}\}/g, (m, k) => v[k] ?? m) + script;
  const f = path.join(dossier, `Produit-99 - Fiche Securite - Dev - ${nom}.html`);
  fs.writeFileSync(f, muter(rempli), 'utf8');
  return f;
}
const avecGabarit = (f, extra = {}) => juger(f, { sansPdf: true, gabarit: MODELE, ...extra });
const echecs = (r) => r.findings.filter((x) => x.statut === 'FAIL').map((x) => x.regle).sort();

// ── Le défaut du 23/11/2026, rejoué sur l'oracle d'avant ─────────────────────────────────────────────────────────
test('TF-2799 rouge — sans --gabarit, la fiche remplie au modèle du client échoue à FS1 FS2 FS4 FS5 FS9 et passe FS3 FS3bis FS8 FS10 FS11 (le relevé du 23/11)', () => {
  const r = juger(fiche('20261205a'), { sansPdf: true });
  assert.deepEqual(echecs(r), ['FS1', 'FS2', 'FS4', 'FS5', 'FS9']);
  for (const regle of ['FS3', 'FS3bis', 'FS8', 'FS10', 'FS11']) assert.equal(statut(r, regle), 'PASS', `${regle} devait passer`);
});

// ── Le sens vert : la même fiche, jugée contre le modèle ─────────────────────────────────────────────────────────
test('TF-2799 vert — avec --gabarit, la même fiche est PASS : FS1 FS2 FS4 FS5 verts, FS9 en SKIP motivé, les règles de fond intactes', () => {
  const r = avecGabarit(fiche('20261205b', { valeurs: { i: 'b' } }));
  assert.equal(r.verdict, 'PASS', `refusée : ${echecs(r).join(',')}`);
  for (const regle of ['FS1', 'FS2', 'FS4', 'FS5', 'FS3', 'FS3bis', 'FS8', 'FS10', 'FS11']) assert.equal(statut(r, regle), 'PASS', `${regle}`);
  assert.equal(statut(r, 'FS9'), 'SKIP');
  assert.ok(r.non_juge.some((n) => /CONTRE le gabarit du client/.test(n)), 'le jugement contre le modèle doit être dit dans non_juge');
});

test('TF-2799 — le modèle est lu par ses sections numérotées, quel que soit leur niveau et leur numérotation (« 1. », « 2) », « 3 · »)', () => {
  const s = sectionsNumerotees('<h2>1 · Alpha</h2><h3>2. Bêta</h3><h4>3) Gamma</h4><h2>Sans numéro</h2><h1>Titre</h1>');
  assert.deepEqual(s.map((x) => [x.n, x.titre]), [[1, 'Alpha'], [2, 'Bêta'], [3, 'Gamma']]);
  assert.equal(sectionsNumerotees(fs.readFileSync(MODELE, 'utf8')).length, 7);
});

// ── Les vrais positifs sont gardés CONTRE le modèle : une fixture rouge par règle ────────────────────────────────
test('TF-2799 rouge FS1 — un trou dans le CORPS reste un trou ; un `{{…}}` hors du script du modèle, dans un script de la fiche, aussi', () => {
  const corps = avecGabarit(fiche('20261205c', { valeurs: { i: 'c', auth: '{{auth}}' } }));
  assert.deepEqual(echecs(corps), ['FS1']);
  const autreScript = avecGabarit(fiche('20261205d', { valeurs: { i: 'd' }, muter: (h) => h.replace('</body>', '<script>var X = "{{inconnu_du_modele}}";</script></body>') }));
  assert.deepEqual(echecs(autreScript), ['FS1']);
});

test('TF-2799 rouge FS2 — une section du modèle perdue est nommée par son titre', () => {
  const r = avecGabarit(fiche('20261205e', { valeurs: { i: 'e' }, muter: (h) => h.replace(/<section>\s*<h3>5\. Secrets<\/h3>[\s\S]*?<\/section>/, '') }));
  assert.deepEqual(echecs(r), ['FS2']);
  assert.match(r.findings.find((f) => f.regle === 'FS2').message, /5 « Secrets »/);
});

test('TF-2799 rouge FS4 — la ligne d\'URL du modèle sans URL est refusée, la ligne « Dev-team » ne la remplace pas', () => {
  const r = avecGabarit(fiche('20261205f', { valeurs: { i: 'f', url_dev: 'à venir' } }));
  assert.deepEqual(echecs(r), ['FS4']);
});

test('TF-2799 rouge FS5 — une colonne d\'intitulés plus large que celle du modèle est refusée', () => {
  const r = avecGabarit(fiche('20261205g', { valeurs: { i: 'g' }, muter: (h) => h.replace('width:32%', 'width:45%') }));
  assert.deepEqual(echecs(r), ['FS5']);
  assert.match(r.findings.find((f) => f.regle === 'FS5').message, /45 % contre 32 %/);
});

test('TF-2799 rouge — les contrôles de FOND restent : FS8 (ligne supprimée), FS10 (valeur vide), FS11 (ligne supprimée)', () => {
  const sansPopulation = avecGabarit(fiche('20261205h', { valeurs: { i: 'h' }, muter: (h) => h.replace(/<tr><td class="k">Population effectivement admise<\/td>.*?<\/tr>\n/, '') }));
  assert.deepEqual(echecs(sansPopulation), ['FS8']);
  const restrictionVide = avecGabarit(fiche('20261205i', { valeurs: { i: 'i', restriction: '' } }));
  assert.deepEqual(echecs(restrictionVide), ['FS10']);
  const sansInvites = avecGabarit(fiche('20261205j', { valeurs: { i: 'j' }, muter: (h) => h.replace(/<tr><td class="k">Comptes externes \/ invités en portée<\/td>.*?<\/tr>\n/, '') }));
  assert.deepEqual(echecs(sansInvites), ['FS11']);
});

// ── Le trigramme vient de la déclaration, jamais d'un code en dur ────────────────────────────────────────────────
test('TF-2799 — FS3 avec trigramme : la référence portant le code du tenant (NH) au lieu du trigramme du projet (PRM) est refusée', () => {
  const nh = fiche('20261205k', { valeurs: { i: 'k', TRI: 'NH' } });
  assert.equal(statut(avecGabarit(nh), 'FS3'), 'PASS', 'sans trigramme déclaré, la forme seule est jugée');
  const r = avecGabarit(nh, { trigramme: 'PRM' });
  assert.deepEqual(echecs(r), ['FS3']);
  assert.match(r.findings.find((f) => f.regle === 'FS3').message, /trigramme/);
  const ok = avecGabarit(fiche('20261205l', { valeurs: { i: 'l' } }), { trigramme: 'PRM' });
  assert.equal(ok.verdict, 'PASS');
});

// ── La déclaration du tenant : `standard_client.fiche` ───────────────────────────────────────────────────────────
function tenantAvecFiche(nom, bloc) {
  const d = path.join(dossier, nom);
  fs.mkdirSync(d, { recursive: true });
  fs.copyFileSync(MODELE, path.join(d, 'modele-fiche.html'));
  fs.copyFileSync(path.join(path.dirname(TENANT), 'DESIGN.md'), path.join(d, 'DESIGN.md'));   // la règle 5 de validate-config lit design_md
  const yaml = fs.readFileSync(TENANT, 'utf8').replace('enforcement:', `${bloc}\nenforcement:`);
  assert.notEqual(yaml, fs.readFileSync(TENANT, 'utf8'), 'le bloc standard_client n\'a pas été inséré');
  const f = path.join(d, 'tenant.yaml');
  fs.writeFileSync(f, yaml, 'utf8');
  return f;
}
const FICHE_DECLAREE = 'standard_client:\n  fiche:\n    gabarit: modele-fiche.html\n    trigramme: PRM';

test('TF-2799 — le schéma du tenant accepte standard_client.fiche seul, refuse un trigramme mal formé et un bloc vide', () => {
  const valider = (f) => node([path.join(RACINE, 'tools', 'validate-config.mjs'), f, '--quiet']);
  assert.equal(valider(tenantAvecFiche('t-ok', FICHE_DECLAREE)).status, 0);
  assert.equal(valider(tenantAvecFiche('t-tri', 'standard_client:\n  fiche:\n    trigramme: prm')).status, 1, 'un trigramme en minuscules doit être refusé');
  assert.equal(valider(tenantAvecFiche('t-vide', 'standard_client: {}')).status, 1, 'un standard_client sans porte ni fiche doit être refusé');
  assert.equal(valider(tenantAvecFiche('t-fiche-vide', 'standard_client:\n  fiche: {}')).status, 1, 'une fiche déclarée sans gabarit ni trigramme doit être refusée');
});

test('TF-2799 — verifier-fiche-client lit la déclaration du tenant : vert (exit 0) sur la fiche du modèle, rouge (exit 1) sur le trigramme du tenant', () => {
  const tenant = tenantAvecFiche('t-juge', FICHE_DECLAREE);
  const ok = node([path.join(RACINE, 'tools', 'verifier-fiche-client.mjs'), fiche('20261205m', { valeurs: { i: 'm' } }), '--tenant', tenant, '--sans-pdf']);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const ko = node([path.join(RACINE, 'tools', 'verifier-fiche-client.mjs'), fiche('20261205n', { valeurs: { i: 'n', TRI: 'NH' } }), '--tenant', tenant, '--sans-pdf']);
  assert.equal(ko.status, 1, ko.stdout);
  assert.match(ko.stdout, /"regle": "FS3"/);
});

test('TF-2799 — sans déclaration, ou avec un gabarit déclaré introuvable, verifier-fiche-client rend 2 et le DIT (jamais un PASS silencieux)', () => {
  const f = fiche('20261205o', { valeurs: { i: 'o' } });
  const sans = node([path.join(RACINE, 'tools', 'verifier-fiche-client.mjs'), f, '--tenant', TENANT, '--sans-pdf']);
  assert.equal(sans.status, 2);
  assert.match(sans.stderr, /aucun standard_client\.fiche déclaré/);
  const introuvable = tenantAvecFiche('t-introuvable', 'standard_client:\n  fiche:\n    gabarit: n-existe-pas.html');
  const r = node([path.join(RACINE, 'tools', 'verifier-fiche-client.mjs'), f, '--tenant', introuvable, '--sans-pdf']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /gabarit de fiche du client introuvable/);
});

// ── build-fiche : le trigramme est un paramètre ─────────────────────────────────────────────────────────────────
function construire(tenant, ...extra) {
  const out = path.join(dossier, `build-${Math.random().toString(36).slice(2)}.html`);
  const r = node([path.join(RACINE, 'tools', 'build-fiche.mjs'), tenant, '--out', out, '--sans-pdf', ...extra]);
  return { r, html: r.status === 0 ? fs.readFileSync(out, 'utf8') : '' };
}

test('TF-2799 — build-fiche : --trigramme prime, puis la déclaration du tenant, puis (repli historique) le code du tenant', () => {
  const sans = construire(TENANT);
  assert.equal(sans.r.status, 0, sans.r.stderr);
  assert.match(sans.html, /\bAC-SEC-DEV-\d{8}[a-z]\b/, 'repli : le code du tenant exemple');
  const option = construire(TENANT, '--trigramme', 'PRM');
  assert.equal(option.r.status, 0, option.r.stderr);
  assert.match(option.html, /\bPRM-SEC-DEV-\d{8}[a-z]\b/);
  assert.doesNotMatch(option.html, /\bAC-SEC-DEV-/, 'le code du tenant ne doit plus figurer');
  const declare = construire(tenantAvecFiche('t-build', FICHE_DECLAREE));
  assert.equal(declare.r.status, 0, declare.r.stderr);
  assert.match(declare.html, /\bPRM-SEC-DEV-\d{8}[a-z]\b/, 'la déclaration du tenant doit fournir le trigramme');
  const priorite = construire(tenantAvecFiche('t-build2', FICHE_DECLAREE), '--trigramme', 'ZZZ');
  assert.match(priorite.html, /\bZZZ-SEC-DEV-/, 'l\'option doit primer sur la déclaration');
});

test('TF-2799 — build-fiche refuse un trigramme mal formé (exit 2), et la fiche construite avec le trigramme passe FS3 déclaré', () => {
  const mauvais = construire(TENANT, '--trigramme', 'prm');
  assert.equal(mauvais.r.status, 2);
  assert.match(mauvais.r.stderr, /Trigramme « prm » refusé/);
  const { html } = construire(TENANT, '--trigramme', 'PRM');
  const f = path.join(dossier, 'Produit-99 - Fiche Securite - Dev - 20991231a.html');
  fs.writeFileSync(f, html.replace(/(PRM-SEC-DEV-)\d{8}[a-z]/g, '$120991231a'), 'utf8');
  const r = juger(f, { sansPdf: true, trigramme: 'PRM' });
  assert.equal(statut(r, 'FS3'), 'PASS');
});
