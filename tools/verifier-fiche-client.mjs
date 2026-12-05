#!/usr/bin/env node
// AuditCore — la fiche sécurité jugée CONTRE le gabarit que le client publie (TF-2799).
//
// LE FAIT. Une fiche remplie au modèle du client (Compliance Pack du 23/11/2026) échouait à cinq règles de FORME de
// `oracles/verifier-fiche-securite.mjs` (FS1, FS2, FS4, FS5, FS9), sans remède côté produit : le modèle du client n'a pas la
// forme du canevas d'AuditCore. Le tenant déclare ce modèle et le trigramme du projet (`standard_client.fiche`) ; cet outil
// les lit et joue l'oracle contre eux. L'oracle garde tous ses contrôles de FOND (FS3, FS3bis, FS6, FS7, FS8, FS10, FS11, FS12).
//
// Usage: node tools/verifier-fiche-client.mjs <fiche.html> --tenant <tenant.yaml> [--sans-pdf] [--etiquette-deployee <x.y.z>]
//   0  PASS · 1  FAIL · 2  usage, tenant illisible, gabarit déclaré introuvable, ou aucune déclaration `standard_client.fiche`
import fs from 'node:fs';
import { loadTenant, valeurFichierOuUsage } from './lib.mjs';
import { ficheDuStandard } from './standard-client.mjs';
import { juger, versionDe } from '../oracles/verifier-fiche-securite.mjs';

const USAGE = 'Usage: node tools/verifier-fiche-client.mjs <fiche.html> --tenant <tenant.yaml> [--sans-pdf] [--etiquette-deployee <x.y.z>]';
const fiche = process.argv[2];
if (!fiche || fiche.startsWith('-')) { console.error(USAGE); process.exit(2); }
if (!process.argv.includes('--tenant')) { console.error(USAGE); process.exit(2); }
const tenantArg = valeurFichierOuUsage(process.argv, '--tenant', USAGE);
const etiquette = valeurFichierOuUsage(process.argv, '--etiquette-deployee', USAGE);
if (etiquette !== undefined && !versionDe(etiquette)) { console.error(`Option --etiquette-deployee : « ${etiquette} » n'est pas une version x.y.z.`); process.exit(2); }
if (!fs.existsSync(fiche)) { console.error(`ERREUR: fiche introuvable : ${fiche}`); process.exit(2); }

let declaration;
try {
  const { cfg, tenantDir } = loadTenant(tenantArg);
  declaration = ficheDuStandard({ cfg, tenantDir });
} catch (e) { console.error(`ERREUR: ${e.message}`); process.exit(2); }
if (!declaration.declaree) {
  console.error('ERREUR: aucun standard_client.fiche déclaré au tenant (gabarit ni trigramme) : rien à juger contre le client — '
    + 'jouer `node oracles/verifier-fiche-securite.mjs <fiche.html>` pour le canevas d\'AuditCore.');
  process.exit(2);
}
const rapport = juger(fiche, {
  sansPdf: process.argv.includes('--sans-pdf'), etiquetteDeployee: etiquette ?? null,
  gabarit: declaration.gabarit, trigramme: declaration.trigramme,
});
process.stdout.write(JSON.stringify(rapport, null, 2) + '\n');
process.exit(rapport.verdict === 'FAIL' ? 1 : 0);
