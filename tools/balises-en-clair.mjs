// AuditCore — une balise HTML affichée EN CLAIR dans le rapport se refuse (TF-3212).
//
// LE FAIT, relevé le 14/12/2026. Le rapport d'audit d'un produit (indice 20261214a) est sorti avec les trois portes au vert ;
// le porteur y a vu 426 balises HTML en clair, par exemple « <ul><li><strong>Cas d'usage</strong> », dans le périmètre de
// D00 et dans les notes pour l'autorité de décision des 18 dimensions. Le contrat d'instruction du produit autorisait le HTML
// dans `resume` et `note_da_bullets`, que le gabarit échappait ; aucune porte ne lisait le texte tel qu'il s'affiche.
//
// CE QUE CE MODULE REFUSE. Dans le texte LU (balises réelles retirées, entités décodées), un balisage de mise en forme écrit
// en clair :
//   · une fermante d'un élément de mise en forme ou de structure (« </strong> », « </li> », « </p> ») ;
//   · une ouvrante de ces éléments qui porte un attribut (« <ul class="pb-sublist"> », « <a href="…"> ») ;
//   · un saut écrit en balise (« <br> », « <br/> », « <hr> ») ;
//   · une ouvrante nue de strong ou de em, qu'aucun texte ne prend pour paramètre.
//
// CE QU'IL LAISSE PASSER, à dessein : un contrôle qui refuserait un texte juste serait désactivé.
//   · l'ouvrante nue d'un nom qui sert de paramètre ou d'objet d'un constat : « --branch <b> » (2 occurrences légitimes dans
//     l'indice b du même rapport), « <p> », « <code> », « <table> », « <h1> », « <div> », « <période> » ;
//   · les éléments qu'un audit cite comme matière, jamais comme mise en forme : « <script> », « <img> », « <input> » ;
//   · une citation : le contenu d'un élément code, pre, kbd ou samp, et un segment entre accents graves (« `</div>` »).
//
// CE QU'IL NE JUGE PAS : les attributs (title, data-tip, aria-label, que la bulle affiche au survol) ; le texte des scripts et
// des blocs de données ; une ouvrante nue seule d'un nom de la première liste (« <ul> » sans fermante) ; une balise écrite
// sans chevrons (« la balise strong »).

/** Éléments de mise en forme ou de structure : leur fermante, ou leur ouvrante avec attribut, écrite en clair est une fuite. */
export const BALISES_MISE_EN_FORME = ['strong', 'em', 'b', 'i', 'u', 's', 'code', 'pre', 'p', 'br', 'hr', 'span', 'div', 'a',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'small', 'mark', 'sub', 'sup', 'q',
  'del', 'ins', 'abbr', 'cite', 'table', 'thead', 'tbody', 'tr', 'th', 'td'];
/** Ouvrantes nues refusées : celles qu'aucun texte n'écrit comme paramètre ni ne cite comme objet d'un constat. */
export const OUVRANTES_NUES_REFUSEES = ['strong', 'em'];

const NOMS = BALISES_MISE_EN_FORME.join('|');
const MOTIFS = [
  new RegExp(`</(?:${NOMS})\\s*>`, 'gi'),
  new RegExp(`<(?:${NOMS})\\s+[a-z][\\w:-]*\\s*=[^<>]*>`, 'gi'),
  /<(?:br|hr)\s*\/?>/gi,
  new RegExp(`<(?:${OUVRANTES_NUES_REFUSEES.join('|')})>`, 'gi'),
];
const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decoder = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (e, c) => {
  if (c[0] === '#') { const n = c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10); return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : e; }
  return ENTITES[c.toLowerCase()] ?? e;
});

/**
 * Le texte qu'un lecteur lit dans un fragment HTML : commentaires, scripts, styles et citations de code retirés, chaque balise
 * réelle remplacée par une fin de ligne (deux nœuds de texte ne se recollent pas), entités décodées en une passe.
 */
export function texteLu(html) {
  return decoder(String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '\n')
    .replace(/<(script|style|template|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '\n')
    .replace(/<(code|pre|kbd|samp)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '\n'));
}

const extrait = (texte, index, n) => texte.slice(Math.max(0, index - 20), index + n + 20).replace(/\s+/g, ' ').trim();

/**
 * Les balises en clair d'un texte DÉJÀ LU (une valeur en texte brut, ou la sortie de texteLu) : { total, balises[], exemples[] }.
 * `balises` porte au plus `max` formes distinctes, `exemples` au plus `max` extraits ; le total est dit à côté, jamais borné.
 */
export function balisesDansTexte(texte, { max = 3 } = {}) {
  const t = String(texte ?? '').replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));   // une citation entre accents graves est voulue
  const trouvees = [];
  for (const re of MOTIFS) for (const m of t.matchAll(re)) trouvees.push(m);
  trouvees.sort((a, b) => a.index - b.index);
  const balises = [...new Set(trouvees.map((m) => m[0]))].slice(0, max);
  const exemples = [];
  for (const m of trouvees) if (exemples.length < max && (!exemples.length || m.index - exemples[exemples.length - 1].index >= 40)) exemples.push(m);
  return { total: trouvees.length, balises, exemples: exemples.map((m) => `« ${extrait(t, m.index, m[0].length)} »`) };
}

/** Les balises en clair du rendu d'un rapport (fichier HTML entier). */
export const balisesEnClair = (html, opts) => balisesDansTexte(texteLu(html), opts);

/** Le message d'erreur de la porte de rendu. */
export function messageBalisesEnClair(s) {
  return `${s.total} balise(s) HTML affichée(s) en clair repérée(s) dans le rendu (${s.balises.map((b) => `« ${b} »`).join(', ')} ; ex. ${s.exemples.join(' ')}) — `
    + 'un champ rendu en texte brut a reçu du HTML : écrire le texte sans balise, porter la mise en forme par un champ à HTML inline '
    + '(perimeter_bullets, note_da_bullets), ou citer la balise entre accents graves (TF-3212)';
}
