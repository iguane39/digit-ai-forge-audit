// TF-2797 (récidive de TF-2604) — le texte corrompu par un mauvais encodage se REFUSE dans les vérificateurs de rapport.
// Relevé du 23/11/2026 : un rapport est parti avec 6 273 séquences UTF-8 relues en Windows-1252 (2 696 dans rapport-data.json) ;
// verifier-rapport rendait exit 0, verifier-rapport-html ne voyait aucune erreur d'encodage, la porte du client rendait CONFORME.
// Cause : `Get-Content` sans `-Encoding` puis `Set-Content`, sous Windows PowerShell 5.1.
//
// Les motifs sont ceux que le registre cite : l'octet de tête UTF-8 (« Ã », « â ») relu avec son octet de continuation
// (0x80 à 0xBF), et U+FFFD. Chaque règle a sa fixture rouge ET sa fixture verte : la fixture verte porte les accents, les
// guillemets français et les capitales accentuées suivies d'une ponctuation, qui ne doivent JAMAIS être refusés.
//
// Lancer : node --test tests/oracles/texte-corrompu.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { sequencesCorrompues, cheminsCorrompus } from '../../tools/texte-corrompu.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = path.join(RACINE, 'tests', 'fixtures');
const TENANT = path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000, maxBuffer: 1e8 });
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tf2797-'));
/** Le trajet fautif : les octets UTF-8 d'un texte relus en Windows-1252. */
const relu1252 = (s) => new TextDecoder('windows-1252').decode(Buffer.from(s, 'utf8'));
const U = (...codes) => String.fromCharCode(...codes);

// ── le détecteur : à double sens ────────────────────────────────────────────────────────────────────────────────
test('TF-2797 vert — du français accentué, des guillemets français, des capitales accentuées avant une ponctuation : 0 séquence', () => {
  const sains = [
    'Les équipes logistiques déploient à l’écran : coût à vérifier, où l’être est « déjà là ».',
    'CAFÉ” et SOCIÉTÉ… et RÉSUMÉ» : une capitale accentuée avant une ponctuation reste un texte juste.',
    'Çà et là — Œuvre, cœur, ça, ÀÉÈÊÔ, naïve, Ünïcode, façade, français, garçon.',
    'ASCII only, 100 % — « rien à dire ».',
    '',
  ];
  for (const t of sains) assert.equal(sequencesCorrompues(t).total, 0, `faux positif sur : ${t}`);
});

test('TF-2797 rouge — chaque motif cité au registre est refusé : tête relue + continuation (é, apostrophe courbe, guillemets), U+FFFD', () => {
  const cas = {
    'é relu': relu1252('équipe'),
    'à relu': relu1252('à'),
    'apostrophe courbe relue': relu1252('l’écran'),
    'tiret cadratin relu': relu1252('a — b'),
    'guillemets français relus': relu1252('« texte »'),
    'degré relu': relu1252('25 °C'),
    'point de suspension relu': relu1252('suite…'),
    'U+FFFD': 'caract' + U(0xfffd) + 're',
    'Ã + U+00A9 (motif cité)': U(0xc3, 0xa9),
    'â + € (motif cité)': U(0xe2, 0x20ac),
    'Ã + NBSP': U(0xc3, 0xa0),
  };
  for (const [nom, t] of Object.entries(cas)) assert.ok(sequencesCorrompues(t).total >= 1, `non vu : ${nom} — « ${t} »`);
});

test('TF-2797 — le total est dit à côté des exemples, jamais borné en silence ; les chemins nomment les champs touchés', () => {
  const t = relu1252('équipe à l’écran ; ').repeat(40);
  const s = sequencesCorrompues(t);
  assert.ok(s.total > 100, `total ${s.total}`);
  assert.ok(s.exemples.length <= 3);
  const c = cheminsCorrompus({ a: { b: [relu1252('é'), 'sain'] }, c: relu1252('à') }, { max: 1 });
  assert.equal(c.chemins.length, 1);
  assert.equal(c.chemins[0].chemin, 'a.b[0]');
  assert.equal(c.nbChaines, 2);
});

// ── verifier-rapport (données) ──────────────────────────────────────────────────────────────────────────────────
test('TF-2797 vert — rapport-data valide (accents, apostrophes courbes) : verifier-rapport exit 0', () => {
  const r = node([path.join(RACINE, 'tools', 'verifier-rapport.mjs'), path.join(FIXTURES, 'rapport-data-valid.json')]);
  assert.equal(r.status, 0, r.stderr);
});

test('TF-2797 rouge — rapport-data passé par Get-Content puis Set-Content (fixture) : verifier-rapport exit 1, champs nommés', () => {
  const r = node([path.join(RACINE, 'tools', 'verifier-rapport.mjs'), path.join(FIXTURES, 'rapport-data-texte-corrompu.json')]);
  assert.equal(r.status, 1, `accepté : ${r.stdout}${r.stderr}`);
  assert.match(r.stderr, /séquence\(s\) de texte corrompu/);
  assert.match(r.stderr, /Windows-1252/);
  assert.match(r.stderr, /U\+FFFD/);
  assert.match(r.stderr, /constats\[0\]\.titre/);
  assert.match(r.stderr, /syntheses\.fonctionnelle/);
});

test('TF-2797 rouge — la même corruption écrite en échappements JSON (\\u00c3\\u00a9) est refusée aussi : on juge les données décodées', () => {
  const data = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'rapport-data-valid.json'), 'utf8'));
  data.syntheses.audit = relu1252('Audit conduit à l’écran.');
  const f = path.join(dossier, 'echappe.json');
  fs.writeFileSync(f, JSON.stringify(data, null, 2).replace(/[\u0080-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')), 'utf8');
  assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /[\u0080-￿]/, 'la fixture doit être en ASCII pur');
  const r = node([path.join(RACINE, 'tools', 'verifier-rapport.mjs'), f]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /syntheses\.audit/);
});

// ── verifier-rapport-html (rendu) ───────────────────────────────────────────────────────────────────────────────
const rendre = (nom, fixture) => {
  const html = path.join(dossier, `${nom}.html`);
  const r = node([path.join(RACINE, 'tools', 'build-rapport.mjs'), path.join(FIXTURES, fixture), '--tenant', TENANT, '--out', html]);
  assert.equal(r.status, 0, r.stderr);
  return html;
};

test('TF-2797 vert — un rendu sain (accents, apostrophes) passe la porte de rendu sans erreur d\'encodage', () => {
  const html = rendre('sain', 'rapport-data-valid.json');
  assert.equal(sequencesCorrompues(fs.readFileSync(html, 'utf8')).total, 0);
  const r = node([path.join(RACINE, 'tools', 'verifier-rapport-html.mjs'), html, '--sans-oracles-design']);
  assert.equal(r.status, 0, r.stderr);
});

test('TF-2797 rouge — le rendu d\'un rapport-data corrompu est refusé par verifier-rapport-html, avec le nombre de séquences', () => {
  const html = rendre('corrompu', 'rapport-data-texte-corrompu.json');
  const r = node([path.join(RACINE, 'tools', 'verifier-rapport-html.mjs'), html, '--sans-oracles-design']);
  assert.equal(r.status, 1, `accepté : ${r.stdout}`);
  assert.match(r.stderr, /séquence\(s\) de texte corrompu dans le rendu/);
});

test('TF-2797 rouge — un rendu sain relu puis réécrit par le trajet fautif est refusé (le défaut du 23/11 sur le HTML lui-même)', () => {
  const sain = fs.readFileSync(rendre('sain2', 'rapport-data-valid.json'), 'utf8');
  const abime = path.join(dossier, 'abime.html');
  fs.writeFileSync(abime, relu1252(sain), 'utf8');
  const r = node([path.join(RACINE, 'tools', 'verifier-rapport-html.mjs'), abime, '--sans-oracles-design']);
  assert.equal(r.status, 1, `accepté : ${r.stdout}`);
  assert.match(r.stderr, /texte corrompu/);
});

// ── le kit : son vérificateur autonome refuse aussi ─────────────────────────────────────────────────────────────
test('TF-2797 — le vérificateur du kit (autonome, sans dépendance) refuse la fixture corrompue et accepte la valide', () => {
  const sortie = path.join(dossier, 'kit');
  const k = node([path.join(RACINE, 'tools', 'build-kit.mjs'), TENANT, '--kind', 'compliance', '--out', sortie]);
  assert.equal(k.status, 0, k.stderr);
  const zip = fs.readdirSync(sortie).find((f) => f.endsWith('.zip'));
  assert.ok(zip, 'aucun zip de kit produit');
  const verifieur = lireZip(fs.readFileSync(path.join(sortie, zip))).find((e) => e.name === 'verifier-rapport-standalone.mjs');
  assert.ok(verifieur, 'le kit ne porte pas verifier-rapport-standalone.mjs');
  const fichier = path.join(dossier, 'verifier-rapport-standalone.mjs');
  fs.writeFileSync(fichier, verifieur.data);
  const vert = node([fichier, path.join(FIXTURES, 'rapport-data-valid.json')]);
  assert.equal(vert.status, 0, vert.stderr);
  const rouge = node([fichier, path.join(FIXTURES, 'rapport-data-texte-corrompu.json')]);
  assert.equal(rouge.status, 1, `accepté : ${rouge.stdout}`);
  assert.match(rouge.stderr, /séquence\(s\) de texte corrompu/);
});

/** Lecteur ZIP minimal (format de tools/ziplib.mjs), même contrat que tests/oracles/kits-embarques-a-jour.test.mjs. */
function lireZip(buf) {
  const out = [];
  let o = 0;
  while (o + 4 <= buf.length && buf.readUInt32LE(o) === 0x04034b50) {
    const method = buf.readUInt16LE(o + 8);
    const compSize = buf.readUInt32LE(o + 18);
    const nameLen = buf.readUInt16LE(o + 26);
    const extraLen = buf.readUInt16LE(o + 28);
    const name = buf.toString('utf8', o + 30, o + 30 + nameLen);
    const dataStart = o + 30 + nameLen + extraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    out.push({ name: name.split('/').slice(1).join('/'), data: method === 8 ? inflateRawSync(raw) : Buffer.from(raw) });
    o = dataStart + compSize;
  }
  return out;
}
