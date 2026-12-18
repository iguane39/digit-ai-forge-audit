# AuditCore — framework d'audit & remédiation générique (by Digit-AI)

> Produit issu de l'exécution du plan [PLAN/](../PLAN/README.md) : un framework d'audit
> **agnostique** (technologies, langages, BDD, cloud), **marque-blanche** et **multi-tenant**,
> couplé à la forge [digit-ai-forge-development](https://github.com/iguane39/digit-ai-forge-development)
> pour la remédiation. Le comportement actuel du tenant de référence est reproduit par
> Le produit ne contient AUCUN tenant réel : `config/tenants/exemple/` (ACME, fictif) sert de
> base d'onboarding, et la logique de fusion est prouvée par le golden-test synthétique
> (`tests/test-golden-buckets.mjs`). L'iso-comportement d'un tenant réel (`--iso-test`) se
> rejoue dans le dépôt de son engagement.

**Version du core : 1.0.0** (SemVer — décision PADR-0005). Nom produit : **AuditCore** (PADR-0007).

## Utilisation

Cette forge ne se lance pas seule : la Factory la mobilise quand votre demande en a besoin.
Ouvrez une session Claude Code dans le dossier de votre projet et collez cette phrase, la même
pour tous les cas d'usage :

```
Utilise https://github.com/iguane39/digit-ai-factory pour ce projet
```

La Factory installe ce qui manque, cette forge comprise, puis vous demande ce que vous voulez
obtenir. Détail : [README de la Factory](https://github.com/iguane39/digit-ai-factory#utiliser-la-factory--une-seule-phrase).

## Catalogue de services

> Section proposée par la campagne « catalogues » du pilot (2026-08-13) — générée depuis
> la source unique `catalogues/catalogue.jsonl` du pilot (v1.6.0, challengée état de
> l'art le 12/08/2026). **prouvé** = preuve exécutée ; *déclaré* = méthode documentée seulement.

| Service | Intention (« je veux… ») | Point d'entrée | Statut |
|---|---|---|---|
| **Référentiel d'audit POC-to-Prod** | auditer la gouvernance et l'architecture de mon produit vers la production | `core\ (adr, controls, dimensions, invariants.json) — dépôt public MIT, marque blanche AuditCore` | prouvé (production) |
| **Oracles d'audit** | vérifier mécaniquement parcours et couverture fonctionnelle | `node oracles\smoke-parcours.mjs · node oracles\verifier-couverture-fonctionnelle.mjs` | prouvé (production) |
| **Engagement d'audit par tenant** | mener un engagement client isolé consommant le référentiel | `dépôt d'engagement privé par client, consommant le produit en submodule pinné — sur mandat humain` | prouvé (production) |
| **Policy-as-code (démonstrateur OPA)** | transformer des contrôles déclaratifs en gate exécuté sur l'IaC | `profiles\policy-as-code\ (conftest via Docker)` | prouvé (experimental) |

Le catalogue consolidé des dix forges vit chez le pilot :
[digit-ai-factory/catalogues/CATALOGUES.md](https://github.com/iguane39/digit-ai-factory/blob/main/catalogues/CATALOGUES.md).

## Arborescence

```
auditcore/
├── docs/decisions/          # ADRs du produit (PADR — décisions actées)
├── core/                    # LA couche générique invariante, versionnée
│   ├── adr/<domaine>/       # 84 ADR de principe (MADR), 10 domaines (09 UX optionnel) — + miroir EN adr-en/
│   ├── controls/            # 185 contrôles CTL-Dxx-nn (+ pack EN controls-core-v1.en.json)
│   ├── dimensions/          # 18 dimensions D00–D17, 6 familles, applicabilité par type
│   │                        #   + doctrine.yaml : thèmes de périmètre, types de preuve, livrables,
│   │                        #     barème par dimension (pack adjacent, doctrine-ecarts.md pour le reste)
│   └── schemas/             # JSON Schemas : tenant, contrôle, doctrine, actions de remédiation
├── profiles/                # packs technologiques (azure, databricks-lakehouse, powerbi, elastic, supabase, cloudflare, github,
│                             #   policy-as-code — démonstrateur OPA/Rego sur 3 contrôles, TF-0110)
├── assets/polices/          # polices INCORPORÉES au thème (@font-face base64, TF-1020) + licence
│                            #   — un tirage jugé sur son nombre de pages ne dépend plus du poste
├── config/tenants/<tenant>/ # overlays entreprise (branding, packs, aliases) — exemple = ACME fictif
├── deliverables/templates/  # gabarits des livrables (rapport, banc, matrices, + 6 nouveaux)
│                          #   gabarits-versions.json : version + empreinte de chaque gabarit ; contenu changé => version à monter (TF-1820), `node tools/verifier-gabarits.mjs --maj`
├── HERITAGE.json            # ce que ce depot a COPIE d'un depot frere (copie conforme declaree,
│                            #   source, version, empreinte) — derive mesuree par verifier-heritage
├── tools/                   # validate-config · build-theme · merge-packs · verifier · init · forge-adapter
│                            #   · build-fiche (nom date, indice alloue) · fiche-en-pdf (imprime, jamais capture)
│                            #   · canevas-modele-donnees (canevas ERD vendore, TF-0940) · verifier-heritage
└── tests/                   # fixtures invalides (validateur), test iso, exemple adaptateur forge
```

## Démarrage

```bash
node tools/validate-config.mjs config/tenants/exemple/tenant.yaml # valider un tenant
node tools/build-theme.mjs   config/tenants/exemple/tenant.yaml   # générer theme.css + en-tête
node tools/merge-packs.mjs   config/tenants/exemple/tenant.yaml   # fusion core+profils+overlay
node tools/merge-packs.mjs   --iso-test                           # preuve d'iso-comportement (91/91)
node tools/init-audit-workspace.mjs <dossier> --tenant exemple    # espace de travail d'audit
node tools/forge-adapter.mjs tests/fixtures/remediation-actions.example.yaml --out <repo-cible>
node tools/verifier-remediation.mjs <rapport.html> --init suivi.json   # suivi de la remédiation, puis :
node tools/verifier-remediation.mjs <rapport.html> --status suivi.json # porte de clôture avant le prochain audit
#   TF-2931 (consigne du porteur du 30/11/2026) : la clôture exige, en plus de chaque action prouvée, la boucle de tests
#   rejouée APRÈS l'audit — forge-tests joué sur le produit avec --livrables (stratégie construite ou complétée, jeux de
#   tests, données, cas exécutés), et le « Dashboard tests » qu'il écrit dans output/ cité dans `boucle_tests.dashboard`,
#   daté du jour de l'audit ou après. Un écart se déclare dans `boucle_tests.ecart` (20 caractères au moins), il s'affiche.
node tools/build-kit.mjs     config/tenants/exemple/tenant.yaml --kind both # kits zip distribuables
node tools/build-fiche.mjs   config/tenants/exemple/tenant.yaml --produit <racine>  # fiche securite : HTML **ET PDF**
#   les DEUX formats dans la MEME passe (TF-0506) : le catalogue en declare deux, un jeu incomplet
#   ne se remet pas — c'est le commanditaire qui avait du reclamer le PDF le 22/08. Rendu par le
#   moteur d'impression du navigateur du poste (Edge sinon Chrome), la feuille de style du gabarit
#   faisant foi pour les marges. Aucune dependance, aucun binaire embarque.
#   `--sans-pdf` assume l'ecart et le DIT ; sans navigateur : code 3 et motif ecrit, jamais un
#   PASS silencieux.
#   NOM DATE ET INDICE ALLOUE (TF-0693) : `fiche-securite-<tenant>-<AAAAMMJJ><indice>.html`, et la
#   REFERENCE imprimee DANS la fiche derive du meme couple — plus deux sources a tenir d'accord.
#   Meme contenu regenere -> meme indice ; contenu different -> indice suivant. Quatre ecrasements
#   du meme nom en 80 minutes, dont deux pousses, avaient ete payes faute de cette lettre.
node tools/fiche-en-pdf.mjs  <fiche.html> [--out <fiche.pdf>] [--pages-max 1]
#   LE PDF EST IMPRIME DEPUIS LE HTML, JAMAIS CAPTURE (TF-0700). Pilote le moteur d'impression
#   d'un navigateur deja present, par le protocole DevTools : media `print`, fonds imprimes, et
#   surtout TAILLE DE PAGE PRISE DANS LA CSS — sans ce dernier reglage le moteur impose ses
#   propres format et marges et IGNORE le @page du gabarit (mesure : 612x792 pt, US Letter,
#   contre 595x842 pt). Le PDF porte le MEME indice que son HTML, sinon il REFUSE. Requiert
#   Node >= 22 (WebSocket natif) ; sinon SKIP motive, jamais un PASS silencieux.
node oracles/verifier-fiche-securite.mjs <fiche.html> [--seuil-texte 300] [--sans-pdf] [--etiquette-deployee <x.y.z>]
#   LA PORTE BLOQUANTE DE LA FICHE (TF-0701), symetrique de celle du rapport : la fiche n'est
#   CONFORME (diffusable) que si exit code = 0. FS1 zero placeholder · FS2 les 8 sections ·
#   FS3/FS3bis reference <TRI>-SEC-<DEV|HPR|PRD>-<AAAAMMJJ><indice> identique en-tete/pied et
#   egale a l'indice du NOM (l'environnement se lit dans le nom, sinon dans l'en-tete, sinon DEV)
#   · FS4 lien de l'environnement jugé, sur la ligne qui porte l'URL · FS5 colonne d'intitules
#   (th, th.k ou td.k) <= 25 % et table-layout fixe
#   (TF-0697) · FS6 PDF present et de meme indice · FS7 TEXTE EXTRACTIBLE au-dessus d'un seuil —
#   un PDF de fiche sans texte est une CAPTURE : muette pour un lecteur d'ecran, non
#   recherchable, non controlable, ~5x plus lourde · FS12 (TF-2419) la version que la fiche CITE
#   (ligne « Version déployée », « Version de l'application » ou « Projet / application ») est la
#   derniere etiquette DEPLOYEE, que la chaine de qualification donne par `--etiquette-deployee` ;
#   sans elle FS12 n'est pas jouee et le dit dans non_juge. `--self-test` : 26 cas a double sens.
#   TF-2799 : `--gabarit <modele-du-client.html>` juge FS1, FS2, FS4, FS5 et FS9 CONTRE le modele de fiche que
#   le client publie (garde tous les controles de fond) ; `--trigramme <TRI>` exige le trigramme du PROJET en FS3.
#   Le tenant les declare (`standard_client.fiche: { gabarit, trigramme }`) :
node tools/verifier-fiche-client.mjs <fiche.html> --tenant <tenant.yaml> [--sans-pdf]   # lit la declaration et joue l'oracle
node oracles/verifier-pdf.mjs <fichier.pdf> --format A4 [--orientation portrait|paysage] --apres <ms> --source <html>
#   ON RELIT LE FICHIER, ON NE CROIT PAS LA COMMANDE. P1 complet (%%EOF) · P2 format lu dans
#   /MediaBox · P3 pages comptees · P4 FRAICHEUR — c'est P4 qui attrape le verrou Windows, ou une
#   visionneuse ouverte fait echouer l'ecriture EN SILENCE et laisse revalider l'ancien tirage.
#   P2 (TF-3185) : `--format` (A4, A3, LETTER) accepte les DEUX orientations et le constat dit celle qu'il a
#   lue (portrait, paysage, ou mixte) ; `--orientation portrait|paysage` la contraint (l'autre orientation
#   = FAIL) ; une valeur inconnue est un refus d'usage, exit 2. L'orientation est lue dans /MediaBox, pas /Rotate.
node tools/importer-doctrine.mjs <ref-donnees.json> --ecart <ecart.json>   # (re)génère core/dimensions/doctrine.yaml
#   PSEUDONYMISE à l'import (commanditaire, éditeurs, produits → la fonction remplie) et REFUSE
#   d'écrire un pack qui porterait encore un nom interdit. Ce qui ne s'apparie pas sort dans
#   core/dimensions/doctrine-ecarts.md, avec son motif — rien n'y est deviné.
node tools/verifier-referentiel.mjs                                        # juge du référentiel (PASS/FAIL, exit 0/1)
node tools/verifier-reglages-plateforme.mjs [--registre <fichier>]           # profils × registre des réglages sûrs par défaut du pilot (TF-2231)
#   `--ecarts <fichier>` : les réglages LUS par un audit ; un réglage classé « décision » non conforme sans écart accepté écrit
#   (option, motif, décideur, date) est un écart nu, un réglage classé « défaut » non conforme ne s'accepte pas. Sans --registre :
#   references/REGLAGES-SURS-PAR-DEFAUT.json du pilot ; absent, « non jugé ». Recette : copie de fixture, jamais le fichier du pilot.
#   RÈGLE UNIQUE : une dimension APPLICABLE sans thème, sans preuve ET sans livrable rend le
#   référentiel incomplet — elle est NOMMÉE. Non enregistré en CI à ce jour (voir doctrine-ecarts.md).
node tools/build-catalogue.mjs config/tenants/exemple/tenant.yaml           # catalogue ADR navigable (M7)
node tools/build-contrat-instruction.mjs <groupes.json> --out <CONTRAT-INSTRUCTION.md>   # audit complet par groupes (TF-3269) : contrat d'instruction, un groupe de dimensions par agent
node tools/build-rapport-data.mjs <groupes.json> --sorties <dossier> --groupe <id>        # l'agent juge sa sortie avant de la rendre
node tools/build-rapport-data.mjs <groupes.json> --sorties <dossier> --socle <socle.json> --out <rapport-data.json> [--fusions <f.json>] [--journal <j.json>]
#   AUDIT COMPLET PAR GROUPES (TF-3269, RT-172 du 16/12/2026) : chaque produit réécrivait le contrat des agents et l'assembleur de
#   rapport-data.json ; le contrat écrit à la main proposait « purple » et « amber » pour les tables du modèle de données, hors palette.
#   Le contrat est rendu depuis les sources de la forge (palette du canevas, limites-redaction.json, dimensions), jamais recopié ; chaque
#   sortie de groupe est jugée à son arrivée (schéma core/schemas/sortie-groupe.schema.json, dimensions du groupe, palette, longueur des
#   textes) ; la fusion retire les constats en doublon (même titre et même dimension ou preuve commune, fusions déclarées au --fusions) ;
#   l'assemblage est jugé par verifier-rapport AVANT d'être écrit. Mode d'emploi : docs/AUDIT-COMPLET-MULTI-GROUPES.md
node tools/build-rapport.mjs <rapport-data.json> --tenant config/tenants/exemple/tenant.yaml # rendu rapport (M5)
#   FORME PAR DÉFAUT : POC-to-Prod (TF-2145, décision D-171 (a)) — gabarit agnostique
#   deliverables/templates/rapport-audit-poc-to-prod.template.html ; forme de référence : le rapport d'audit
#   POC-to-Prod de Produit-68 (24/09/2026). `--forme vues` rend l'ancien rendu par vues (transition).
#   Porte de la forme : node tools/verifier-forme-rapport.mjs <rapport.html> (aussi jouée par verifier-rapport-html)
#   STANDARD PUBLIÉ PAR LE CLIENT (TF-2144) : quand le client publie son propre standard d'audit (prompt, modèle, tenant, porte),
#   le tenant le déclare (`standard_client.porte`) et la porte est EXIGÉE avant diffusion :
#   node tools/verifier-standard-client.mjs <rapport.html> --tenant <tenant.yaml>   (aussi jouée par verifier-rapport-html --tenant)
#   Sans déclaration, la sortie le DIT ("aucun standard client déclaré") : le rapport n'est alors jugé que par les portes d'AuditCore.
#   Le kit d'audit livre un rendu autonome (build-rapport-standalone.mjs) de la MÊME forme par défaut (TF-2169).
#   DÉPÔT DANS output/ DU PRODUIT (TF-2261) : `--copie-output <dossier>` (output/05-audits/ du produit) dépose le rendu et ses
#   compagnons et range l'indice précédent sous old/, après avoir joué verifier-rapport-html sur le rendu : un rendu non
#   diffusable n'est pas copié (sortie 1, TF-3271) ; contrôle d'un output/ en retard :
#   node tools/copie-output.mjs --verifier <dossier-du-rendu> <output-du-produit>   (exit 0 à jour · 1 en retard · 2 usage)
#   RAPPORT DE TESTS DÉTAILLÉ (TF-2925) : `--dashboard-tests <Dashboard tests de forge-tests .html>` (écrit par forge-tests
#   dans output/ du produit à chaque audit de tests, TF-2926) l'embarque compressé dans l'onglet Tests. Avec `--copie-output`
#   et sans `--dashboard-tests`, le plus récent de output/ du produit est pris d'office, et la sortie le dit (TF-2931) : le lecteur l'affiche dans le rapport, l'ouvre dans un
#   nouvel onglet ou le télécharge, sans autre fichier (mesuré : 22 935 350 octets → 761 632 embarqués). Au-delà de 10 Mo compressés, le
#   rapport le LIE (chemin relatif au rendu) et le manifeste d'écarts dit que le fichier doit voyager à côté ; sans l'option,
#   le manifeste déclare le rapport de tests non joint. Forme `vues` : option refusée (sortie 2). Le rendu autonome du kit
#   (build-rapport-standalone.mjs) prend la même option et rend le même fichier.
#   --kind compliance : la part du PROJET AUDITÉ (contraintes fusionnées, banc, vérificateur AUTONOME,
#                       fiche sécurité, thème) · --kind audit : la part de l'équipe qui conduit l'audit
#   indice de version auto (a, b, c… par jour) · zip natif sans dépendance (tools/ziplib.mjs)
```

## Invariants (rappel — [PLAN/01](../PLAN/01-modele-abstraction.md))

Précédence `core > profil > overlay` · un overlay ajoute/durcit/nomme/habille, jamais n'affaiblit un
`invariant: true` · « pas de score sans preuve » · aucun nom d'éditeur/produit/cloud dans `core/` ·
chaque contrôle cite ≥ 1 standard · le taux d'automatisation forge est mesuré, jamais objectivé.
