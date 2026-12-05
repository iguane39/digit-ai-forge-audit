// TF-3019 (re-audit 20261201a, constat « verifier-rapport ne vérifie pas les preuves fichier:ligne ») — avec `--depot <racine du
// dépôt audité>`, chaque preuve « chemin:ligne » d'une dimension ou d'un constat doit désigner un fichier du dépôt et une ligne qu'il
// contient. Relevé : des preuves fausses sont parties au 10/11/2026 dans un rapport que toutes les portes déclaraient diffusable (le
// contrôle 4 exige qu'un constat porte une preuve, jamais que la preuve existe). Sans `--depot`, le contrôle le DIT (NON JUGÉ).
//
// Lancer : node --test tests/oracles/verifier-rapport-preuves.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUTIL = path.join(RACINE, 'tools', 'verifier-rapport.mjs');
const VALIDE = path.join(RACINE, 'tests', 'fixtures', 'rapport-data-valid.json');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 60000 });
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tf3019-preuves-'));

const references = () => {
  const data = JSON.parse(fs.readFileSync(VALIDE, 'utf8'));
  const refs = [...(data.dimensions ?? []), ...(data.constats ?? [])].flatMap((x) => x.preuves ?? []).map((p) => (typeof p === 'string' ? p : p.ref));
  return refs.filter((r) => /:\d+/.test(r));
};
/** Un dépôt audité jetable : chaque fichier que la fixture cite, de `lignes` lignes (sans argument : le strict nécessaire + 5). */
function depot(nom, lignes) {
  const d = path.join(dossier, nom);
  const refs = references().map((r) => /^(.+?):(\d+)/.exec(r));
  const n = lignes ?? Math.max(...refs.map((m) => Number(m[2]))) + 5;
  for (const m of refs) {
    fs.mkdirSync(path.dirname(path.join(d, m[1])), { recursive: true });
    fs.writeFileSync(path.join(d, m[1]), Array.from({ length: n }, (_, i) => `ligne ${i + 1}`).join('\n') + '\n', 'utf8');
  }
  return d;
}

test('TF-3019 vert — toutes les preuves fichier:ligne de la fixture désignent une ligne du dépôt : diffusable, aucun NON JUGÉ', () => {
  const r = node([OUTIL, VALIDE, '--depot', depot('complet')]);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /NON JUGÉ/);
});

test('TF-3019 rouge — une ligne au-delà de la fin du fichier (preuve fausse) est REFUSÉE, avec la preuve et la taille du fichier', () => {
  const r = node([OUTIL, VALIDE, '--depot', depot('court', 12)]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /preuve\(s\) « fichier:ligne » sur \d+ ne désignent rien dans le dépôt audité/);
  assert.match(r.stderr, /au-delà de la fin du fichier \(12 ligne\(s\)\)/);
});

test('TF-3019 rouge — un fichier absent du dépôt est REFUSÉ et nommé', () => {
  const d = path.join(dossier, 'vide');
  fs.mkdirSync(d, { recursive: true });
  const r = node([OUTIL, VALIDE, '--depot', d]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /« [^»]*:\d+ » — fichier introuvable/);
});

test('TF-3019 rouge — une preuve qui sort du dépôt (../) est REFUSÉE, jamais lue', () => {
  const data = JSON.parse(fs.readFileSync(VALIDE, 'utf8'));
  data.constats[0].preuves = ['../../etc/passwd:1'];
  const f = path.join(dossier, 'sortie.json');
  fs.writeFileSync(f, JSON.stringify(data), 'utf8');
  const r = node([OUTIL, f, '--depot', depot('sortie', 99)]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /sort du dépôt audité/);
});

test('TF-3019 — sans --depot le contrôle n\'a rien à juger et le DIT (NON JUGÉ, nombre de preuves), sans changer le verdict', () => {
  const r = node([OUTIL, VALIDE]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, new RegExp(`NON JUGÉ: ${references().length} preuve\\(s\\) « fichier:ligne » non vérifiée\\(s\\)`));
});

test('TF-3019 — une preuve qui n\'est pas de forme fichier:ligne (URL, texte libre) n\'est ni comptée ni refusée', () => {
  const data = JSON.parse(fs.readFileSync(VALIDE, 'utf8'));
  data.constats[0].preuves = ['https://exemple.test/doc:8080', 'capture d\'écran du portail', { type: 'scan', ref: 'rapport-scan.pdf' }];
  const f = path.join(dossier, 'libres.json');
  fs.writeFileSync(f, JSON.stringify(data), 'utf8');
  const r = node([OUTIL, f, '--depot', depot('libres', 99)]);
  assert.equal(r.status, 0, r.stderr);
});

test('TF-3019 — --depot sans valeur est une erreur d\'usage (2), jamais le dossier d\'une autre option', () => {
  const r = node([OUTIL, VALIDE, '--depot']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Option --depot/);
});
