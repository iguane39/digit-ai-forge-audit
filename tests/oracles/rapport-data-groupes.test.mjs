// TF-3269 — l'audit complet par groupes de contrôles : contrat d'instruction et assembleur de rapport-data.json.
// Relevé du 16/12/2026 (RT-172, lot « Produit-82 - RETOURS - 20261216a ») : chaque produit réécrit le contrat d'instruction des groupes,
// l'assembleur de rapport-data.json, la fusion des doublons ; le contrat écrit à la main proposait « purple » et « amber » pour les tables
// du modèle de données, hors de la palette du canevas, et verifier-rapport les a refusés après coup.
//
// Vert  : 2 groupes fusionnés en un rapport-data.json que verifier-rapport juge diffusable, un doublon retiré (et la référence de son action
//         reportée sur le constat gardé), les deux palettes distinctes (nœud « amber », table « coral »), le contrat rendu depuis les sources.
// Rouge : un style hors palette (table et nœud), une sortie de groupe invalide (6 formes), un plan qui oublie une dimension, un socle que
//         verifier-rapport refuse (rien n'est écrit sous le nom définitif), une fusion déclarée sans motif.
// Le remède du message est joué : retirer l'attribut « style » fait passer la sortie refusée (TF-1013).
//
// Lancer : node --test tests/oracles/rapport-data-groupes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAMPS_DE_GROUPE, STYLES_TABLES, STYLES_NOEUDS, validerPlan, dimensionsCore } from '../../tools/groupes-audit.mjs';
import { STYLES_CANEVAS } from '../../tools/canevas-modele-donnees.mjs';
import { chargerLimites } from '../../tools/redaction-courte.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ASSEMBLER = path.join(RACINE, 'tools', 'build-rapport-data.mjs');
const CONTRAT = path.join(RACINE, 'tools', 'build-contrat-instruction.mjs');
const RICHE = JSON.parse(fs.readFileSync(path.join(RACINE, 'tests', 'fixtures', 'rapport-data-riche.json'), 'utf8'));
const jouer = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: RACINE, timeout: 120000, maxBuffer: 1e8 });

/** Un espace de travail jetable : plan, sorties G1 et G2, socle ; `muter` change les données avant l'écriture. */
function espace(muter = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'groupes-audit-'));
  const dims = RICHE.dimensions;
  const secret = RICHE.constats.find((c) => c.id === 'C-D02-1');
  const g1 = structuredClone({
    groupe: 'G1', dimensions: dims.slice(0, 9), regles: RICHE.regles, analyses: RICHE.analyses, tests: RICHE.tests, architecture: RICHE.architecture,
    constats: RICHE.constats,
    // la 1re action se rattache à son constat : c'est ce renvoi que la fusion doit retrouver derrière le constat du groupe G2
    actions: RICHE.actions.map((a) => (a.titre === 'Purger le secret' ? { ...a, constat_ref: secret.id } : a)),
  });
  const g2 = structuredClone({
    groupe: 'G2', dimensions: dims.slice(9), composants: RICHE.composants, db_schema: RICHE.db_schema,
    // le même secret, vu par l'autre groupe : titre à la casse et à l'espace près, une preuve commune, une preuve de plus
    constats: [{ id: 'G2-C01', dimension: 'D10', titre: 'SECRET en clair ', severite: 'Critique', desc: 'Le même secret apparaît dans le script de déploiement.',
      preuves: [{ ref: 'config.py:12' }, { ref: 'deploy/env.sh:3' }] }],
    actions: [{ titre: 'Purger le secret', desc: 'Retirer la valeur du script de déploiement.', dimension: 'D10', constat_ref: 'G2-C01', adr: ['ADR0201'] }],
  });
  const socle = Object.fromEntries(Object.entries(structuredClone(RICHE)).filter(([k]) => !CHAMPS_DE_GROUPE.includes(k)));
  const plan = { groupes: [{ id: 'G1', libelle: 'Cadrage, architecture et sécurité', dimensions: dims.slice(0, 9).map((d) => d.id) },
    { id: 'G2', libelle: 'Exploitation, IA et données', dimensions: dims.slice(9).map((d) => d.id) }] };
  const e = { dir, g1, g2, socle, plan, fusions: null };
  muter(e);
  fs.mkdirSync(path.join(dir, 'sorties'));
  const ecrire = (f, v) => fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v, null, 2), 'utf8');
  ecrire('plan.json', e.plan);
  if (e.g1 !== null) ecrire('sorties/G1.json', e.g1);
  if (e.g2 !== null) ecrire('sorties/G2.json', e.g2);
  ecrire('socle.json', e.socle);
  if (e.fusions) ecrire('fusions.json', e.fusions);
  const p = (f) => path.join(dir, f);
  e.out = p('rapport-data.json');
  e.journal = p('journal.json');
  e.assembler = (...extra) => jouer(ASSEMBLER, [p('plan.json'), '--sorties', p('sorties'), '--socle', p('socle.json'), '--out', e.out, '--journal', e.journal,
    ...(e.fusions ? ['--fusions', p('fusions.json')] : []), ...extra]);
  e.groupe = (id) => jouer(ASSEMBLER, [p('plan.json'), '--sorties', p('sorties'), '--groupe', id]);
  return e;
}
const avec = (muter, f) => { const e = espace(muter); try { return f(e); } finally { fs.rmSync(e.dir, { recursive: true, force: true }); } };
const lire = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const refs = (c) => c.preuves.map((p) => p.ref);

// ── vert : 2 groupes fusionnés, un doublon retiré ───────────────────────────────────────────────────────────────────────────
test('TF-3269 vert — 2 groupes fusionnés en un rapport-data.json diffusable, le doublon retiré et la référence de son action reportée', () => {
  avec(() => {}, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /rapport diffusable — 18 dimensions/, 'le verdict de verifier-rapport est relayé');
    assert.match(r.stdout, /rapport-data assemblé : 18 dimension\(s\), 3 règle\(s\), 2 constat\(s\), 2 action\(s\)/);
    const d = lire(e.out);
    assert.deepEqual(d.dimensions, RICHE.dimensions, 'les 18 dimensions, dans l\'ordre du référentiel');
    assert.deepEqual(d.regles, RICHE.regles);
    assert.deepEqual(d.db_schema, RICHE.db_schema, 'le modèle de données du groupe G2');
    assert.deepEqual(d.architecture, RICHE.architecture, 'l\'architecture du groupe G1 (nœuds « amber » et « purple » : valides pour un nœud)');
    assert.equal(d.titre, RICHE.titre, 'le socle est repris tel quel');
    // le doublon : un seul constat de plus que ceux du groupe G1 ne reste, et il a absorbé la preuve et la sévérité de l'autre
    assert.equal(d.constats.length, 2, 'le constat de G2 est le même secret : il ne compte pas');
    const secret = d.constats.find((c) => c.id === 'C-D02-1');
    assert.deepEqual(refs(secret), ['config.py:12', 'deploy/env.sh:3'], 'les preuves des deux constats, sans répétition');
    assert.equal(secret.severite, 'Critique', 'la sévérité la plus haute des deux');
    // l'action de G2 visait G2-C01, retiré : elle est reportée sur C-D02-1, puis fusionnée avec celle de G1 (même constat, même titre)
    assert.equal(d.actions.length, 2);
    assert.ok(!JSON.stringify(d).includes('G2-C01'), 'aucune référence ne pend vers le constat retiré');
    const j = lire(e.journal);
    assert.equal(j.schema, 'auditcore.journal-assemblage/v1');
    assert.deepEqual(j.fusions.map((f) => [f.garde, f.retire, f.raison]), [['C-D02-1', ['G2-C01'], 'même titre, preuve commune']]);
    assert.equal(j.actions_fusionnees.length, 1);
  });
});

test('TF-3269 vert — la sortie d\'un groupe se juge seule (--groupe), sans rien écrire', () => {
  avec(() => {}, (e) => {
    const r = e.groupe('G1');
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /sortie du groupe G1 valide — 9 dimension\(s\)/);
    assert.deepEqual(fs.readdirSync(e.dir).sort(), ['plan.json', 'socle.json', 'sorties']);
  });
});

test('TF-3269 vert — les palettes viennent des sources du canevas, jamais d\'une seconde liste', () => {
  assert.deepEqual(STYLES_TABLES, STYLES_CANEVAS);
  assert.deepEqual(STYLES_TABLES, ['gray', 'blue', 'coral', 'teal', 'dashed']);
  // la palette des nœuds est celle que le schéma d'architecture sait rendre : lue dans sa source, à l'ensemble près
  const src = fs.readFileSync(path.join(RACINE, 'tools', 'schema-architecture.mjs'), 'utf8');
  const rendues = /const STYLES = \[([^\]]+)\]/.exec(src)[1].split(',').map((x) => x.trim().replace(/'/g, '')).sort();
  assert.deepEqual([...STYLES_NOEUDS].sort(), rendues, 'les nœuds du schéma : palette dérivée des jetons = styles que le rendu connaît');
  assert.ok(STYLES_NOEUDS.includes('purple') && STYLES_NOEUDS.includes('amber') && !STYLES_TABLES.includes('purple') && !STYLES_TABLES.includes('amber'));
});

// ── rouge : un style hors palette ───────────────────────────────────────────────────────────────────────────────────────────
test('TF-3269 rouge — un style de table hors palette (purple) est refusé, le groupe nommé ; le remède (retirer l\'attribut) fait passer', () => {
  avec((e) => { e.g2.db_schema.tables[0].style = 'purple'; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /groupe G2 : db_schema table users : style « purple » hors palette \(gray, blue, coral, teal, dashed\)/);
    assert.match(r.stderr, /retirer l'attribut/);
    assert.ok(!fs.existsSync(e.out), 'rien n\'est écrit sous le nom définitif');
    // le remède que le message propose
    const g2 = lire(path.join(e.dir, 'sorties', 'G2.json'));
    delete g2.db_schema.tables[0].style;
    fs.writeFileSync(path.join(e.dir, 'sorties', 'G2.json'), JSON.stringify(g2), 'utf8');
    const v = e.assembler();
    assert.equal(v.status, 0, `${v.stdout}${v.stderr}`);
  });
});

test('TF-3269 rouge — un style de nœud d\'architecture hors palette est refusé ; « amber » reste valide pour un nœud et refusé pour une table', () => {
  avec((e) => { e.g1.architecture.nodes[1].style = 'neon'; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /groupe G1 : architecture nœud front : style « neon » hors palette \(purple, blue, teal, coral, amber, gray\)/);
    assert.ok(!fs.existsSync(e.out));
  });
  avec((e) => { e.g2.db_schema.tables[1].style = 'amber'; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /db_schema table audits : style « amber » hors palette/);
  });
});

// ── rouge : une sortie de groupe invalide ───────────────────────────────────────────────────────────────────────────────────
const SORTIES_INVALIDES = [
  ['JSON illisible', (e) => { e.g2 = '{ ceci n\'est pas du JSON'; }, /groupe G2 : sortie illisible/],
  ['sortie absente', (e) => { e.g2 = null; }, /groupe G2 : sortie absente/],
  ['champ du socle écrit par un groupe (gate)', (e) => { e.g1.gate = { verdict: 'GO' }; }, /groupe G1 : sortie invalide au schéma/],
  ['dimension d\'un autre groupe', (e) => { e.g1.dimensions.push(RICHE.dimensions.find((d) => d.id === 'D12')); }, /groupe G1 : la dimension D12 n'est pas de ce groupe/],
  ['dimension du groupe non rendue', (e) => { e.g2.dimensions.pop(); }, /groupe G2 : la dimension D17 du groupe n'est pas rendue/],
  ['constat sans preuve', (e) => { e.g1.constats[0].preuves = []; }, /groupe G1 : sortie invalide au schéma/],
  ['constat hors des dimensions du groupe', (e) => { e.g1.constats[0].dimension = 'D12'; }, /groupe G1 : le constat « Secret en clair » vise la dimension D12, hors de ce groupe/],
  ['verdict de règle hors vocabulaire', (e) => { e.g1.regles[0].verdict = 'ok'; }, /groupe G1 : sortie invalide au schéma/],
  ['texte rédigé trop long', (e) => { e.g1.constats[1].desc = `${'Le jeu de données ne porte aucune date de mise à jour connue. '.repeat(8)}`; }, /groupe G1 : rédaction courte/],
];
for (const [nom, muter, motif] of SORTIES_INVALIDES) {
  test(`TF-3269 rouge — sortie de groupe invalide : ${nom}`, () => {
    avec(muter, (e) => {
      const r = e.assembler();
      assert.equal(r.status, 1, `${r.stdout}${r.stderr}`);
      assert.match(r.stderr, motif);
      assert.match(r.stderr, /rien n'est écrit/);
      assert.ok(!fs.existsSync(e.out), 'rien n\'est écrit sous le nom définitif');
    });
  });
}

test('TF-3269 rouge — la même sortie invalide est refusée seule par --groupe, avec le même motif', () => {
  avec((e) => { e.g1.dimensions.pop(); }, (e) => {
    const r = e.groupe('G1');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /groupe G1 : la dimension D08 du groupe n'est pas rendue/);
  });
});

// ── rouge : doublons, plan, gate ────────────────────────────────────────────────────────────────────────────────────────────
test('TF-3269 — une identité de constat portée par deux groupes, ou une règle évaluée deux fois autrement, est refusée', () => {
  avec((e) => { e.g2.constats[0].id = 'C-D02-1'; e.g2.constats[0].titre = 'Autre constat'; e.g2.constats[0].preuves = [{ ref: 'z.py:1' }]; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /constat C-D02-1 porté par les groupes G1 et G2/);
  });
  avec((e) => { e.g2.regles = [{ id: 'CTL-D05-01', verdict: 'conforme' }]; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /règle CTL-D05-01 évaluée par les groupes G1 et G2 avec des résultats différents/);
  });
});

test('TF-3269 — des titres identiques de dimensions différentes, sans preuve commune, restent deux constats et le disent', () => {
  avec((e) => { e.g2.constats[0].preuves = [{ ref: 'deploy/env.sh:3' }]; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.equal(lire(e.out).constats.length, 3);
    assert.match(r.stderr, /même titre, dimensions différentes \(D02, D10\) et aucune preuve commune — gardés distincts/);
  });
});

test('TF-3269 — une fusion déclarée retire un doublon de titre différent ; sans motif, elle est refusée', () => {
  const different = (e) => {
    e.g2.constats[0].titre = 'Valeur sensible stockée en dur';
    e.fusions = { fusions: [{ garder: 'C-D02-1', retirer: ['G2-C01'], motif: 'même valeur sensible, vue depuis le script de déploiement' }] };
  };
  avec((e) => { e.g2.constats[0].titre = 'Valeur sensible stockée en dur'; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 0);
    assert.equal(lire(e.out).constats.length, 3, 'sans déclaration, le titre différent n\'est pas fusionné');
    assert.match(r.stderr, /doublon probable : « C-D02-1 », « G2-C01 » citent la même preuve config\.py:12/);
  });
  avec(different, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    const d = lire(e.out);
    assert.equal(d.constats.length, 2);
    assert.ok(!JSON.stringify(d).includes('G2-C01'), 'la référence de l\'action est reportée');
    assert.match(lire(e.journal).fusions[0].raison, /^fusion déclarée : même valeur sensible/);
  });
  avec((e) => { different(e); e.fusions.fusions[0].motif = 'doublon'; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /fusions\[0\] : « motif » de 10 caractères au moins/);
    assert.ok(!fs.existsSync(e.out));
  });
  avec((e) => { different(e); e.fusions.fusions[0].retirer = ['G9-C99']; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /« G9-C99 » ne désigne aucun constat/);
  });
});

test('TF-3269 rouge — un plan qui oublie une dimension, ou la confie à deux groupes, est refusé', () => {
  avec((e) => { e.plan.groupes[1].dimensions.pop(); }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /plan : dimension D17 confiée à aucun groupe/);
  });
  avec((e) => { e.plan.groupes[1].dimensions.push('D00'); }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /plan : dimension D00 confiée à deux groupes \(G1 et G2\)/);
  });
  assert.deepEqual(validerPlan({ groupes: [{ id: 'G1', libelle: 'tout', dimensions: dimensionsCore().map((d) => d.id) }] }), [], 'un seul groupe qui porte les 18 dimensions est un plan valide');
});

test('TF-3269 rouge — un assemblage que verifier-rapport refuse n\'est jamais écrit sous son nom définitif (RT-174) ; --sans-verifier écrit un brouillon et le dit', () => {
  avec((e) => { delete e.socle.gate; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /verdict de gate absent/);
    assert.match(r.stderr, /l'assemblage n'est pas diffusable \(verifier-rapport, code 1\)/);
    assert.ok(!fs.existsSync(e.out), 'un rapport non diffusable ne séjourne pas sous son nom définitif');
    const b = e.assembler('--sans-verifier');
    assert.equal(b.status, 0, `${b.stdout}${b.stderr}`);
    assert.match(b.stderr, /NON JUGÉ: --sans-verifier/);
    assert.ok(fs.existsSync(e.out));
  });
});

test('TF-3269 rouge — le socle ne porte pas les champs d\'un groupe', () => {
  avec((e) => { e.socle.constats = [{ titre: 'x', preuves: [{ ref: 'a.py:1' }] }]; }, (e) => {
    const r = e.assembler();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /socle : « constats » est un champ de groupe/);
  });
});

// ── le contrat d'instruction ────────────────────────────────────────────────────────────────────────────────────────────────
test('TF-3269 vert — le contrat est rendu depuis les sources : palettes, limites, dimensions, verdicts ; aucune valeur laissée entre accolades', () => {
  avec(() => {}, (e) => {
    const sortie = path.join(e.dir, 'CONTRAT-INSTRUCTION.md');
    const r = jouer(CONTRAT, [path.join(e.dir, 'plan.json'), '--out', sortie]);
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    const t = fs.readFileSync(sortie, 'utf8');
    assert.doesNotMatch(t, /\{\{|\}\}/, 'une valeur du gabarit est restée sans rendu');
    for (const s of STYLES_TABLES) assert.ok(t.includes(`\`${s}\``), `style de table ${s} absent du contrat`);
    assert.match(t, /\| `db_schema\.tables\[\]\.style` \(modèle de données\) \| `gray`, `blue`, `coral`, `teal`, `dashed` \|/);
    assert.match(t, /\| `architecture\.nodes\[\]\.style` \(schéma d'architecture\) \| `purple`, `blue`, `teal`, `coral`, `amber`, `gray` \|/);
    const limites = chargerLimites();
    for (const c of limites.champs) assert.match(t, new RegExp(`\\| \`${c.champ.replace(/[[\]]/g, '\\$&')}\` \\|[^\\n]*\\| ${c.max_caracteres} \\|`), `limite de ${c.champ} absente ou fausse`);
    assert.ok(t.includes(`au plus ${limites.mots_par_phrase.max} mots`));
    assert.ok(t.includes(`daté du ${limites.date}`));
    assert.match(t, /### Groupe G1 — Cadrage, architecture et sécurité/);
    assert.match(t, /\| D17 \| /, 'les 18 dimensions sont nommées');
    assert.match(t, /`conforme`, `partiel`, `non_conforme`, `sans_objet`, `a_evaluer`/);
    assert.ok(t.includes('--groupe <identifiant du groupe>'), 'la commande de contrôle que l\'agent joue avant de rendre');
  });
});

test('TF-3269 rouge — le contrat n\'est pas rendu pour un plan invalide', () => {
  avec((e) => { e.plan.groupes[0].dimensions = ['D00', 'D99']; }, (e) => {
    const sortie = path.join(e.dir, 'CONTRAT-INSTRUCTION.md');
    const r = jouer(CONTRAT, [path.join(e.dir, 'plan.json'), '--out', sortie]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /dimension « D99 », inconnue du référentiel/);
    assert.ok(!fs.existsSync(sortie));
  });
});

test('TF-3269 — usage : --help dit l\'usage (0), une option comme première valeur est refusée (2) sans rien créer', () => {
  for (const script of [ASSEMBLER, CONTRAT]) {
    const h = jouer(script, ['--help']);
    assert.equal(h.status, 0);
    assert.match(h.stdout, /Usage: node tools\//);
    const x = jouer(script, ['--tenant']);
    assert.equal(x.status, 2);
  }
});
