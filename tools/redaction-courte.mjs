// AuditCore — les textes rédigés du rapport d'audit restent courts (TF-3214).
//
// LE FAIT, relevé le 14/12/2026. Le porteur a refusé les textes du rapport d'audit d'un produit (indice 20261214b) que les
// trois portes déclaraient diffusable : le périmètre de D00 en un paragraphe de 3 817 caractères, des constats jusqu'à 1 073
// caractères, des phrases de 74 mots, des notes pour l'autorité de décision de 874 caractères. Aucune porte ne jugeait la
// longueur d'un texte rédigé : le porteur était le seul contrôle de lisibilité.
//
// CE QUE CE MODULE JUGE : la longueur, en caractères du texte affiché, de chaque champ que le référentiel limite, et le nombre
// de mots de chaque phrase des champs qu'il nomme. Les limites ne sont pas dans le code : elles sont une donnée datée et
// sourcée (loi 4 de la Factory), deliverables/templates/limites-redaction.json, relue à chaque appel.
//
// CE QU'IL NE JUGE PAS : ce que le référentiel déclare à son `non_juge`, d'abord qu'un texte raccourci n'ajoute aucun fait.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlInlineModele, phrases, CHAMPS_HTML_INLINE } from './rapport-poc-to-prod.mjs';

export const REFERENTIEL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'deliverables', 'templates', 'limites-redaction.json');
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CHEMIN = /^[a-z_]+(\[\])?(\.[a-z_]+(\[\])?)*$/;

/** Les défauts de forme d'un référentiel, vide s'il est conforme : daté, sourcé, chaque limite entière et rattachée à une source. */
export function validerLimites(r) {
  const d = [];
  if (!DATE.test(r?.date ?? '')) d.push('date absente ou hors de la forme AAAA-MM-JJ');
  const ids = new Set();
  if (!Array.isArray(r?.sources) || !r.sources.length) d.push('aucune source');
  else for (const s of r.sources) {
    if (!s?.id || !s?.titre) d.push('source sans id ou sans titre');
    else ids.add(s.id);
    if (!DATE.test(s?.lu_le ?? '')) d.push(`source ${s?.id ?? '?'} sans date de lecture (lu_le)`);
  }
  const cite = (qui, src) => {
    if (!Array.isArray(src) || !src.length) d.push(`${qui} ne cite aucune source`);
    else for (const x of src) if (!ids.has(x)) d.push(`${qui} cite une source inconnue (${x})`);
  };
  if (!Array.isArray(r?.champs) || !r.champs.length) d.push('aucun champ limité');
  else for (const c of r.champs) {
    if (!CHEMIN.test(c?.champ ?? '')) d.push(`champ hors forme (${c?.champ})`);
    if (!(Number.isInteger(c?.max_caracteres) && c.max_caracteres > 0)) d.push(`${c?.champ} : max_caracteres doit être un entier positif`);
    if (c?.unite !== undefined && c.unite !== 'phrase') d.push(`${c?.champ} : unité inconnue (${c.unite})`);
    cite(c?.champ ?? 'champ', c?.sources);
  }
  const m = r?.mots_par_phrase;
  if (!(Number.isInteger(m?.max) && m.max > 0)) d.push('mots_par_phrase.max doit être un entier positif');
  else {
    cite('mots_par_phrase', m.sources);
    for (const c of m.champs ?? []) if (!CHEMIN.test(c)) d.push(`mots_par_phrase : champ hors forme (${c})`);
  }
  if (!Array.isArray(r?.non_juge) || !r.non_juge.length) d.push('non_juge absent : ce que la règle ne juge pas se déclare');
  return d;
}

/** Charge et valide le référentiel ; lève une erreur qui nomme chaque défaut. */
export function chargerLimites(fichier = REFERENTIEL) {
  const r = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  const defauts = validerLimites(r);
  if (defauts.length) throw new Error(`référentiel de rédaction invalide (${fichier}) : ${defauts.join(' ; ')}`);
  return r;
}

const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"' };
/** Le texte qu'affiche un HTML inline filtré : balises retirées, entités décodées, blancs ramenés à un seul. */
const texteAffiche = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot);/gi, (e, c) => {
  if (c[0] !== '#') return ENTITES[c.toLowerCase()];
  const n = c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : e;
}).replace(/\s+/g, ' ').trim();

/**
 * Les valeurs d'un champ décrit par un chemin (« dimensions[].note_da_bullets[] ») : [{ chemin, texte }], où `chemin` nomme
 * l'élément (« dimensions[D00].note_da_bullets[1] ») et `texte` est le texte affiché. Une valeur qui n'est pas une chaîne est ignorée.
 */
export function valeursDuChamp(data, champ) {
  const parties = champ.split('.');
  let courants = [{ chemin: '', v: data }];
  for (const p of parties) {
    const liste = p.endsWith('[]'), cle = liste ? p.slice(0, -2) : p;
    const suivants = [];
    for (const { chemin, v } of courants) {
      const x = v?.[cle], ici = chemin ? `${chemin}.${cle}` : cle;
      if (liste) { if (Array.isArray(x)) x.forEach((e, i) => suivants.push({ chemin: `${ici}[${typeof e?.id === 'string' ? e.id : i}]`, v: e })); }
      else if (x !== undefined && x !== null) suivants.push({ chemin: ici, v: x });
    }
    courants = suivants;
  }
  const html = CHAMPS_HTML_INLINE.includes(parties[parties.length - 1].replace(/\[\]$/, ''));
  return courants.filter(({ v }) => typeof v === 'string')
    .map(({ chemin, v }) => ({ chemin, texte: html ? texteAffiche(htmlInlineModele(v)) : v.trim() }));
}

/** Les mots d'une phrase : les groupes sans espace qui portent au moins une lettre ou un chiffre. */
export const compterMots = (phrase) => String(phrase).split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length;

/** Juge les données : { depassements[], phrasesLongues[], textes } (textes = unités jugées en longueur). */
export function jugerRedaction(data, limites) {
  const depassements = [], phrasesLongues = [];
  let textes = 0;
  for (const c of limites.champs) for (const { chemin, texte } of valeursDuChamp(data, c.champ)) {
    const unites = c.unite === 'phrase' ? phrases(texte) : [texte];
    unites.forEach((u, i) => {
      textes++;
      const n = [...u].length;
      if (n > c.max_caracteres) depassements.push({ chemin: unites.length > 1 ? `${chemin}, phrase ${i + 1}` : chemin, libelle: c.libelle ?? c.champ, longueur: n, max: c.max_caracteres });
    });
  }
  const m = limites.mots_par_phrase;
  for (const champ of m.champs ?? []) for (const { chemin, texte } of valeursDuChamp(data, champ)) {
    phrases(texte).forEach((p, i) => {
      const n = compterMots(p);
      if (n > m.max) phrasesLongues.push({ chemin, rang: i + 1, mots: n, debut: p.slice(0, 50) });
    });
  }
  return { depassements, phrasesLongues, textes };
}

const cinq = (liste, f) => `${liste.slice(0, 5).map(f).join(' ; ')}${liste.length > 5 ? ` ; … ${liste.length - 5} autre(s)` : ''}`;
/** Le message d'erreur du vérificateur de données. */
export function messageRedaction(r, limites) {
  const parties = [];
  if (r.depassements.length) parties.push(`${r.depassements.length} texte(s) au-delà de leur limite (${cinq(r.depassements, (x) => `${x.chemin} : ${x.longueur} caractères pour ${x.max}, ${x.libelle}`)})`);
  if (r.phrasesLongues.length) parties.push(`${r.phrasesLongues.length} phrase(s) de plus de ${limites.mots_par_phrase.max} mots (${cinq(r.phrasesLongues, (x) => `${x.chemin}, phrase ${x.rang} : ${x.mots} mots, « ${x.debut}… »`)})`);
  return `rédaction courte : ${parties.join(' ; ')} — raccourcir sans ajouter de fait ; limites du ${limites.date}, `
    + 'deliverables/templates/limites-redaction.json (TF-3214)';
}
