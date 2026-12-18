// TF-3270 (RT-173, Produit-82) — la règle 5 de `validate-config` exige le contraste de l'oracle de design du rendu (4,5:1).
//
// Le fait : le 16/12/2026, le tenant `digit-ai` (accent #2a78d6) a passé `validate-config`, dont la règle 5 n'exigeait que 3:1.
// `verifier-rapport-html` a ensuite refusé le rendu complet : oracle-tokens T5, contraste 4,42:1 sous 4,5:1. L'écart
// n'apparaissait qu'après le rendu. Décision du porteur (R-58, « A20 » du 18/12/2026) : la règle 5 exige 4,5:1, comme T5.
//
// Preuves, à double sens : l'accent du fait (#2a78d6 sur fond blanc, 4,42:1) est REFUSÉ pour la bonne raison (contraste, seuil
// 4,5 dit dans le message) ; un accent qui tient 4,5:1 (#1f62b8, la parade du produit) PASSE ; un accent sous 3:1 reste refusé ;
// la limite se joue des deux côtés, à une marge de 0,01 ; le tenant d'exemple du dépôt passe toujours.
//
// Lancer : node --test tests/oracles/validate-config-contraste.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrastRatio } from '../../tools/lib.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TENANT = path.join(RACINE, 'config', 'tenants', 'exemple', 'tenant.yaml');
const VALIDER = path.join(RACINE, 'tools', 'validate-config.mjs');
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'validate-config-contraste-'));
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 60000 });

/** Un tenant d'exemple dont le DESIGN.md porte l'accent et le fond donnés. */
function tenantAvecAccent(nom, primary, background) {
  const d = path.join(dossier, nom);
  fs.mkdirSync(d, { recursive: true });
  const fond = background === undefined ? '' : `  background: "${background}"\n`;
  fs.writeFileSync(path.join(d, 'DESIGN.md'), `---\nname: Fictif\nversion: 1.0.0\ncolors:\n  primary: "${primary}"\n${fond}---\n\n# Charte fictive\n`, 'utf8');
  const f = path.join(d, 'tenant.yaml');
  fs.copyFileSync(TENANT, f);
  return f;
}
const sortie = (r) => `${r.stdout}${r.stderr}`;

test('TF-3270 — ROUGE : l\'accent #2a78d6 (4,42:1 sur blanc, refusé par T5) est refusé par la règle 5, qui dit le seuil de 4,5', () => {
  assert.ok(contrastRatio('#2a78d6', '#ffffff') < 4.5 && contrastRatio('#2a78d6', '#ffffff') > 3, 'le fait : sous 4,5 et au-dessus de 3');
  const r = node([VALIDER, tenantAvecAccent('rouge-fait', '#2a78d6'), '--quiet']);
  assert.equal(r.status, 1, sortie(r));
  assert.match(r.stderr, /règle 5 \(contrast-ratio\): primary vs fond = 4\.42 < 4\.5/, sortie(r));
});

test('TF-3270 — VERT : le remède du produit (#1f62b8, 6,00:1) passe la règle 5', () => {
  const r = node([VALIDER, tenantAvecAccent('vert-remede', '#1f62b8'), '--quiet']);
  assert.equal(r.status, 0, sortie(r));
});

test('TF-3270 — la limite se joue des deux côtés : 4,5:1 passe, juste dessous est refusé', () => {
  // #767676 sur blanc : 4,54:1 (le gris minimal de WCAG AA) ; #777777 : 4,48:1.
  assert.ok(contrastRatio('#767676', '#ffffff') >= 4.5, 'précondition : #767676 tient 4,5:1');
  assert.ok(contrastRatio('#777777', '#ffffff') < 4.5, 'précondition : #777777 est sous 4,5:1');
  assert.equal(node([VALIDER, tenantAvecAccent('limite-dessus', '#767676'), '--quiet']).status, 0);
  const r = node([VALIDER, tenantAvecAccent('limite-dessous', '#777777'), '--quiet']);
  assert.equal(r.status, 1, sortie(r));
  assert.match(r.stderr, /contrast-ratio/);
});

test('TF-3270 — le fond déclaré du DESIGN.md compte : #1f62b8 sur noir (3,50:1, entre 3 et 4,5) est refusé', () => {
  const rapport = contrastRatio('#1f62b8', '#000000');
  assert.ok(rapport > 3 && rapport < 4.5, 'précondition : entre 3 et 4,5');
  const r = node([VALIDER, tenantAvecAccent('fond-noir', '#1f62b8', '#000000'), '--quiet']);
  assert.equal(r.status, 1, sortie(r));
  assert.match(r.stderr, /règle 5 \(contrast-ratio\): primary vs fond = 3\.50 < 4\.5/);
});

test('TF-3270 — un accent sous 3:1 reste refusé, et le tenant d\'exemple du dépôt passe toujours', () => {
  assert.equal(node([VALIDER, tenantAvecAccent('sous-3', '#9db7e6'), '--quiet']).status, 1);
  const r = node([VALIDER, TENANT, '--quiet']);
  assert.equal(r.status, 0, sortie(r));
});
