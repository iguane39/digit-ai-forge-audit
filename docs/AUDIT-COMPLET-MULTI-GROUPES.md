# Audit complet par groupes de contrôles — contrat d'instruction et assembleur

> **Audience** : la session qui conduit un audit complet en confiant les 18 dimensions à plusieurs agents, un groupe par agent.
> **Ce que ce document fait** : nommer les deux outils de la forge qui évitent à chaque produit de réécrire le contrat des agents et
> l'assembleur de `rapport-data.json`. Il référence les outils, il n'en duplique pas la logique : si une commande et ce texte divergent,
> l'outil fait foi.
> **Origine** : TF-3269, retour RT-172 du lot « Produit-82 - RETOURS - 20261216a ». Le 16/12/2026, un audit complet a dû réécrire le
> contrat d'instruction des groupes, l'assembleur, la fusion de 5 constats en doublon et la dérivation des analyses ; un autre produit
> l'avait fait le 14/12. Le contrat écrit à la main proposait les styles `purple` et `amber` pour les tables du modèle de données, hors
> de la palette du canevas.

## 1. Le plan des groupes

Un fichier `groupes.json` confie chaque dimension du référentiel (`core/dimensions/dimensions.yaml`, 18 dimensions) à **un** groupe :

```json
{ "groupes": [
  { "id": "G1", "libelle": "Cadrage, architecture et sécurité", "dimensions": ["D00", "D01", "D02", "D03", "D04"] },
  { "id": "G2", "libelle": "Données, qualité et exploitation", "dimensions": ["D05", "D06", "D07", "D08", "D09", "D10", "D11", "D12", "D13", "D14", "D15", "D16", "D17"] }
] }
```

Une dimension sans groupe n'est instruite par personne ; confiée à 2 groupes, elle est notée en double. Le plan est refusé dans les 2 cas.
Rangement conseillé dans l'espace d'audit que crée `tools/init-audit-workspace.mjs` : le plan et le contrat dans `input/00 - Cadrage/`,
les sorties des groupes dans `output/03 - Scans & preuves/groupes/`.

## 2. Le contrat d'instruction — `tools/build-contrat-instruction.mjs`

```bash
node tools/build-contrat-instruction.mjs "input/00 - Cadrage/groupes.json" --out "input/00 - Cadrage/CONTRAT-INSTRUCTION.md"
```

Rend le gabarit `deliverables/templates/prompt-instruction-groupes.template.md` : le rôle de l'agent, ses dimensions, la forme JSON
attendue (`core/schemas/sortie-groupe.schema.json`), la palette de styles autorisée, les limites de rédaction et la commande de contrôle
à jouer avant de rendre la main. La palette, les limites, les verdicts et les dimensions sont **relus aux sources de la forge** à chaque
rendu : le canevas du modèle de données (`tools/canevas-modele-donnees.mjs`), `deliverables/templates/limites-redaction.json`,
`core/dimensions/dimensions.yaml`. Le contrat ne tient aucune seconde copie qui puisse dériver.

Chaque agent reçoit le contrat, l'identifiant de son groupe et le dépôt audité, et écrit **un seul fichier** `<id>.json`. Avant de rendre
la main, il joue :

```bash
node tools/build-rapport-data.mjs "input/00 - Cadrage/groupes.json" --sorties "output/03 - Scans & preuves/groupes" --groupe G1
```

Exit 0 exigé ; le refus nomme le groupe, le champ et le motif.

## 3. L'assembleur — `tools/build-rapport-data.mjs`

Une fois toutes les sorties rendues, la session écrit le **socle** (`socle.json` : `titre`, `projet`, `date`, `indice`, `auditeur`,
`gate`, `syntheses`, `reprise`, `moteur_audit_llm` — tout ce que les groupes n'écrivent pas) puis :

```bash
node tools/build-rapport-data.mjs groupes.json --sorties <dossier des sorties> --socle socle.json --out rapport-data.json \
  [--fusions fusions.json] [--journal journal-assemblage.json] [--tenant <tenant.yaml>] [--depot <racine du dépôt audité>]
```

1. **Chaque sortie est jugée à son arrivée** : forme (schéma), dimensions du groupe (toutes, et aucune autre), dimension des constats et
   des actions, palette de styles, longueur des textes rédigés (`limites-redaction.json`). Tous les défauts de tous les groupes sont
   listés d'un coup.
2. **Fusion** : dimensions dans l'ordre du référentiel ; règles (une règle évaluée par 2 groupes avec des résultats différents est une erreur) ; constats ;
   actions ; analyses, composants et tests (une ligne identique ne compte qu'une fois) ; `db_schema` et `architecture` réunis par
   identifiant.
3. **Doublons de constats** : un constat de même titre qu'un autre (accents, casse et ponctuation ignorés) est retiré quand il vise la
   même dimension **ou** cite une même preuve. Le constat gardé reprend les preuves et la sévérité la plus haute ; les actions qui
   visaient le constat retiré sont reportées sur lui. Un recoupement que la règle ne voit pas (titres différents) se **déclare** au
   fichier `--fusions`, avec son motif (10 caractères au moins) :
   ```json
   { "fusions": [ { "garder": "G1-C03", "retirer": ["G4-C07"], "motif": "même secret vu depuis le script de déploiement" } ] }
   ```
   Deux constats qui citent la même preuve sans être fusionnés sont signalés en avertissement (« doublon probable »).
4. **Palette** : un style de table hors `gray, blue, coral, teal, dashed`, ou de nœud d'architecture hors `purple, blue, teal, coral,
   amber, gray`, est refusé avant toute fusion, avec le groupe qui l'a écrit.
5. **Verdict** : l'assemblage est jugé par `tools/verifier-rapport.mjs` (avec `--tenant` et `--depot` s'ils sont donnés) **avant**
   d'être écrit : un rapport non diffusable n'existe jamais sous son nom définitif. `--sans-verifier` écrit un brouillon et le déclare
   non jugé, utile pour rédiger les synthèses du socle sur le résultat des groupes.

Le `--journal` consigne les fusions faites (qui est gardé, qui est retiré, pour quelle raison) : une fusion se déclare, elle ne se devine
pas en silence. Exit : 0 écrit · 1 refusé · 2 usage.

## 4. Limites : non jugé, non fait

- **Les analyses dérivées des scans** (versions d'outils, SCA, composants) : l'assembleur réunit les analyses que les groupes rendent et
  signale celles qui n'ont pas de `version_utilisee` (le rendu les refuserait, F11) ; il ne lit aucun scan.
- **Le fond des constats** : deux constats de titres différents qui décrivent le même défaut se déclarent, ils ne se devinent pas.
- **Le style des arêtes** du schéma d'architecture (`coral`, `dashed` ou trait normal) : le rendu ramène toute autre valeur au trait
  normal, et aucune liste exportée ne permet de la juger sans la recopier.
- **Les synthèses, la gate et l'en-tête** : ils s'écrivent au socle, après lecture des groupes ; `verifier-rapport` les exige.

Recette : `node --test tests/oracles/rapport-data-groupes.test.mjs` (cas vert : 2 groupes fusionnés, un doublon retiré ; cas rouges :
style hors palette, sortie de groupe invalide, plan incomplet, assemblage refusé par `verifier-rapport`).
