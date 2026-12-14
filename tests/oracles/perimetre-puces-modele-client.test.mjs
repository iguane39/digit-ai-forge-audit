// TF-3213 — le rapport POC-to-Prod rend le périmètre et la note Design Authority au format du modèle client (14/12/2026) :
// `perimeter_bullets` en puces et sous-puces, HTML inline filtré (strong, em, b, i, code, br, sous-liste pb-sublist) dans
// `perimeter_bullets` et `note_da_bullets`, toute autre balise échappée. Correctif écrit par le produit (lot Produit-92
// 20261214b, 4 cas), relu puis repris par la forge : une entité écrite reste du texte, le manifeste d'écarts ne dit plus
// « non rédigé » d'un périmètre en puces, la porte de rendu accepte une première puce en em ou code, la porte de données
// refuse une puce vide et une balise déséquilibrée. Les portes « balises en clair » vivent dans balises-en-clair.test.mjs.
// Lancer : node --test tests/oracles/perimetre-puces-modele-client.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { htmlInlineModele } from '../../tools/rapport-poc-to-prod.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', cwd: RACINE, timeout: 120000, maxBuffer: 1e8 });

test('htmlInlineModele garde les balises du modèle et échappe les autres', () => {
  assert.equal(htmlInlineModele('<strong>A &amp; B</strong> : <code>x.ts</code>'), '<strong>A &amp; B</strong> : <code>x.ts</code>');
  assert.equal(htmlInlineModele('<ul class="pb-sublist"><li>un</li></ul>'), '<ul class="pb-sublist"><li>un</li></ul>');
  assert.equal(htmlInlineModele('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(htmlInlineModele('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(htmlInlineModele('<strong onclick="x">y'), '&lt;strong onclick=&quot;x&quot;&gt;y');
  assert.equal(htmlInlineModele('clé usage_version_<période> & co'), 'clé usage_version_&lt;période&gt; &amp; co');
  assert.equal(htmlInlineModele('<STRONG>A</STRONG><br/>B<Ul><LI>c</LI></uL>'), '<strong>A</strong><br>B<ul class="pb-sublist"><li>c</li></ul>');
});

test('htmlInlineModele — une entité écrite reste du texte : « &lt;code&gt; » ne devient jamais une balise', () => {
  // Rouge de la première version (dé-échappement après coup) : elle rendait « la balise <code> est citée », une vraie balise.
  assert.equal(htmlInlineModele('la balise &lt;code&gt; est citée'), 'la balise &lt;code&gt; est citée');
  assert.equal(htmlInlineModele('&lt;/strong&gt; seule'), '&lt;/strong&gt; seule');
});

function rendre(nom, modifier) {
  const src = JSON.parse(fs.readFileSync(path.join(RACINE, 'tests', 'fixtures', 'rapport-data-riche.json'), 'utf8'));
  modifier(src);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'perim-'));
  const data = path.join(d, `${nom}.json`), out = path.join(d, `${nom}.html`);
  fs.writeFileSync(data, JSON.stringify(src), 'utf8');
  const r = node([path.join(RACINE, 'tools', 'build-rapport.mjs'), data, '--tenant', path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml'), '--out', out]);
  return { d, data, out, r };
}
const D00 = (x) => x.dimensions.find((y) => y.id === 'D00');
const manifeste = (h) => (h.match(/<footer class="ecarts">([\s\S]*?)<\/footer>/) ?? [])[1] ?? '';

test('VERT — perimeter_bullets rendu en puces et sous-puces, note DA en gras, manifeste juste, portes de données et de rendu PASS', () => {
  const { d, data, out, r } = rendre('vert', (x) => {
    delete D00(x).resume;
    D00(x).perimeter_bullets = ['<strong>Finalité &amp; valeur</strong> : suivre les coûts.', '<strong>Personas</strong> : trois rôles.<ul class="pb-sublist"><li>Collaborateur</li><li>Manager</li></ul>'];
    D00(x).note_da_bullets = ['<strong>Pourquoi</strong> : cadrage absent.'];
  });
  try {
    assert.equal(r.status, 0, r.stderr);
    const h = fs.readFileSync(out, 'utf8');
    assert.match(h, /<ul class="pb-bullets"><li><strong>Finalité &amp; valeur<\/strong>/);
    assert.match(h, /<ul class="pb-sublist"><li>Collaborateur<\/li>/);
    assert.doesNotMatch(h, /&lt;\/strong&gt;/);
    // Rouge de la première version : le manifeste disait « Périmètre de D00 non rédigé » d'un périmètre rendu en puces.
    assert.doesNotMatch(manifeste(h), /non rédigé/, 'le manifeste ne déclare pas absent un périmètre rendu en puces');
    const vd = node([path.join(RACINE, 'tools', 'verifier-rapport.mjs'), data]);
    assert.equal(vd.status, 0, vd.stdout + vd.stderr);
    const v = node([path.join(RACINE, 'tools', 'verifier-rapport-html.mjs'), out]);
    assert.equal(v.status, 0, v.stdout + v.stderr);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('VERT — une première puce ouverte sur em ou code est un périmètre rédigé pour la porte de rendu', () => {
  // Rouge de la première version : seul « <strong> » était admis en tête de puce, et la porte rendait « périmètre D00 non rédigé ».
  for (const tete of ['<em>Finalité</em> : suivre les coûts.', '<code>api/</code> : trois routes exposées.']) {
    const { d, out, r } = rendre('tete', (x) => { delete D00(x).resume; D00(x).perimeter_bullets = [tete]; });
    try {
      assert.equal(r.status, 0, r.stderr);
      const v = node([path.join(RACINE, 'tools', 'verifier-rapport-html.mjs'), out, '--sans-oracles-design']);
      assert.equal(v.status, 0, `${tete} : ${v.stderr}`);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  }
});

test('ROUGE — verifier-rapport refuse une puce vide en guise de périmètre, et des balises déséquilibrées dans les champs à HTML', () => {
  const cas = [
    ['puce vide', (x) => { delete D00(x).resume; D00(x).perimeter_bullets = ['']; }, /périmètre D00 non rédigé/],
    ['ouvrante jamais fermée', (x) => { D00(x).note_da_bullets = ['<strong>Pourquoi : cadrage absent.']; }, /dimensions\[D00\]\.note_da_bullets\[0\] a des balises déséquilibrées \(balise strong jamais fermée\)/],
    ['fermante croisée', (x) => { D00(x).perimeter_bullets = ['<strong>A <em>b</strong></em>']; }, /dimensions\[D00\]\.perimeter_bullets\[0\] a des balises déséquilibrées \(fermante strong/],
    ['élément de liste hors sous-liste', (x) => { D00(x).perimeter_bullets = ['Personas : <li>Manager</li>']; }, /a des balises déséquilibrées \(élément de liste hors de la sous-liste pb-sublist\)/],
  ];
  for (const [nom, modifier, attendu] of cas) {
    const { d, data } = rendre('rouge', modifier);
    try {
      const v = node([path.join(RACINE, 'tools', 'verifier-rapport.mjs'), data]);
      assert.equal(v.status, 1, `${nom} : ${v.stdout}`);
      assert.match(v.stderr, attendu, nom);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  }
});
