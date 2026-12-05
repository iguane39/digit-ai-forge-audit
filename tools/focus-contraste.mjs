// AuditCore — le jeton de focus du thème se CHOISIT pour contraster sur chaque fond (TF-2798, TF-3021).
//
// LE FAIT. Le gabarit du rapport posait `--focus-anneau: 2px solid var(--accent)`. Le thème d'un tenant dont l'accent
// est sombre et dont le bandeau (`--brand-bg`) l'est aussi rendait un anneau à 1,97:1 sur ce bandeau, et la règle T8
// d'oracle-tokens (forge-design : l'anneau tient 3:1 contre CHAQUE fond du thème, WCAG 1.4.11, RGAA 10.7) refusait tout
// rapport de ce tenant, aux trois dates du 23/11, du 26/11 et du 01/12/2026. Les données d'un audit ne peuvent pas
// corriger un thème : la correction se fait à la CONSTRUCTION du thème, ici.
//
// CE QUE FAIT CE MODULE. `choisirFocus(accent, fonds)` rend l'accent tel quel quand il tient 3:1 sur tous les fonds
// connus, sinon la teinte la plus proche de l'accent (mélange vers le noir ou vers le blanc, pas de 1 %) qui les tient
// tous. Le calcul est celui de WCAG (luminance relative, rapport (L1 + 0,05) / (L2 + 0,05)), le même que celui de la règle
// T8. Quand AUCUNE couleur ne tient 3:1 sur tous les fonds à la fois (deux fonds trop éloignés de part et d'autre du gris
// moyen), il ne ment pas : il rend `impossible: true` avec la meilleure teinte trouvée et le plus petit rapport atteint,
// et l'appelant le DIT.
//
// CE QU'IL NE FAIT PAS. Il ne juge que les couleurs en hexadécimal (#rgb, #rrggbb) : un fond ou un accent écrit autrement
// (`var(...)`, `rgb(...)`, nom de couleur) est rendu dans `nonJuges`, jamais compté comme vert.

export const SEUIL_FOCUS = 3;
/** Marge sur le seuil : un arrondi de la sortie en hexadécimal ne doit jamais ramener le rapport sous 3:1. */
const MARGE = 0.05;

/** `#rgb` ou `#rrggbb` → [r, g, b] ; `null` si la valeur n'est pas un hexadécimal. */
export function hexVersRgb(valeur) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(valeur ?? '').trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
export const rgbVersHex = (c) => '#' + c.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('').toUpperCase();

/** Luminance relative WCAG 2.x. */
export function luminance(c) {
  const l = c.map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
}
/** Rapport de contraste WCAG entre deux couleurs [r, g, b]. */
export function contraste(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const melanger = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

/**
 * Le jeton de focus pour un accent et des fonds. `fonds` : { nom: valeur } (ou liste de [nom, valeur]).
 * Rend { couleur, ajuste, impossible, plusPetitRapport, nonJuges[] } ; `couleur` est la valeur d'origine de l'accent
 * (sans la toucher) quand `ajuste` est faux.
 */
export function choisirFocus(accent, fonds, { seuil = SEUIL_FOCUS } = {}) {
  const liste = Array.isArray(fonds) ? fonds : Object.entries(fonds);
  const nonJuges = [];
  const mesures = [];
  for (const [nom, v] of liste) {
    const c = hexVersRgb(v);
    if (c) mesures.push([nom, c]); else nonJuges.push(`${nom} (${String(v).slice(0, 40)}) : valeur non hexadécimale, contraste non mesuré`);
  }
  const base = hexVersRgb(accent);
  if (!base) {
    return { couleur: accent, ajuste: false, impossible: false, plusPetitRapport: null,
      nonJuges: [`accent (${String(accent).slice(0, 40)}) : valeur non hexadécimale, anneau de focus non calculé`, ...nonJuges] };
  }
  const plusPetit = (c) => (mesures.length ? Math.min(...mesures.map(([, f]) => contraste(c, f))) : Infinity);
  const cible = seuil + MARGE;
  if (plusPetit(base) >= cible) return { couleur: accent, ajuste: false, impossible: false, plusPetitRapport: plusPetit(base), nonJuges };
  // Le plus petit déplacement qui tient : vers le noir ou vers le blanc, pas de 1 %.
  let meilleur = null;
  for (let t = 0.01; t <= 1.0001; t += 0.01) {
    for (const vers of [[0, 0, 0], [255, 255, 255]]) {
      const c = melanger(base, vers, t).map(Math.round);
      const p = plusPetit(c);
      if (p >= cible) return { couleur: rgbVersHex(c), ajuste: true, impossible: false, plusPetitRapport: p, nonJuges };
      if (!meilleur || p > meilleur.p) meilleur = { c, p };
    }
  }
  return { couleur: rgbVersHex(meilleur.c), ajuste: true, impossible: true, plusPetitRapport: meilleur.p, nonJuges };
}
