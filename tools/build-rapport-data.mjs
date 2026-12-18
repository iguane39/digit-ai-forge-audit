#!/usr/bin/env node
// AuditCore — build-rapport-data (TF-3269) : les sorties des groupes d'un audit complet + le socle → rapport-data.json.
// Recommandé : jouer d'abord `--groupe <id>` à chaque rendu d'un groupe. Usage :
//   node tools/build-rapport-data.mjs <groupes.json> --sorties <dossier> --socle <socle.json> --out <rapport-data.json>
//        [--fusions <fusions.json>] [--journal <journal.json>] [--tenant <tenant.yaml>] [--depot <racine du dépôt audité>] [--sans-verifier]
//   node tools/build-rapport-data.mjs <groupes.json> --sorties <dossier> --groupe <id>        (juge la sortie d'UN groupe, n'écrit rien)
//
// LE FAIT (RT-172, lot « Produit-82 - RETOURS - 20261216a ») : un audit complet par groupes d'agents oblige chaque produit à réécrire
// son assembleur ; le contrat écrit à la main proposait des styles hors palette, refusés après coup par verifier-rapport. Ici, la sortie
// de chaque groupe est jugée à son arrivée (forme, dimensions du groupe, palette, longueur des textes), avant toute fusion.
//
// CE QUE L'OUTIL FAIT : (1) lit le plan des groupes (<dossier>/<id>.json pour chaque groupe) ; (2) juge chaque sortie ; (3) fusionne,
// retire les doublons (même dimension et même titre, plus les fusions DÉCLARÉES au fichier --fusions, motif exigé) et reporte les renvois
// des actions ; (4) joue verifier-rapport sur le résultat et n'écrit --out que s'il est diffusable (RT-174 : un rapport refusé ne
// séjourne pas sous son nom définitif). `--sans-verifier` écrit un brouillon et le DIT (non jugé). Code de sortie : 0 écrit · 1 refusé · 2 usage.
// Les fusions faites sont écrites au --journal quand il est donné : une fusion se déclare, elle ne se devine pas en silence.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { rel, valeurFichierOuUsage, valeurDossierOuUsage } from './lib.mjs';
import { chargerPlan, validerSortie, validerFusions, fusionner, lireJson } from './groupes-audit.mjs';

const USAGE = 'Usage: node tools/build-rapport-data.mjs <groupes.json> --sorties <dossier> --socle <socle.json> --out <rapport-data.json> [--fusions <fusions.json>] [--journal <journal.json>] [--tenant <tenant.yaml>] [--depot <racine>] [--sans-verifier]\n'
  + '       node tools/build-rapport-data.mjs <groupes.json> --sorties <dossier> --groupe <id>';
const argv = process.argv;
if (argv[2] === '--help' || argv[2] === '-h') { console.log(USAGE); process.exit(0); }
const planArg = argv[2];
if (!planArg || planArg.startsWith('-')) { console.error(USAGE); process.exit(2); }
const sortiesArg = valeurDossierOuUsage(argv, '--sorties', USAGE);
const groupeArg = valeurDossierOuUsage(argv, '--groupe', USAGE, 'identifiant de groupe');
const socleArg = valeurFichierOuUsage(argv, '--socle', USAGE);
const outArg = valeurFichierOuUsage(argv, '--out', USAGE);
const fusionsArg = valeurFichierOuUsage(argv, '--fusions', USAGE);
const journalArg = valeurFichierOuUsage(argv, '--journal', USAGE);
const tenantArg = valeurFichierOuUsage(argv, '--tenant', USAGE);
const depotArg = valeurDossierOuUsage(argv, '--depot', USAGE);
const sansVerifier = argv.includes('--sans-verifier');
if (sortiesArg === undefined) { console.error('Option --sorties absente : le dossier qui porte <id>.json pour chaque groupe.'); console.error(USAGE); process.exit(2); }
if (groupeArg === undefined && (socleArg === undefined || outArg === undefined)) { console.error('Options --socle et --out absentes (ou --groupe <id> pour juger un seul groupe).'); console.error(USAGE); process.exit(2); }

const refuser = (erreurs, titre) => {
  for (const e of erreurs) console.error(`ERREUR: ${e}`);
  console.error(`\n✖ ${titre} (${erreurs.length} défaut(s)) — rien n'est écrit`);
  process.exit(1);
};

const { plan, erreurs: erreursPlan } = chargerPlan(path.resolve(planArg));
if (erreursPlan.length) refuser(erreursPlan, 'plan des groupes invalide');

if (groupeArg !== undefined && !plan.groupes.some((g) => g.id === groupeArg)) {
  console.error(`Option --groupe : « ${groupeArg} » n'est pas un groupe du plan (${plan.groupes.map((g) => g.id).join(', ')}).`);
  process.exit(2);
}

// 1-2. la sortie de chaque groupe, lue et jugée
const sorties = {}, defauts = [];
for (const g of plan.groupes.filter((x) => groupeArg === undefined || x.id === groupeArg)) {
  const f = path.join(path.resolve(sortiesArg), `${g.id}.json`);
  if (!fs.existsSync(f)) { defauts.push(`groupe ${g.id} : sortie absente (${f})`); continue; }
  let s;
  try { s = lireJson(f); } catch (e) { defauts.push(`groupe ${g.id} : sortie illisible (${f}) — ${e.message}`); continue; }
  const d = validerSortie(s, g);
  if (d.length) defauts.push(...d); else sorties[g.id] = s;
}
if (defauts.length) refuser(defauts, groupeArg !== undefined ? `sortie du groupe ${groupeArg} refusée` : 'sortie(s) de groupe refusée(s)');
if (groupeArg !== undefined) { console.log(`✔ sortie du groupe ${groupeArg} valide — ${sorties[groupeArg].dimensions.length} dimension(s), ${(sorties[groupeArg].constats ?? []).length} constat(s), ${(sorties[groupeArg].actions ?? []).length} action(s)`); process.exit(0); }

// 3. la fusion
let socle, fusions = [];
try { socle = lireJson(path.resolve(socleArg)); } catch (e) { refuser([`socle illisible (${socleArg}) : ${e.message}`], 'socle refusé'); }
if (fusionsArg !== undefined) {
  let f;
  try { f = lireJson(path.resolve(fusionsArg)); } catch (e) { refuser([`fusions illisibles (${fusionsArg}) : ${e.message}`], 'fusions refusées'); }
  const d = validerFusions(f);
  if (d.length) refuser(d, 'fusions déclarées invalides');
  fusions = f.fusions;
}
const { data, journal, avertissements, erreurs } = fusionner({ plan, sorties, socle, fusions });
if (erreurs.length) refuser(erreurs, 'fusion refusée');
for (const a of avertissements) console.error(`AVERTISSEMENT: ${a}`);

// 4. le verdict de verifier-rapport, AVANT d'écrire sous le nom définitif
const out = path.resolve(outArg);
const texte = `${JSON.stringify(data, null, 2)}\n`;
if (!sansVerifier) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rapport-data-'));
  const essai = path.join(tmp, 'rapport-data.json');
  fs.writeFileSync(essai, texte, 'utf8');
  const args = [rel('tools', 'verifier-rapport.mjs'), essai, ...(tenantArg !== undefined ? ['--tenant', path.resolve(tenantArg)] : []), ...(depotArg !== undefined ? ['--depot', path.resolve(depotArg)] : [])];
  const v = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 1e8 });
  fs.rmSync(essai, { force: true });
  fs.rmdirSync(tmp);
  if (v.stderr) process.stderr.write(v.stderr);
  if (v.status !== 0) {
    console.error(`\n✖ l'assemblage n'est pas diffusable (verifier-rapport, code ${v.status}) — ${out} n'est pas écrit ; corriger les sorties des groupes ou le socle, puis rejouer`);
    process.exit(1);
  }
  console.log(v.stdout.trim());
} else console.error('NON JUGÉ: --sans-verifier — verifier-rapport n\'a pas été joué sur ce brouillon ; il ne se diffuse pas avant ce verdict (node tools/verifier-rapport.mjs <rapport-data.json>)');

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, texte, 'utf8');
if (journalArg !== undefined) {
  const j = path.resolve(journalArg);
  fs.mkdirSync(path.dirname(j), { recursive: true });
  fs.writeFileSync(j, `${JSON.stringify({ schema: 'auditcore.journal-assemblage/v1', groupes: plan.groupes.map((g) => g.id), ...journal, avertissements }, null, 2)}\n`, 'utf8');
}
const nb = (k) => (data[k] ?? []).length;
console.log(`✔ rapport-data assemblé : ${nb('dimensions')} dimension(s), ${nb('regles')} règle(s), ${nb('constats')} constat(s), ${nb('actions')} action(s) → ${out}`);
console.log(`  fusions : ${journal.fusions.length} constat(s) fusionné(s)${journal.fusions.length ? ` (${journal.fusions.map((f) => `${f.garde} ← ${f.retire.join(', ')}`).join(' ; ')})` : ''}, ${journal.actions_fusionnees.length} action(s) fusionnée(s)${journalArg !== undefined ? ` — journal : ${path.resolve(journalArg)}` : ' — --journal <fichier> les écrit'}`);
