#!/usr/bin/env node
// AuditCore — build-contrat-instruction (TF-3269) : le contrat d'instruction d'un audit complet par groupes de contrôles.
// Usage : node tools/build-contrat-instruction.mjs <groupes.json> [--out <CONTRAT-INSTRUCTION.md>]
//
// Rend deliverables/templates/prompt-instruction-groupes.template.md pour un plan de groupes (un groupe de dimensions par agent). La palette
// de styles, les limites de rédaction, les verdicts et les dimensions sont LUS aux sources de la forge à chaque rendu, jamais recopiés dans
// le gabarit : le 16/12/2026 (RT-172), un contrat écrit à la main proposait « purple » et « amber » pour les tables du modèle de données,
// hors de la palette du canevas. Le plan est jugé d'abord (chaque dimension du référentiel confiée à un groupe, un seul). Sans --out, le
// contrat s'écrit sur la sortie standard. Code de sortie : 0 rendu · 1 plan invalide ou gabarit incohérent · 2 usage.
import fs from 'node:fs';
import path from 'node:path';
import { rel, loadYaml, valeurFichierOuUsage } from './lib.mjs';
import { chargerLimites } from './redaction-courte.mjs';
import { chargerPlan, dimensionsCore, STYLES_TABLES, STYLES_NOEUDS } from './groupes-audit.mjs';

const USAGE = 'Usage: node tools/build-contrat-instruction.mjs <groupes.json> [--out <CONTRAT-INSTRUCTION.md>]';
const planArg = process.argv[2];
if (planArg === '--help' || planArg === '-h') { console.log(USAGE); process.exit(0); }
if (!planArg || planArg.startsWith('-')) { console.error(USAGE); process.exit(2); }
const outArg = valeurFichierOuUsage(process.argv, '--out', USAGE);

const { plan, erreurs } = chargerPlan(path.resolve(planArg));
if (erreurs.length) {
  for (const e of erreurs) console.error(`ERREUR: ${e}`);
  console.error(`\n✖ plan des groupes invalide (${erreurs.length} défaut(s)) — le contrat n'est pas rendu`);
  process.exit(1);
}

const dimensions = dimensionsCore();
const etiquette = new Map(dimensions.map((d) => [d.id, d.label]));
const limites = chargerLimites();
const code = (liste) => liste.map((x) => `\`${x}\``).join(', ');
const groupes = plan.groupes.map((g) => `### Groupe ${g.id} — ${g.libelle}\n\n| Dimension | Intitulé |\n|---|---|\n${g.dimensions.map((d) => `| ${d} | ${etiquette.get(d)} |`).join('\n')}`).join('\n\n');
const tableLimites = `| Champ | Texte | Maximum (caractères) |\n|---|---|---|\n${limites.champs.map((c) => `| \`${c.champ}\` | ${c.libelle ?? c.champ} | ${c.max_caracteres} |`).join('\n')}`;
const valeurs = {
  plan: planArg,
  groupes,
  verdicts: code(loadYaml(rel('core', 'dimensions', 'dimensions.yaml')).verdict_rule),
  palette_tables: code(STYLES_TABLES),
  palette_noeuds: code(STYLES_NOEUDS),
  limites_date: limites.date,
  limites: tableLimites,
  mots_par_phrase: String(limites.mots_par_phrase.max),
  champs_phrases: code(limites.mots_par_phrase.champs),
};

const gabarit = fs.readFileSync(rel('deliverables', 'templates', 'prompt-instruction-groupes.template.md'), 'utf8').replace(/\r\n/g, '\n');
const inconnus = new Set();
const texte = gabarit.replace(/\{\{([a-z_]+)\}\}/g, (m, k) => {
  if (!(k in valeurs)) { inconnus.add(k); return m; }
  return valeurs[k];
});
if (inconnus.size) {
  console.error(`ERREUR: le gabarit nomme des valeurs que l'outil ne sait pas rendre : ${[...inconnus].map((k) => `{{${k}}}`).join(', ')}`);
  process.exit(1);
}

if (outArg === undefined) process.stdout.write(texte);
else {
  const out = path.resolve(outArg);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, texte, 'utf8');
  console.log(`✔ contrat d'instruction rendu : ${plan.groupes.length} groupe(s), ${dimensions.length} dimensions, palette tables ${STYLES_TABLES.length} styles, nœuds ${STYLES_NOEUDS.length} styles → ${out}`);
}
