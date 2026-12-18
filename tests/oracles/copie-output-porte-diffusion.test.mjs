// TF-3271 (RT-174, Produit-82) — build-rapport --copie-output joue verifier-rapport-html AVANT de déposer, et refuse le dépôt
// d'un rendu non diffusable.
//
// Le fait : le 16/12/2026, `build-rapport --copie-output` a déposé le rapport d'indice a dans output/03-audits/ ; verifier-rapport-html
// l'a ensuite jugé non diffusable (F11). Un rapport non diffusable a séjourné dans output/ sous son nom définitif, et le hook de
// renommage du produit refusait de le ranger. Décision du porteur (R-58, « A20 » du 18/12/2026) : jouer la porte avant la copie,
// refuser le dépôt sur un échec, et le dire.
//
// Preuves, à double sens : ROUGE, un rapport-data dont le rendu porte du texte corrompu (fixture de TF-2797) est rendu dans
// l'espace d'audit, la porte le refuse, le dépôt est refusé (sortie 1), le message dit pourquoi et RIEN n'est copié dans output/ ;
// VERT, le même appel sur un rapport-data sain dépose les trois fichiers et dit que la porte a été jouée ; un indice précédent
// déjà déposé n'est pas rangé sous old/ quand le dépôt est refusé.
//
// Lancer : node --test tests/oracles/copie-output-porte-diffusion.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TENANT = path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml');
const BUILD = path.join(RACINE, 'tools', 'build-rapport.mjs');
const VERIFIER_HTML = path.join(RACINE, 'tools', 'verifier-rapport-html.mjs');
const SAIN = path.join(RACINE, 'tests', 'fixtures', 'rapport-data-valid.json');
const CORROMPU = path.join(RACINE, 'tests', 'fixtures', 'rapport-data-texte-corrompu.json');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 240000, maxBuffer: 1e8 });
const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'copie-output-porte-'));
let n = 0;
const FAMILLE = "Produit-84 - Audit - Rapport d'audit - ";
const nom = (ref, suffixe = '.html') => `${FAMILLE}${ref}${suffixe}`;
const TROIS = ['.html', '.remediation-actions.yaml', '.controles-evalues.json'];
const lister = (d) => (fs.existsSync(d) ? fs.readdirSync(d).sort() : []);
function espaces() {
  const base = path.join(racine, `cas-${++n}`);
  const espace = path.join(base, 'forge', 'audit', '20261104', 'output');
  const output = path.join(base, 'produit', 'output', '05-audits');
  fs.mkdirSync(espace, { recursive: true });
  return { espace, output };
}
const rendre = (data, espace, ref, ...opts) => node([BUILD, data, '--tenant', TENANT, '--out', path.join(espace, nom(ref)), ...opts]);
const sortie = (r) => `${r.stdout}${r.stderr}`;

test('TF-3271 — ROUGE : un rendu que verifier-rapport-html refuse n\'est PAS déposé (sortie 1), le message le dit, output/ reste vide', () => {
  const { espace, output } = espaces();
  const r = rendre(CORROMPU, espace, '20261104a', '--copie-output', output);
  assert.equal(r.status, 1, sortie(r));
  assert.match(r.stderr, /rendu NON diffusable/, 'le refus de la porte n\'est pas relayé');
  assert.match(r.stderr, /texte corrompu/, 'la raison de la porte n\'est pas relayée');
  assert.match(r.stderr, /dépôt refusé : le rendu n'est pas diffusable.*rien n'a été copié dans/, sortie(r));
  assert.deepEqual(lister(output), [], 'un fichier a été déposé malgré le refus de la porte');
  // le rendu reste dans l'espace d'audit, où il se lit et se corrige : seul le dépôt est refusé
  assert.ok(fs.existsSync(path.join(espace, nom('20261104a'))), 'le rendu a disparu de l\'espace d\'audit');
});

test('TF-3271 — le même rendu, sans --copie-output, reste produit : la porte ne bloque que le dépôt', () => {
  const { espace } = espaces();
  const r = rendre(CORROMPU, espace, '20261104a');
  assert.equal(r.status, 0, sortie(r));
  assert.deepEqual(lister(espace), TROIS.map((s) => nom('20261104a', s)).sort());
  assert.equal(node([VERIFIER_HTML, path.join(espace, nom('20261104a')), '--sans-oracles-design']).status, 1, 'précondition : la porte refuse bien ce rendu');
});

test('TF-3271 — VERT : un rendu diffusable est déposé après que la porte a été jouée, et la sortie le dit', () => {
  const { espace, output } = espaces();
  const r = rendre(SAIN, espace, '20261104a', '--copie-output', output);
  assert.equal(r.status, 0, sortie(r));
  assert.match(r.stdout, /porte de diffusion jouée avant le dépôt.*rendu diffusable/s, sortie(r));
  assert.deepEqual(lister(output), TROIS.map((s) => nom('20261104a', s)).sort());
  // l'ordre : la porte est dite AVANT le dépôt
  assert.ok(r.stdout.indexOf('porte de diffusion') < r.stdout.indexOf('copie output :'), 'la porte doit précéder le dépôt dans la sortie');
});

test('TF-3271 — un dépôt refusé par la porte ne range rien : l\'indice précédent reste en place, sans old/', () => {
  const { espace, output } = espaces();
  fs.mkdirSync(output, { recursive: true });
  for (const s of TROIS) fs.writeFileSync(path.join(output, nom('20261103a', s)), `ancien ${s}`);
  const avant = lister(output);
  const r = rendre(CORROMPU, espace, '20261104a', '--copie-output', output);
  assert.equal(r.status, 1, sortie(r));
  assert.deepEqual(lister(output), avant, 'le dossier de dépôt a changé malgré le refus');
  assert.ok(!fs.existsSync(path.join(output, 'old')));
});
