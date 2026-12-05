// TF-2798 / TF-3021 — l'anneau de focus du thème d'un tenant tient 3:1 sur chaque fond, à la construction du thème.
// Relevé du 23/11, du 26/11 et du 01/12/2026 : le rapport d'un tenant à accent sombre sur bandeau sombre rendait un anneau à
// 1,97:1 (oracle-tokens T8), `verifier-rapport-html` le refusait, et les données de l'audit ne pouvaient pas le corriger.
//
// Deux familles de preuves :
//   · pures (CI-sûres) : `choisirFocus` rend l'accent quand il tient, une teinte voisine quand il ne tient pas, et dit
//     « impossible » quand aucune couleur ne tient ;
//   · exécutées (si forge-design est sur le poste) : le tenant FICTIF à accent sombre sur bandeau sombre rend un rapport
//     que la porte de rendu ACCEPTE ; le même rapport avec l'ancien jeton (`var(--accent)` seul) est REFUSÉ pour T8 —
//     c'est la fixture rouge, jouée sur le gabarit d'avant.
//
// Lancer : node --test tests/oracles/rapport-theme-focus.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { choisirFocus, contraste, hexVersRgb } from '../../tools/focus-contraste.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXEMPLE = path.join(RACINE, 'config', 'tenants', 'exemple');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 240000, maxBuffer: 1e8 });
const DESIGN = process.env.FORGE_DESIGN_ROOT ?? path.resolve(RACINE, '..', 'digit-ai-forge-design');
const designLa = fs.existsSync(path.join(DESIGN, 'oracles', 'run-oracles-design.mjs'));
const sautSansDesign = designLa ? false : 'forge-design absente de ce poste (FORGE_DESIGN_ROOT ou ../digit-ai-forge-design) — contrôle exécuté non jouable ici';
const r = (v) => hexVersRgb(v);

test('TF-2798 — un accent qui tient 3:1 sur tous les fonds reste le jeton de focus, tel quel', () => {
  const f = choisirFocus('#0B3C6E', { '--bg': '#F5F6FA', '--panel': '#FFFFFF', '--brand-bg': '#F2F2F2' });
  assert.equal(f.couleur, '#0B3C6E');
  assert.equal(f.ajuste, false);
});

test('TF-2798 — accent sombre sur bandeau sombre : la précondition est ROUGE (moins de 3:1), le jeton choisi tient 3:1 partout', () => {
  const fonds = { '--bg': '#F5F6FA', '--panel': '#FFFFFF', '--brand-bg': '#1A1A1A' };
  assert.ok(contraste(r('#0B3C6E'), r(fonds['--brand-bg'])) < 3, 'la fixture doit être rouge contre l\'ancien jeton');
  const f = choisirFocus('#0B3C6E', fonds);
  assert.equal(f.ajuste, true);
  assert.equal(f.impossible, false);
  for (const [nom, fond] of Object.entries(fonds))
    assert.ok(contraste(r(f.couleur), r(fond)) >= 3, `${f.couleur} sur ${nom} (${fond}) : ${contraste(r(f.couleur), r(fond)).toFixed(2)}:1`);
});

test('TF-2798 — accent clair sur fond clair : le jeton s\'assombrit (l\'autre sens du déplacement)', () => {
  const fonds = { '--bg': '#FFFFFF', '--panel': '#FFFFFF', '--brand-bg': '#FFFFFF' };
  const f = choisirFocus('#BFD7F2', fonds);
  assert.equal(f.ajuste, true);
  assert.ok(contraste(r(f.couleur), r('#FFFFFF')) >= 3);
});

test('TF-2798 — fonds sans solution (noir, gris moyen, blanc) : le calcul le DIT, il ne se déclare pas conforme', () => {
  const f = choisirFocus('#0B3C6E', { '--bg': '#808080', '--panel': '#FFFFFF', '--brand-bg': '#000000' });
  assert.equal(f.impossible, true);
  assert.ok(f.plusPetitRapport < 3, `meilleur rapport atteint : ${f.plusPetitRapport}`);
});

test('TF-2798 — une valeur non hexadécimale n\'est jamais comptée verte : elle sort en non jugé', () => {
  const f = choisirFocus('#0B3C6E', { '--bg': '#F5F6FA', '--brand-bg': 'var(--marque)' });
  assert.equal(f.nonJuges.length, 1);
  assert.match(f.nonJuges[0], /--brand-bg/);
  const g = choisirFocus('var(--accent-client)', { '--bg': '#FFFFFF' });
  assert.equal(g.ajuste, false);
  assert.match(g.nonJuges[0], /accent/);
});

// ── exécuté : le rapport du tenant fictif passe la porte de rendu, l'ancien jeton la fait échouer ─────────────
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tf2798-'));
function rapportDuTenantSombre() {
  const tenant = path.join(dossier, 'tenant.yaml');
  const yaml = fs.readFileSync(path.join(EXEMPLE, 'tenant.yaml'), 'utf8')
    .replace('accent: "#3B5BDB"', 'accent: "#0B3C6E"').replace('brand-bg: "#1A1A2E"', 'brand-bg: "#1A1A1A"');
  assert.match(yaml, /accent: "#0B3C6E"/);
  fs.writeFileSync(tenant, yaml, 'utf8');
  fs.copyFileSync(path.join(EXEMPLE, 'DESIGN.md'), path.join(dossier, 'DESIGN.md'));
  const html = path.join(dossier, 'rapport.html');
  const b = node([path.join(RACINE, 'tools', 'build-rapport.mjs'), path.join(RACINE, 'tests', 'fixtures', 'rapport-data-valid.json'), '--tenant', tenant, '--out', html]);
  assert.equal(b.status, 0, b.stderr);
  return html;
}

test('TF-2798 — le thème construit porte --focus et le gabarit le consomme, avant le repli sur l\'accent', () => {
  const html = fs.readFileSync(rapportDuTenantSombre(), 'utf8');
  const focus = /--focus:(#[0-9a-f]{6});/i.exec(html)?.[1];
  assert.ok(focus, 'aucun --focus littéral dans le :root du rapport');
  assert.notEqual(focus.toUpperCase(), '#0B3C6E', 'le jeton de focus est resté l\'accent sombre');
  assert.match(html, /--focus-anneau:2px solid var\(--focus,var\(--accent\)\);/);
  // le bloc sombre porte son propre jeton, mesuré sur les fonds sombres du même bloc
  const sombre = /:root\[data-theme="dark"\]\{([^}]*)\}/.exec(html)?.[1] ?? '';
  const val = (k) => new RegExp(`${k}:(#[0-9a-f]{6});`, 'i').exec(sombre)?.[1];
  assert.ok(val('--focus'), 'le bloc sombre ne porte pas --focus');
  for (const k of ['--bg', '--panel', '--brand-bg'])
    assert.ok(contraste(r(val('--focus')), r(val(k))) >= 3, `thème sombre : ${val('--focus')} sur ${k} (${val(k)}) sous 3:1`);
});

test('TF-2798 exécuté — le rapport du tenant fictif à accent sombre sur bandeau sombre passe la porte de rendu', { skip: sautSansDesign }, () => {
  const v = node([path.join(RACINE, 'tools', 'verifier-rapport-html.mjs'), rapportDuTenantSombre(), '--design-root', DESIGN]);
  assert.equal(v.status, 0, v.stderr);
  assert.match(v.stdout, /oracles de design PASS/);
});

test('TF-2798 exécuté (fixture rouge) — le même rapport avec l\'ancien jeton (--accent seul) est REFUSÉ pour T8', { skip: sautSansDesign }, () => {
  const html = fs.readFileSync(rapportDuTenantSombre(), 'utf8');
  const ancien = path.join(dossier, 'rapport-ancien-jeton.html');
  const modifie = html.replace('--focus-anneau:2px solid var(--focus,var(--accent));', '--focus-anneau:2px solid var(--accent);');
  assert.notEqual(modifie, html, 'le remplacement n\'a rien changé : la fixture rouge n\'est pas construite');
  fs.writeFileSync(ancien, modifie, 'utf8');
  const v = node([path.join(RACINE, 'tools', 'verifier-rapport-html.mjs'), ancien, '--design-root', DESIGN]);
  assert.equal(v.status, 1, `accepté (exit ${v.status}) : ${v.stdout}`);
  assert.match(v.stderr, /oracle-tokens/);
  assert.match(v.stderr, /T8 anneau de focus 1\.\d\d:1 < 3:1/);
});
