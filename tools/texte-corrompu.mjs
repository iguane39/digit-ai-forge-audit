// AuditCore — le texte corrompu par un mauvais encodage se REFUSE (TF-2797, récidive de TF-2604).
//
// LE FAIT, mesuré le 23/11/2026. Un rapport d'audit est parti avec 6 273 séquences UTF-8 relues en Windows-1252
// (2 696 dans `rapport-data.json`), vues à l'écran par le porteur : chaque lettre accentuée devenue deux caractères. Cause :
// `Get-Content` sans `-Encoding`, puis `Set-Content`, sous Windows PowerShell 5.1, sur le constructeur de données.
// `verifier-rapport` rendait 0, `verifier-rapport-html` ne voyait aucune erreur d'encodage, la porte du client et
// `oracle-caracteres-controle` rendaient PASS : aucun contrôle ne lisait le TEXTE.
//
// CE QUE CE MODULE REFUSE, et rien d'autre :
//   · une séquence de relecture : un octet de tête UTF-8 relu comme caractère Windows-1252 (U+00C3, U+00C2, U+00E2, U+00F0
//     ou U+00C5) suivi d'un octet de continuation (0x80 à 0xBF) relu lui aussi, soit un caractère de U+0080 à U+00BF ou l'un
//     des 27 caractères que Windows-1252 met à la place de 0x80 à 0x9F (euro, points de suspension, guillemets courbes…) ;
//   · U+FFFD, le caractère de remplacement : l'octet n'a pas pu être lu du tout.
//
// POURQUOI SEULEMENT CINQ OCTETS DE TÊTE. Une capitale accentuée du français suivie d'une ponctuation (« CAFÉ” », « SOCIÉTÉ… »)
// ressemble à une séquence de relecture pour tout octet de tête de C2 à DF, et un contrôle qui refuserait ce texte juste
// serait désactivé. Ces cinq têtes n'ouvrent aucun mot français ni anglais suivi d'un de ces signes ; ce sont les têtes de
// TOUT le français accentué relu (« é » = C3 A9, « à » = C3 A0, l'apostrophe courbe = E2 80 99, « » = C2 AB). Une relecture
// dont la lettre d'origine est une autre (la cédille majuscule, C3 87) garde pour tête U+00C3 : elle est attrapée par elle.
//
// CE QU'IL NE FAIT PAS. Il ne juge pas un texte dont le mauvais encodage n'a laissé aucune de ces formes (un « é » devenu
// « ? » à l'écriture en ASCII) ; il ne répare rien. Une relecture partielle d'un texte déjà corrompu une seconde fois
// (double encodage) est vue par sa première couche.

/** Les 27 caractères que Windows-1252 place à 0x80-0x9F (hors octets non définis, lus U+0081 etc. : couverts par U+0080-U+00BF). */
const CP1252_HAUT = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
/** Octet de tête relu, puis octet de continuation relu. */
export const MOTIF_RELECTURE = new RegExp(`[${[0xC2, 0xC3, 0xC5, 0xE2, 0xF0].map((c) => String.fromCharCode(c)).join('')}][\\u0080-\\u00BF${CP1252_HAUT}]`, 'g');
export const MOTIF_REMPLACEMENT = new RegExp(String.fromCharCode(0xFFFD), 'g');

const extrait = (texte, index) => texte.slice(Math.max(0, index - 12), index + 14).replace(/[\r\n\t]+/g, ' ');

/**
 * Les séquences corrompues d'un texte : { relues, remplacement, total, exemples[] }.
 * `exemples` porte au plus `max` extraits de la forme « …entourage… » ; le total est dit à côté, jamais borné.
 */
export function sequencesCorrompues(texte, { max = 3 } = {}) {
  const t = String(texte ?? '');
  const relues = [...t.matchAll(MOTIF_RELECTURE)];
  const remplacement = [...t.matchAll(MOTIF_REMPLACEMENT)];
  // Des exemples distincts : une séquence à moins de 30 caractères de la précédente retenue n'ajoute rien à la lecture.
  const tous = [...relues, ...remplacement].sort((a, b) => a.index - b.index);
  const retenus = [];
  for (const m of tous) if (retenus.length < max && (!retenus.length || m.index - retenus[retenus.length - 1].index >= 30)) retenus.push(m);
  const exemples = retenus.map((m) => `« ${extrait(t, m.index)} »`);
  return { relues: relues.length, remplacement: remplacement.length, total: relues.length + remplacement.length, exemples };
}

/**
 * Les chemins (`dimensions[3].resume`, `constats[0].titre`) des chaînes d'un JSON qui portent une séquence corrompue :
 * [{ chemin, total }], dans l'ordre de parcours, au plus `max` ; `nbChaines` dit combien de chaînes en portent au total.
 */
export function cheminsCorrompus(valeur, { max = 5 } = {}) {
  const trouves = [];
  let nbChaines = 0;
  const parcourir = (v, chemin) => {
    if (typeof v === 'string') {
      const s = sequencesCorrompues(v, { max: 0 });
      if (s.total) { nbChaines++; if (trouves.length < max) trouves.push({ chemin, total: s.total }); }
    } else if (Array.isArray(v)) v.forEach((x, i) => parcourir(x, `${chemin}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) parcourir(x, chemin ? `${chemin}.${k}` : k);
  };
  parcourir(valeur, '');
  return { chemins: trouves, nbChaines };
}

/** Le message d'erreur commun aux deux vérificateurs de rapport. */
export function messageTexteCorrompu(nomFichier, s, { chemins = null } = {}) {
  const parties = [`${s.total} séquence(s) de texte corrompu dans ${nomFichier} (${s.relues} UTF-8 relue(s) en Windows-1252, `
    + `${s.remplacement} caractère(s) de remplacement U+FFFD) — ex. ${s.exemples.join(' ')}`];
  if (chemins?.chemins.length) parties.push(`champs : ${chemins.chemins.map((c) => c.chemin).join(', ')}${chemins.nbChaines > chemins.chemins.length ? ` … (${chemins.nbChaines} champs au total)` : ''}`);
  parties.push('cause connue : lecture sans `-Encoding utf8` puis réécriture sous Windows PowerShell 5.1 (`Get-Content` / `Set-Content`) ; '
    + 'régénérer le fichier depuis sa source en UTF-8, jamais le diffuser ainsi (TF-2797)');
  return parties.join(' — ');
}
