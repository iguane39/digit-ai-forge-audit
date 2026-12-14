// TF-3214 — les textes rédigés du rapport d'audit restent courts : verifier-rapport juge la longueur des champs rédigés et
// des phrases, d'après un référentiel daté et sourcé (deliverables/templates/limites-redaction.json), jamais d'après le code.
// Relevé du 14/12/2026 : le porteur a refusé les textes d'un rapport que les trois portes déclaraient diffusable (périmètre de
// D00 en 3 817 caractères, constats jusqu'à 1 073 caractères, phrases de 74 mots, notes Design Authority de 874 caractères).
//
// Chaque règle a sa fixture rouge ET sa fixture verte ; les rouges reprennent les mesures du relevé.
// Lancer : node --test tests/oracles/redaction-courte.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chargerLimites, validerLimites, jugerRedaction, valeursDuChamp, compterMots, REFERENTIEL } from '../../tools/redaction-courte.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = path.join(RACINE, 'tests', 'fixtures');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', cwd: RACINE, timeout: 120000, maxBuffer: 1e8 });
const lire = (f) => JSON.parse(fs.readFileSync(path.join(FIXTURES, f), 'utf8'));
const LIMITES = chargerLimites();
const limite = (champ) => LIMITES.champs.find((c) => c.champ === champ).max_caracteres;
/** Un texte d'exactement `n` caractères fait de phrases de 5 mots, pour ne juger que la longueur. */
const texteDe = (n) => 'Le cadrage manque encore ici. '.repeat(Math.ceil(n / 30) + 1).slice(0, n - 1) + '.';
/** Une phrase de `n` mots. */
const phraseDe = (n) => `${Array.from({ length: n }, (_, i) => (i ? 'mot' : 'Mot')).join(' ')}.`;
const echapper = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ── le référentiel : daté, sourcé, les limites de la consigne, ce qui n'est pas jugé déclaré ────────────────────────────
test('TF-3214 — le référentiel est daté, sourcé, porte les limites proposées et déclare son non_juge', () => {
  assert.deepEqual(validerLimites(LIMITES), []);
  assert.match(LIMITES.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(LIMITES.sources.every((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.lu_le)), 'chaque source porte sa date de lecture');
  assert.deepEqual([limite('dimensions[].mesure'), limite('dimensions[].note_da_bullets[]'), limite('constats[].desc'), limite('actions[].desc'), limite('regles[].motif')],
    [200, 230, 330, 290, 270], 'justification, note Design Authority, constat, action, règle');
  assert.equal(LIMITES.mots_par_phrase.max, 30);
  assert.ok(LIMITES.non_juge.some((x) => /Aucun fait neuf quand un texte est raccourci/.test(x)), 'non_juge : aucun fait neuf');
});

test('TF-3214 rouge — un référentiel sans date, sans source, à limite non entière ou sans non_juge est refusé, défaut par défaut', () => {
  const bon = JSON.parse(fs.readFileSync(REFERENTIEL, 'utf8'));
  const cas = {
    'date absente': (r) => { delete r.date; },
    'source sans lu_le': (r) => { delete r.sources[0].lu_le; },
    'limite non entière': (r) => { r.champs[0].max_caracteres = '200'; },
    'source inconnue': (r) => { r.champs[0].sources = ['S9']; },
    'unité inconnue': (r) => { r.champs[0].unite = 'paragraphe'; },
    'mots_par_phrase nul': (r) => { r.mots_par_phrase.max = 0; },
    'non_juge absent': (r) => { delete r.non_juge; },
  };
  for (const [nom, muter] of Object.entries(cas)) {
    const r = structuredClone(bon);
    muter(r);
    assert.ok(validerLimites(r).length >= 1, `non vu : ${nom}`);
  }
});

test('TF-3214 — les limites viennent du référentiel : une autre limite donnée change le verdict, sans toucher au code', () => {
  const data = lire('rapport-data-riche.json');
  assert.equal(jugerRedaction(data, LIMITES).depassements.length, 0);
  const serree = { ...LIMITES, champs: [{ champ: 'constats[].desc', libelle: 'constat', max_caracteres: 10, sources: ['S1'] }] };
  assert.ok(jugerRedaction(data, serree).depassements.length >= 1);
});

// ── la règle : à double sens ─────────────────────────────────────────────────────────────────────────────────────
test('TF-3214 vert — les fixtures du dépôt, un texte à sa limite exacte, des balises non comptées : rien à redire', () => {
  for (const f of ['rapport-data-valid.json', 'rapport-data-riche.json']) {
    const r = jugerRedaction(lire(f), LIMITES);
    assert.deepEqual([r.depassements.length, r.phrasesLongues.length], [0, 0], f);
    assert.ok(r.textes >= 1, `${f} : au moins un texte jugé`);
  }
  const data = lire('rapport-data-riche.json');
  data.constats[0].desc = texteDe(limite('constats[].desc'));
  const d00 = data.dimensions.find((d) => d.id === 'D00');
  d00.note_da_bullets = [`<strong>${texteDe(limite('dimensions[].note_da_bullets[]') - 4)}</strong> <code>x</code>`];
  const r = jugerRedaction(data, LIMITES);
  assert.deepEqual(r.depassements, [], 'à la limite exacte, et sans compter les balises du HTML inline');
  assert.equal(valeursDuChamp(data, 'dimensions[].note_da_bullets[]')[0].chemin, 'dimensions[D00].note_da_bullets[0]');
});

test('TF-3214 rouge — les mesures du relevé : constat de 1 073 caractères, note de 874, phrase de 74 mots, chaque champ nommé', () => {
  const data = lire('rapport-data-riche.json');
  data.constats[0].desc = texteDe(1073);
  data.dimensions.find((d) => d.id === 'D03').note_da_bullets = [texteDe(874)];
  data.dimensions.find((d) => d.id === 'D00').resume = phraseDe(74);
  data.actions[0].desc = texteDe(limite('actions[].desc') + 1);
  const r = jugerRedaction(data, LIMITES);
  const parChemin = Object.fromEntries(r.depassements.map((x) => [x.chemin, x]));
  assert.equal(parChemin[`constats[${data.constats[0].id}].desc`]?.longueur, 1073);
  assert.equal(parChemin['dimensions[D03].note_da_bullets[0]']?.longueur, 874);
  assert.equal(parChemin['actions[0].desc']?.longueur, limite('actions[].desc') + 1, 'un caractère de trop suffit (action sans id : nommée par son rang)');
  assert.deepEqual(r.phrasesLongues.map((x) => [x.chemin, x.mots]), [['dimensions[D00].resume', 74]]);
});

test('TF-3214 — la note en texte (note_da) se juge phrase par phrase, comme elle s\'affiche ; un mot porte une lettre ou un chiffre', () => {
  const data = lire('rapport-data-riche.json');
  const d01 = data.dimensions.find((d) => d.id === 'D01');
  const longue = `A${Array.from({ length: 10 }, () => 'anticonstitutionnellement').join(' ').slice(1)}.`;   // 260 caractères, 10 mots
  d01.note_da = `Première phrase courte. ${longue} Troisième phrase.`;
  const r = jugerRedaction(data, LIMITES);
  assert.deepEqual(r.depassements.map((x) => [x.chemin, x.longueur]), [['dimensions[D01].note_da, phrase 2', 260]]);
  assert.deepEqual(r.phrasesLongues, [], '10 mots : la phrase est longue en caractères, pas en mots');
  d01.note_da = `${texteDe(200)} Deuxième phrase. ${texteDe(200)}`;
  assert.deepEqual(jugerRedaction(data, LIMITES).depassements, [], '400 caractères en phrases courtes : chaque puce tient');
  assert.equal(compterMots('D00 (score 2/5) : le cadrage — manque.'), 6);
});

test('TF-3214 — verifier-rapport bloque (exit 1) sur un texte trop long, nomme champ, longueur, limite et date du référentiel ; vert sur la fixture', () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tf3214-'));
  try {
    const vert = node([path.join(RACINE, 'tools', 'verifier-rapport.mjs'), path.join(FIXTURES, 'rapport-data-riche.json')]);
    assert.equal(vert.status, 0, vert.stderr);
    const data = lire('rapport-data-riche.json');
    data.constats[0].desc = texteDe(1073);
    const f = path.join(dossier, 'trop-long.json');
    fs.writeFileSync(f, JSON.stringify(data), 'utf8');
    const rouge = node([path.join(RACINE, 'tools', 'verifier-rapport.mjs'), f]);
    assert.equal(rouge.status, 1, rouge.stdout);
    assert.match(rouge.stderr, new RegExp(`rédaction courte : 1 texte\\(s\\) au-delà de leur limite \\(constats\\[${echapper(data.constats[0].id)}\\]\\.desc : 1073 caractères pour 330, constat\\)`));
    assert.match(rouge.stderr, new RegExp(`limites du ${LIMITES.date}, deliverables/templates/limites-redaction\\.json \\(TF-3214\\)`));
  } finally { fs.rmSync(dossier, { recursive: true, force: true }); }
});
