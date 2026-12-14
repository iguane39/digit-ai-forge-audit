// TF-3212 — une balise HTML affichée EN CLAIR dans le rapport se refuse, au rendu (verifier-rapport-html) et dans les données
// (verifier-rapport). Relevé du 14/12/2026 : le rapport d'audit d'un produit (indice 20261214a) est sorti avec les trois portes au
// vert et 426 balises visibles, par exemple « <ul><li><strong>Cas d'usage</strong> », dans le périmètre de D00 et les notes pour
// l'autorité de décision ; le contrat d'instruction du produit autorisait le HTML dans des champs que le gabarit échappait.
//
// Chaque règle a sa fixture rouge ET sa fixture verte. La verte porte ce qu'un audit écrit à bon droit : un paramètre
// « --branch <b> » (2 occurrences légitimes dans l'indice b du même rapport), un élément cité comme objet d'un constat
// (« <div> », « <h1> », « <img> », un « <script> » de charge d'attaque), une citation entre accents graves.
//
// Lancer : node --test tests/oracles/balises-en-clair.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { balisesDansTexte, balisesEnClair, texteLu } from '../../tools/balises-en-clair.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TENANT = path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', cwd: RACINE, timeout: 120000, maxBuffer: 1e8 });

// ── le détecteur : à double sens ────────────────────────────────────────────────────────────────────────────────
test('TF-3212 vert — paramètres, éléments cités, charge d\'attaque, citation entre accents graves, comparaisons : 0 balise', () => {
  const sains = [
    'Le script se lance avec --branch <b> sur la branche cible.',
    'La clé usage_version_<période> est recalculée ; le port <p> et l\'adresse <a> sont lus dans <code>.',
    'Les boutons sont des <div> cliquables sans rôle ; la page n\'a pas de <h1> et saute de <h2> à <h4>.',
    'Les <img> n\'ont pas d\'attribut alt ; le champ accepte <script>alert(1)</script> sans échappement ; requête SELECT * FROM <table>.',
    'Le gabarit ferme un `</div>` orphelin et écrit `<ul class="x">` sans fermer.',
    'TLS < 1.2 refusé, délai <200 ms, a<b et b>c.',
    '',
  ];
  for (const t of sains) assert.equal(balisesDansTexte(t).total, 0, `faux positif sur : ${t}`);
});

test('TF-3212 rouge — chaque forme de balisage en clair est vue : fermante, ouvrante à attribut, saut, strong et em nus', () => {
  const cas = {
    'fait réel': "<ul><li><strong>Cas d'usage</strong> : suivre les coûts</li></ul>",
    'fermante p': 'Premier paragraphe.</p>',
    'ouvrante à attribut': 'Personas<ul class="pb-sublist">',
    'lien à attribut': 'voir <a href="https://exemple.invalid">la page</a>',
    'saut br': 'Ligne 1<br>Ligne 2',
    'saut br/': 'Ligne 1<br/>Ligne 2',
    'filet hr': 'Fin<hr>',
    'strong nu': 'Texte <strong>gras sans fermante',
    'em nu': 'Texte <em>accentué',
    'majuscules': 'Texte <STRONG>gras</STRONG>',
  };
  for (const [nom, t] of Object.entries(cas)) assert.ok(balisesDansTexte(t).total >= 1, `non vu : ${nom} — « ${t} »`);
  assert.equal(balisesDansTexte(cas['fait réel']).total, 4, 'fait réel : <strong>, </strong>, </li>, </ul>');
});

test('TF-3212 — le texte lu : citations de code, scripts et styles retirés, entités décodées une fois, total jamais borné', () => {
  assert.equal(texteLu('<p>a &lt;b&gt; &amp;lt;c&amp;gt;</p>').trim(), 'a <b> &lt;c&gt;');
  const html = '<style>p::before{content:"</p>"}</style><script>var s="&lt;/li&gt;";</script>'
    + '<p>Commande <code>&lt;/strong&gt;</code>, <kbd>&lt;br&gt;</kbd>, <pre>&lt;/div&gt;</pre> <samp>&lt;em&gt;</samp></p>';
  assert.equal(balisesEnClair(html).total, 0, 'une citation de code, un script et un style ne s\'affichent pas comme texte courant');
  const fuite = balisesEnClair('<p>' + '&lt;strong&gt;A&lt;/strong&gt; '.repeat(50) + '</p>');
  assert.equal(fuite.total, 100, 'le total est compté en entier');
  assert.ok(fuite.balises.length <= 3 && fuite.exemples.length <= 3, 'les exemples sont bornés, le total ne l\'est pas');
});

// ── les portes, sur un rapport réellement rendu ─────────────────────────────────────────────────────────────────
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tf3212-'));
function donnees(nom, modifier) {
  const src = JSON.parse(fs.readFileSync(path.join(RACINE, 'tests', 'fixtures', 'rapport-data-riche.json'), 'utf8'));
  modifier(src);
  const data = path.join(dossier, `${nom}.json`), out = path.join(dossier, `${nom}.html`);
  fs.writeFileSync(data, JSON.stringify(src), 'utf8');
  const r = node([path.join(RACINE, 'tools', 'build-rapport.mjs'), data, '--tenant', TENANT, '--out', out]);
  assert.equal(r.status, 0, `rendu ${nom} : ${r.stderr}`);
  return { data, out };
}
const dim = (x, id) => x.dimensions.find((y) => y.id === id);
// Le fait du 14/12/2026, rejoué sur les champs qui restent en texte brut depuis le gabarit 1.1.1 : le périmètre de D00 en
// `resume` et la note pour l'autorité de décision en `note_da`, écrits en HTML comme le contrat d'instruction du produit le permettait.
const FAIT = (x) => {
  dim(x, 'D00').resume = "<ul><li><strong>Cas d'usage</strong> : suivre les coûts de licence par équipe.</li><li><strong>Personas</strong> : collaborateur, manager.</li></ul>";
  for (const d of x.dimensions) d.note_da = '<strong>Pourquoi</strong> : le cadrage manque. <em>Action</em> : rédiger le <code>README</code>.';
};
const ECRIT_JUSTE = (x) => {
  delete dim(x, 'D00').resume;
  dim(x, 'D00').perimeter_bullets = ["<strong>Cas d'usage</strong> : suivre les coûts de licence par équipe.", '<strong>Personas</strong> : collaborateur, manager.'];
  for (const d of x.dimensions) d.note_da_bullets = ['<strong>Pourquoi</strong> : le cadrage manque.', '<em>Action</em> : rédiger le <code>README</code>.'];
  x.constats[0].desc = 'Le script se lance avec --branch <b> ; le gabarit ferme un `</div>` orphelin ; les boutons sont des <div> sans rôle.';
};

test('TF-3212 rouge — le fait réel : verifier-rapport-html refuse le rendu qui affiche les balises, en donnant des exemples', () => {
  const { out } = donnees('fait', FAIT);
  const v = node([path.join(RACINE, 'tools', 'verifier-rapport-html.mjs'), out, '--sans-oracles-design']);
  assert.equal(v.status, 1, v.stdout);
  assert.match(v.stderr, /balise\(s\) HTML affichée\(s\) en clair repérée\(s\) dans le rendu \(« <strong> », « <\/strong> », « <\/li> » ; ex\. « /);
  assert.match(v.stderr, /citer la balise entre accents graves \(TF-3212\)/);
});

test('TF-3212 rouge — le fait réel : verifier-rapport refuse les données en nommant chaque champ, avant tout rendu', () => {
  const { data } = donnees('fait-donnees', FAIT);
  const v = node([path.join(RACINE, 'tools', 'verifier-rapport.mjs'), data]);
  assert.equal(v.status, 1, v.stdout);
  assert.match(v.stderr, /dimensions\[D00\]\.resume porte du HTML qui s'afficherait en clair \(« <strong> », « <\/strong> », « <\/li> »\)/);
  assert.match(v.stderr, /dimensions\[D01\]\.note_da porte du HTML qui s'afficherait en clair/);
  assert.match(v.stderr, /… \d+ autre\(s\) champ\(s\)/, 'au-delà de 5 champs, le reste est compté, jamais tu');
});

test('TF-3212 rouge — une balise hors liste blanche dans un champ à HTML inline s\'afficherait en clair : refusée à la source', () => {
  const { data } = donnees('hors-liste', (x) => { dim(x, 'D00').note_da_bullets = ['<div>Bloc</div> : le cadrage manque.']; });
  const v = node([path.join(RACINE, 'tools', 'verifier-rapport.mjs'), data]);
  assert.equal(v.status, 1, v.stdout);
  assert.match(v.stderr, /dimensions\[D00\]\.note_da_bullets\[0\] porte du HTML qui s'afficherait en clair \(« <\/div> »\)/);
});

test('TF-3212 vert — le même contenu écrit juste (puces et note à HTML inline, paramètre, citations) passe les deux portes', () => {
  const { data, out } = donnees('juste', ECRIT_JUSTE);
  const vd = node([path.join(RACINE, 'tools', 'verifier-rapport.mjs'), data]);
  assert.equal(vd.status, 0, vd.stdout + vd.stderr);
  const h = fs.readFileSync(out, 'utf8');
  assert.match(h, /--branch &lt;b&gt;/, 'le paramètre est rendu, échappé, et reste lisible');
  const v = node([path.join(RACINE, 'tools', 'verifier-rapport-html.mjs'), out, '--sans-oracles-design']);
  assert.equal(v.status, 0, v.stdout + v.stderr);
});

test.after(() => fs.rmSync(dossier, { recursive: true, force: true }));
