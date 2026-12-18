// AuditCore — audit complet multi-groupes : plan des groupes, jugement de la sortie d'un groupe, fusion en rapport-data.json (TF-3269).
//
// LE FAIT. Le 16/12/2026 (lot « Produit-82 - RETOURS - 20261216a », RT-172), l'audit complet d'un produit a dû réécrire le contrat
// d'instruction des groupes, l'assembleur de rapport-data.json, la fusion de 5 constats en doublon entre groupes et la dérivation des
// analyses depuis les scans ; un autre produit l'avait fait le 14/12. Le contrat écrit à la main proposait les styles « purple » et
// « amber », hors de la palette du canevas : verifier-rapport les a refusés après coup.
//
// CE QUE CE MODULE PORTE, ET CE QU'IL NE RECOPIE PAS. La palette de styles vient de canevas-modele-donnees.mjs (tables du modèle de
// données) et de ses jetons de couleur (nœuds du schéma d'architecture) ; les limites de rédaction, de tools/redaction-courte.mjs et du
// référentiel deliverables/templates/limites-redaction.json ; les dimensions, de core/dimensions/dimensions.yaml ; la forme d'une sortie
// de groupe, de core/schemas/sortie-groupe.schema.json ; le verdict final, de tools/verifier-rapport.mjs. Le module ne tient aucune
// seconde copie de ces valeurs : ce qu'il ajoute, c'est le plan, la fusion et la déclaration de ce qui a été fusionné.
//
// CE QU'IL NE JUGE PAS : le fond des constats (une fusion par titre identique ne dit pas que deux constats de titres différents sont
// distincts : ce cas se déclare, `fusions` d'un fichier de fusions, et les preuves communes sont signalées en avertissement) ; le style
// des arêtes du schéma d'architecture (le rendu ramène toute valeur autre que « coral » ou « dashed » au trait normal, sans liste
// exportée à lire) ; le lien entre une action et la règle qu'elle couvre (verifier-rapport, contrôle 10).
import fs from 'node:fs';
import Ajv from 'ajv';
import { rel, loadJson, loadYaml } from './lib.mjs';
import { STYLES_CANEVAS, JETONS } from './canevas-modele-donnees.mjs';
import { chargerLimites, jugerRedaction, messageRedaction } from './redaction-courte.mjs';

/** Les champs de rapport-data.json que les groupes écrivent, et que l'assembleur fusionne. Tout autre champ est celui du socle. */
export const CHAMPS_DE_GROUPE = ['dimensions', 'regles', 'constats', 'actions', 'analyses', 'composants', 'tests', 'db_schema', 'architecture'];

/** Styles d'une table du modèle de données : ceux que le canevas sait rendre (verifier-rapport les exige, contrôle 8). */
export const STYLES_TABLES = STYLES_CANEVAS;
/** Styles d'un nœud du schéma d'architecture : les familles de jetons `--c-<famille>-bg` du canevas, comme schema-architecture.mjs. */
export const STYLES_NOEUDS = [...new Set(Object.keys(JETONS).map((k) => /^--c-([a-z]+)-bg$/.exec(k)?.[1]).filter(Boolean))];

const SEVERITES = ['mineur', 'standard', 'majeur', 'bloquant', 'critique', 'fatal'];

/** Les dimensions du référentiel, dans l'ordre du référentiel. */
export const dimensionsCore = () => loadYaml(rel('core', 'dimensions', 'dimensions.yaml')).dimensions.map((d) => ({ id: d.id, label: d.label }));

const nettoyer = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const refDePreuve = (p) => (typeof p === 'string' ? p : String(p?.ref ?? canon(p))).trim();
const rang = (s) => SEVERITES.indexOf(String(s ?? '').toLowerCase());
const sansDoublon = (liste, cle = canon) => { const vus = new Set(); return liste.filter((x) => (vus.has(cle(x)) ? false : vus.add(cle(x)))); };

// ── le plan des groupes ──────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Les défauts d'un plan { groupes: [{ id, libelle, dimensions[] }] } : identifiants uniques, dimensions connues du référentiel,
 * chaque dimension du référentiel confiée à UN groupe et un seul (une dimension sans groupe n'est instruite par personne ; confiée à
 * deux, elle est notée deux fois).
 */
export function validerPlan(plan, dimensions = dimensionsCore()) {
  const d = [];
  const connues = new Set(dimensions.map((x) => x.id));
  if (!Array.isArray(plan?.groupes) || !plan.groupes.length) return ['plan : « groupes » absent ou vide'];
  const ids = new Set(), prises = new Map();
  for (const g of plan.groupes) {
    if (!/^[A-Za-z0-9_-]+$/.test(g?.id ?? '')) { d.push(`plan : identifiant de groupe absent ou hors de la forme [A-Za-z0-9_-] (${JSON.stringify(g?.id)})`); continue; }
    if (ids.has(g.id)) d.push(`plan : groupe ${g.id} déclaré deux fois`);
    ids.add(g.id);
    if (!String(g.libelle ?? '').trim()) d.push(`plan : groupe ${g.id} sans libellé`);
    if (!Array.isArray(g.dimensions) || !g.dimensions.length) { d.push(`plan : groupe ${g.id} sans dimension`); continue; }
    for (const dim of g.dimensions) {
      if (!connues.has(dim)) d.push(`plan : groupe ${g.id} nomme la dimension « ${dim} », inconnue du référentiel`);
      else if (prises.has(dim)) d.push(`plan : dimension ${dim} confiée à deux groupes (${prises.get(dim)} et ${g.id})`);
      else prises.set(dim, g.id);
    }
  }
  for (const { id } of dimensions) if (!prises.has(id)) d.push(`plan : dimension ${id} confiée à aucun groupe`);
  return d;
}

export function chargerPlan(fichier) {
  let plan;
  try { plan = loadJson(fichier); } catch (e) { return { plan: null, erreurs: [`plan illisible (${fichier}) : ${e.message}`] }; }
  const erreurs = validerPlan(plan);
  return { plan, erreurs };
}

// ── la sortie d'un groupe ────────────────────────────────────────────────────────────────────────────────────────────────────
let _validateur = null;
const validateurSchema = () => {
  if (!_validateur) _validateur = new Ajv({ allErrors: true, strict: false }).compile(loadJson(rel('core', 'schemas', 'sortie-groupe.schema.json')));
  return _validateur;
};

/** Les styles hors palette d'une sortie (ou d'un rapport) : tables du modèle de données et nœuds du schéma d'architecture. */
export function stylesHorsPalette(data, qui = '') {
  const d = [], p = qui ? `${qui} : ` : '';
  for (const t of data.db_schema?.tables ?? [])
    if (t.style !== undefined && !STYLES_TABLES.includes(t.style))
      d.push(`${p}db_schema table ${t.id} : style « ${t.style} » hors palette (${STYLES_TABLES.join(', ')}) — retirer l'attribut déclare franchement que la table n'est pas classée ; une valeur fausse le cache`);
  for (const n of data.architecture?.nodes ?? [])
    if (n.style !== undefined && !STYLES_NOEUDS.includes(n.style))
      d.push(`${p}architecture nœud ${n.id} : style « ${n.style} » hors palette (${STYLES_NOEUDS.join(', ')}) — le rendu le ramènerait au gris`);
  return d;
}

/**
 * Les défauts de la sortie d'un groupe, vides si elle est valide : forme (schéma), identifiant, dimensions du groupe (toutes là, aucune
 * autre), dimension des constats et des actions, palette, longueur des textes rédigés.
 */
export function validerSortie(sortie, groupe) {
  const qui = `groupe ${groupe.id}`, d = [];
  const valide = validateurSchema();
  if (!valide(sortie)) for (const e of valide.errors.slice(0, 8)) d.push(`${qui} : sortie invalide au schéma (${e.instancePath || '/'} ${e.message})`);
  if (valide.errors?.length > 8) d.push(`${qui} : … ${valide.errors.length - 8} autre(s) défaut(s) de forme`);
  if (!sortie || typeof sortie !== 'object') return d;
  if (sortie.groupe !== undefined && sortie.groupe !== groupe.id) d.push(`${qui} : la sortie se déclare du groupe « ${sortie.groupe} »`);
  const siens = new Set(groupe.dimensions);
  const rendues = new Set((Array.isArray(sortie.dimensions) ? sortie.dimensions : []).map((x) => x?.id));
  for (const id of rendues) if (id && !siens.has(id)) d.push(`${qui} : la dimension ${id} n'est pas de ce groupe (${groupe.dimensions.join(', ')})`);
  for (const id of siens) if (!rendues.has(id)) d.push(`${qui} : la dimension ${id} du groupe n'est pas rendue (une dimension sans objet se rend avec applicability « off » et son motif)`);
  for (const c of Array.isArray(sortie.constats) ? sortie.constats : [])
    if (c?.dimension && !siens.has(c.dimension)) d.push(`${qui} : le constat « ${c.titre} » vise la dimension ${c.dimension}, hors de ce groupe`);
  for (const a of Array.isArray(sortie.actions) ? sortie.actions : [])
    if (a?.dimension && !siens.has(a.dimension)) d.push(`${qui} : l'action « ${a.titre} » vise la dimension ${a.dimension}, hors de ce groupe`);
  d.push(...stylesHorsPalette(sortie, qui));
  try {
    const limites = chargerLimites();
    const r = jugerRedaction(sortie, limites);
    if (r.depassements.length || r.phrasesLongues.length) d.push(`${qui} : ${messageRedaction(r, limites)}`);
  } catch (e) { d.push(`${qui} : limites de rédaction illisibles (${e.message})`); }
  return d;
}

// ── la fusion ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Les défauts d'un fichier de fusions déclarées { fusions: [{ garder, retirer[], motif }] }. */
export function validerFusions(f) {
  const d = [];
  if (!Array.isArray(f?.fusions)) return ['fusions : « fusions » absent (liste de { garder, retirer[], motif })'];
  f.fusions.forEach((x, i) => {
    const n = `fusions[${i}]`;
    if (!x?.garder || typeof x.garder !== 'string') d.push(`${n} : « garder » absent`);
    if (!Array.isArray(x?.retirer) || !x.retirer.length) d.push(`${n} : « retirer » absent ou vide`);
    else if (x.retirer.includes(x.garder)) d.push(`${n} : « ${x.garder} » ne peut pas se retirer lui-même`);
    if (String(x?.motif ?? '').trim().length < 10) d.push(`${n} : « motif » de 10 caractères au moins — une fusion se déclare avec sa raison`);
  });
  return d;
}

function absorber(survivant, absorbe, raison, journal) {
  const s = survivant.c, a = absorbe.c;
  s.preuves = sansDoublon([...(s.preuves ?? []), ...(a.preuves ?? [])], refDePreuve);
  if (rang(a.severite) > rang(s.severite)) s.severite = a.severite;
  for (const k of ['desc', 'dimension']) if (s[k] === undefined && a[k] !== undefined) s[k] = a[k];
  absorbe.absorbe = survivant;
  survivant.fusionnes.push(...[a.id ?? a.titre, ...absorbe.fusionnes]);
  journal.push({ garde: s.id ?? s.titre, retire: [a.id ?? a.titre, ...absorbe.fusionnes], groupes: [survivant.groupe, absorbe.groupe], raison });
}
const racine = (it) => { let x = it; while (x.absorbe) x = x.absorbe; return x; };

/**
 * Fusionne les sorties des groupes (déjà jugées) en un rapport-data.json : { data, journal, avertissements, erreurs }.
 *  - constats : même titre (accents, casse et ponctuation ignorés) ET même dimension ou preuve commune = un constat ; fusions déclarées
 *    en plus ; les références des actions vers un constat retiré sont reportées sur le constat gardé ;
 *  - actions : même titre ET même constat (à défaut, même dimension) = une action (règles couvertes et ADR réunies) ;
 *  - règles : une règle évaluée deux fois avec des verdicts différents est une erreur ; deux fois à l'identique, une seule ;
 *  - analyses, composants, tests : les lignes identiques ne comptent qu'une fois ;
 *  - db_schema et architecture : réunis par identifiant (bande, table, nœud) ; deux descriptions différentes d'un même identifiant sont une erreur.
 */
export function fusionner({ plan, sorties, socle = {}, fusions = [], dimensions = dimensionsCore() }) {
  const erreurs = [], avertissements = [];
  const journal = { fusions: [], actions_fusionnees: [] };
  for (const k of Object.keys(socle)) if (CHAMPS_DE_GROUPE.includes(k)) erreurs.push(`socle : « ${k} » est un champ de groupe, le socle ne porte que l'en-tête, la gate, les synthèses et la reprise`);

  // constats
  const items = [];
  for (const g of plan.groupes) for (const c of sorties[g.id]?.constats ?? []) items.push({ c: structuredClone(c), groupe: g.id, fusionnes: [], absorbe: null });
  const parId = new Map();
  for (const it of items) if (it.c.id !== undefined) {
    if (parId.has(it.c.id)) erreurs.push(`constat ${it.c.id} porté par les groupes ${parId.get(it.c.id).groupe} et ${it.groupe} — identifiants uniques (convention « <groupe>-C<nn> »)`);
    else parId.set(it.c.id, it);
  }
  for (const [i, f] of fusions.entries()) {
    const garde = parId.get(f.garder);
    if (!garde) { erreurs.push(`fusions[${i}] : « ${f.garder} » ne désigne aucun constat`); continue; }
    for (const r of f.retirer) {
      const ret = parId.get(r);
      if (!ret) erreurs.push(`fusions[${i}] : « ${r} » ne désigne aucun constat`);
      else if (racine(ret) === racine(garde)) avertissements.push(`fusions[${i}] : « ${r} » déjà fusionné avec « ${f.garder} »`);
      else absorber(racine(garde), racine(ret), `fusion déclarée : ${f.motif.trim()}`, journal.fusions);
    }
  }
  const parTitre = new Map();   // titre nettoyé → constats gardés de ce titre
  const partagent = (x, y) => (x.preuves ?? []).some((p) => (y.preuves ?? []).some((q) => refDePreuve(p) === refDePreuve(q)));
  for (const it of items) {
    if (it.absorbe) continue;
    const t = nettoyer(it.c.titre), memes = (parTitre.get(t) ?? []).filter((x) => !x.absorbe);
    const meme = memes.find((x) => (x.c.dimension ?? '') === (it.c.dimension ?? ''));
    const commun = memes.find((x) => partagent(x.c, it.c));
    if (meme || commun) absorber(racine(meme ?? commun), it, meme ? 'même titre, même dimension' : 'même titre, preuve commune', journal.fusions);
    else {
      if (memes.length) avertissements.push(`constats « ${it.c.titre} » : même titre, dimensions différentes (${[...memes, it].map((x) => x.c.dimension ?? '?').join(', ')}) et aucune preuve commune — gardés distincts`);
      parTitre.set(t, [...memes, it]);
    }
  }
  const constats = items.filter((it) => !it.absorbe).map((it) => it.c);
  const renvoi = new Map();   // ancien identifiant ou titre → référence du constat gardé
  for (const it of items) if (it.absorbe) {
    const garde = racine(it).c, ref = garde.id ?? garde.titre;
    if (it.c.id !== undefined) renvoi.set(it.c.id, ref);
    if (it.c.titre !== garde.titre && !constats.some((c) => c.titre === it.c.titre)) renvoi.set(it.c.titre, ref);
  }

  // actions
  const actions = [];
  const parCle = new Map();
  for (const g of plan.groupes) for (const a0 of sorties[g.id]?.actions ?? []) {
    const a = structuredClone(a0);
    if (a.constat_ref !== undefined && renvoi.has(a.constat_ref)) a.constat_ref = renvoi.get(a.constat_ref);
    const cle = `${a.constat_ref ?? a.dimension ?? ''}|${nettoyer(a.titre)}`;
    const deja = parCle.get(cle);
    if (!deja) { parCle.set(cle, a); actions.push(a); continue; }
    for (const k of ['adr', 'couvre']) if (a[k] || deja[k]) deja[k] = sansDoublon([...(deja[k] ?? []), ...(a[k] ?? [])], (x) => x);
    for (const k of Object.keys(a)) if (deja[k] === undefined) deja[k] = a[k];
    journal.actions_fusionnees.push({ garde: deja.id ?? deja.titre, retire: a.id ?? a.titre, groupe: g.id, raison: 'même constat (ou même dimension) et même titre' });
  }

  // règles
  const regles = [], reglesParId = new Map();
  for (const g of plan.groupes) for (const r of sorties[g.id]?.regles ?? []) {
    const vue = reglesParId.get(r.id);
    if (!vue) { reglesParId.set(r.id, { r, groupe: g.id }); regles.push(r); }
    else if (canon(vue.r) !== canon(r)) erreurs.push(`règle ${r.id} évaluée par les groupes ${vue.groupe} et ${g.id} avec des résultats différents — une règle a un seul groupe`);
  }

  // listes simples, dimensions
  const dimensionsRendues = plan.groupes.flatMap((g) => sorties[g.id]?.dimensions ?? []);
  const ordre = new Map(dimensions.map((d, i) => [d.id, i]));
  dimensionsRendues.sort((a, b) => ordre.get(a.id) - ordre.get(b.id));
  const liste = (k) => sansDoublon(plan.groupes.flatMap((g) => sorties[g.id]?.[k] ?? []));
  const analyses = liste('analyses');
  for (const a of analyses) if (!String(a.version_utilisee ?? '').trim())
    avertissements.push(`analyse « ${a.outil ?? '?'} » sans version_utilisee : verifier-forme-rapport (F11) refusera le rendu si un résultat est revendiqué`);

  // db_schema et architecture
  const reunir = (cle, parts, listes) => {
    const out = {};
    for (const [champ, id] of Object.entries(listes)) {
      const vus = new Map(), res = [];
      for (const { groupe, part } of parts) for (const x of part?.[champ] ?? []) {
        const k = id(x), vu = vus.get(k);
        if (!vu) { vus.set(k, { x, groupe }); res.push(x); }
        else if (canon(vu.x) !== canon(x)) erreurs.push(`${cle}.${champ} « ${k} » décrit différemment par les groupes ${vu.groupe} et ${groupe}`);
      }
      if (res.length) out[champ] = res;
    }
    return out;
  };
  const partsDe = (cle) => plan.groupes.filter((g) => sorties[g.id]?.[cle]).map((g) => ({ groupe: g.id, part: sorties[g.id][cle] }));
  const db = reunir('db_schema', partsDe('db_schema'), { bandes: (x) => x.key, tables: (x) => x.id, relations: (x) => `${x.from}>${x.to}` });
  const moteurs = sansDoublon(partsDe('db_schema').map((p) => p.part.engine).filter(Boolean), (x) => x);
  if (moteurs.length > 1) erreurs.push(`db_schema.engine décrit différemment (${moteurs.join(' ; ')})`);
  if (moteurs.length) db.engine = moteurs[0];
  const arch = reunir('architecture', partsDe('architecture'), { bandes: (x) => x.key, nodes: (x) => x.id, edges: (x) => `${x.from}>${x.to}>${x.label ?? ''}` });

  // preuves communes à deux constats que rien ne fusionne : un doublon probable
  const parPreuve = new Map();
  for (const c of constats) for (const p of c.preuves ?? []) {
    const r = refDePreuve(p);
    if (/:\d+/.test(r)) parPreuve.set(r, [...(parPreuve.get(r) ?? []), c.id ?? c.titre]);
  }
  for (const [r, qui] of parPreuve) if (new Set(qui).size > 1)
    avertissements.push(`doublon probable : « ${[...new Set(qui)].join(' », « ')} » citent la même preuve ${r} — si c'est le même constat, le déclarer au fichier de fusions (--fusions)`);

  const data = { ...socle };
  data.dimensions = dimensionsRendues;
  for (const [k, v] of [['regles', regles], ['constats', constats], ['actions', actions], ['analyses', analyses], ['composants', liste('composants')], ['tests', liste('tests')]])
    if (v.length) data[k] = v;
  if (Object.keys(db).length) data.db_schema = db;
  if (Object.keys(arch).length) data.architecture = arch;
  return { data, journal, avertissements, erreurs };
}

export const lireJson = (fichier) => JSON.parse(fs.readFileSync(fichier, 'utf8').replace(/^\uFEFF/, ''));
