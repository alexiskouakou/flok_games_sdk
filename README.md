# Flok Games — kit développeur 1.1

Vous développez **le plateau et les règles** d'un jeu au tour par tour. Flok fournit tout le reste :
comptes, adversaires, invitations, temps réel, discussion, revanche, scores, pause et reprise après coupure.

Sommaire : [Démarrer](#démarrer) · [Ce que vous livrez](#ce-que-vous-livrez) · [Manifeste](#le-manifeste) ·
[Règles](#les-règles--rulesjs) · [Affichage](#laffichage) · [Cycle d'une partie](#le-cycle-dune-partie) ·
[Habillage](#habillage) · [Interdits et limites](#interdits-et-limites) · [Livrer](#livrer-une-version) ·
[Avant d'envoyer](#avant-denvoyer) · [Nouveautés](#nouveautés)

## Démarrer

Node 20 ou plus. Aucune installation.

```bash
npm run sim
```

Ouvrez http://127.0.0.1:8150/ : deux joueurs face à face, avec coupure réseau, abandon, mise en arrière-plan,
revanche et changement de thème. Le jeu présenté est le gabarit `templates/batonnets` : copiez-le pour commencer.

```bash
node simulator/server.js chemin/vers/mon-jeu
```

À 3 ou 4 joueurs, ajoutez `--players 4`. Après une modification de `rules.js`, relancez le simulateur ;
pour l'affichage, rechargez la page.

## Ce que vous livrez

```
mon-jeu/
  flok.game.json   manifeste
  index.html       page d'entrée
  game.js …        affichage
  rules.js         règles, exécutées par le serveur Flok
  assets/          images, sons, polices
```

`index.html` charge votre script **en fichier**, jamais en ligne (voir [Interdits](#interdits-et-limites)) :

```html
<script type="module" src="./game.js"></script>
```

Le SDK `flok-games.js` est ajouté par Flok à côté de vos fichiers : importez-le par `./flok-games.js`,
ne le mettez pas dans votre paquet.

## Le manifeste

`flok.game.json` :

```json
{
  "schemaVersion": 2,
  "protocolVersion": 1,
  "gameId": "mon-jeu",
  "version": "1.0.0",
  "title": "Mon jeu",
  "description": "Ce qu'il faut faire pour gagner, en une phrase.",
  "orientation": "portrait",
  "minPlayers": 2,
  "maxPlayers": 2,
  "turnSeconds": 30,
  "entry": "index.html",
  "rules": "rules.js",
  "category": "reflexion",
  "durationMinutes": [2, 5]
}
```

| Champ | Contrainte |
|---|---|
| `gameId` | 3 à 40 caractères `a-z 0-9 -` ; il ne change jamais |
| `version` | `x.y.z` ; une version envoyée ne se modifie plus |
| `title` | 40 caractères au plus |
| `orientation` | `portrait` ou `landscape` |
| `minPlayers`, `maxPlayers` | 2 à 4 |
| `turnSeconds` | 5 à 300 |
| `category` (facultatif) | `plateau`, `cartes`, `mots`, `reflexion`, `ambiance`, `rencontre` |
| `durationMinutes` (facultatif) | `[minimum, maximum]`, 1 à 240 |

`category` est une proposition : Flok peut la changer. La « partie rapide » (adversaire trouvé par Flok)
n'existe que pour les jeux à deux joueurs exactement.

## Les règles : `rules.js`

**Le serveur est seul juge.** Votre affichage propose un coup ; les règles l'acceptent ou le refusent.

| Fonction | Obligatoire | Rôle |
|---|---|---|
| `setup(seats, rng)` | oui | état initial ; `seats` vaut `[0, 1, …]` |
| `turn(state)` | oui | siège, ou liste de sièges, qui doit jouer |
| `apply(state, action, seat, rng)` | oui | `{ state }` ou `{ refuse: 'raison' }` |
| `outcome(state)` | oui | `null` tant que la partie continue, sinon l'issue |
| `view(state, seat)` | non | ce que ce joueur a le droit de voir (cartes adverses cachées) |
| `timeout(state, seat, rng)` | non | coup joué quand le temps du tour expire ; sans elle : forfait |
| `leave(state, seat, rng)` | non | à 3 ou 4 joueurs, continuer sans celui qui part |

Issue : `{ winners: [siège], draw: false, scores: { "0": 2, "1": 1 } }`. Match nul : `{ winners: [], draw: true }`.
`scores` est facultatif : Flok l'affiche sur la page de fin de partie.

```js
export function setup() {
  return { sticks: 15, next: 0, winner: null };
}
export function turn(state) {
  return state.next;
}
export function apply(state, action, seat) {
  if (action?.type !== 'take' || ![1, 2, 3].includes(action.count)) return { refuse: 'coup inconnu' };
  if (action.count > state.sticks) return { refuse: 'pas assez de bâtonnets' };
  const sticks = state.sticks - action.count;
  return { state: { sticks, next: 1 - seat, winner: sticks === 0 ? seat : null } };
}
export function outcome(state) {
  return state.winner === null ? null : { winners: [state.winner], draw: false };
}
```

Contraintes (vérifiées par `npm run validate` et à la réception) :

- un seul fichier de 64 Kio au plus, sans `import` ; exportez avec `export function` ou `export const` ;
- du calcul pur : ni `Math.random`, ni `Date`, ni réseau, ni minuteur, ni `console`, ni `structuredClone` ;
- le hasard vient de `rng` : `rng.die(6)`, `rng.int(min, max)`, `rng.shuffle(liste)` ;
- l'état est du JSON (32 Kio au plus) et un appel doit répondre en moins de 200 ms ;
- un coup envoyé pèse 4 Kio au plus. **Ne faites jamais confiance à son contenu** : vérifiez tout.

## L'affichage

```js
import { connect } from './flok-games.js';

const flok = await connect();
flok.match.on('state', (s) => dessiner(s));   // rejoué à chaque changement
flok.match.on('end', (issue) => animer(issue));
flok.on('pause', couperSon);                  // VOTRE application passe en arrière-plan
flok.on('resume', reprendre);
await flok.match.play({ type: 'place', cell: 4 });
```

L'instantané `s` :

| Champ | Contenu |
|---|---|
| `matchId`, `version` | la partie, et son numéro d'état |
| `status` | `active`, `finished` ou `cancelled` (arrêtée sans vainqueur) |
| `me` | votre siège |
| `players` | `{ seat, id, name, connected }` ; `id` est propre à votre jeu, ce n'est pas le compte Flok |
| `view` | ce que renvoie `view(state, me)` |
| `turn` | sièges qui doivent jouer |
| `deadline`, `serverTime` | fin du tour : il reste `deadline - serverTime` ms à la réception (`null` en pause) |
| `outcome` | l'issue, ou `null` |
| `pause` | présent si un joueur est absent : `{ by, remainingMs, expiresAt }` |
| `rematch` | présent une fois la partie finie : `{ status, requestedBy, declinedBy, nextMatchId }` |

N'affichez un coup comme acquis **qu'à la réponse du serveur**. Un seul coup à la fois ; le SDK réessaie
tout seul après une coupure, sans que le coup soit compté deux fois.

Autres appels :

| Appel | Effet |
|---|---|
| `flok.match.sync()` | relit l'état |
| `flok.match.rematch('request' \| 'cancel' \| 'decline')` | revanche ; quand tous ont accepté, l'application ouvre la nouvelle partie |
| `flok.exit()` | demande à quitter (Flok confirme) |
| `flok.ui.openChat()` | ouvre la discussion de la partie (dans l'application seulement) |
| `flok.on('theme', fn)`, `flok.on('chatUnread', fn)` | thème changé, messages non lus |
| `flok.player`, `flok.locale`, `flok.insets` | identité de jeu, langue, marges sûres |

### Erreurs

`play` et `rematch` échouent avec un `FlokError` dont `code` vaut :

| Code | Sens |
|---|---|
| `illegal_action` | vos règles ont refusé (`message` porte la raison) |
| `not_your_turn`, `version_conflict` | l'état a changé ; le SDK resynchronise, redessinez |
| `match_paused` | un joueur est absent |
| `match_over` | partie finie ou annulée |
| `busy` | le coup précédent n'est pas revenu |
| `rate_limited`, `too_large` | plus de 5 coups par seconde, ou coup de plus de 4 Kio |
| `offline`, `timeout` | réseau, après les essais automatiques |
| `rematch_declined`, `match_not_finished`, `player_unavailable` | revanche impossible |
| `rules_error` | vos règles ont planté : à corriger |

Traitez tout autre code comme un échec sans conséquence.

## Le cycle d'une partie

Ce que Flok fait sans vous — votre jeu doit seulement afficher l'état reçu.

1. **Démarrage** : invitation d'un ami ou partie rapide. Le jeu s'ouvre quand tous les sièges sont pris.
2. **Tour** : `turnSeconds` pour jouer ; sinon votre `timeout`, à défaut forfait.
3. **Absence** (application fermée, réseau perdu) : après 10 s, la partie se met en **pause**, temps de tour gelé.
4. **Retour** : la partie reprend avec le temps qui restait (5 s au moins).
5. **Forfait** : au-delà de **3 minutes d'absence cumulées** dans la partie. Si plus personne n'est là,
   la partie est annulée. Quitter une partie que l'autre a désertée ne fait perdre personne.
6. **Fin** : Flok affiche la page de résultat, avec revanche et discussion.

## Habillage

- **Pas d'en-tête dans le jeu** : Flok dessine la barre du haut (fermer, titre, discussion). Pas de titre,
  de flèche retour, de bouton « quitter », de liste de joueurs, de discussion ni d'« inviter ».
  Un élément gardé pour vos essais hors Flok se marque `data-flok-header` : il est masqué dans Flok.
- **Thème** : celui de l'application. Le SDK pose `data-theme` sur `<html>` et fait suivre vos règles
  `@media (prefers-color-scheme: …)`. Ne lisez pas le thème du téléphone en JavaScript.
- **Illustrations communes** (victoire, défaite, attente, réactions…) : voir [docs/design.md](docs/design.md)
  et `assets/v1.0/apercu.html`. Elles sont servies par Flok sous `/games/_shared/1.0/`, ne les copiez pas.
- Cibles tactiles de 44 px au moins, texte lisible en clair comme en sombre, `prefers-reduced-motion` respecté.
- Le jeu doit tenir sur un téléphone de 320 px de large, sans défilement horizontal.

## Interdits et limites

Le jeu tourne dans une page **sans aucun accès au réseau**, avec une politique de sécurité stricte :

- aucune adresse externe (`http`, `https`, `ws`), même pour une police ou une image ;
- aucun `<script>` en ligne ni attribut `onclick="…"`, aucun `eval` ;
- aucun `fetch`, WebSocket, formulaire, cadre intégré ;
- aucune publicité, aucun paiement, aucune collecte de données. Public : 18 ans et plus.

Paquet : 20 Mio et 500 fichiers au plus. Types acceptés : `html js css json png jpg jpeg webp svg gif mp3 ogg
wav woff woff2 ttf txt md`. Pas de lien symbolique. Les jeux d'action à haute fréquence ne sont pas pris en charge.

## Livrer une version

```bash
npm run validate chemin/vers/mon-jeu
```

```bash
npm run package chemin/vers/mon-jeu
```

La seconde commande contrôle le jeu puis crée `dist/mon-jeu-1.0.0.zip`. **Envoyez ce fichier à Flok.**

Ensuite, côté Flok : contrôle automatique, relecture, essai avec des testeurs, puis mise en service.

- Une version envoyée ne se modifie plus : pour corriger, **augmentez `version`** et renvoyez.
- Les parties commencées finissent avec leur version ; Flok peut revenir à la précédente.
- `gameId` identifie votre jeu : ne le changez pas d'une version à l'autre.

## Avant d'envoyer

Dans le simulateur :

- [ ] une partie complète, gagnée par chaque joueur, et un match nul s'il existe ;
- [ ] un coup interdit est refusé par les règles, pas seulement grisé à l'écran ;
- [ ] temps de tour écoulé ;
- [ ] « Couper le réseau » : la pause s'affiche, puis la partie reprend ;
- [ ] abandon, puis revanche acceptée par les deux ;
- [ ] thème clair et sombre ;
- [ ] « Mettre en arrière-plan » : sons et animations s'arrêtent ;
- [ ] `npm run validate` : « paquet conforme ».

Le simulateur ne remplace pas un essai sur téléphone : demandez à Flok un accès testeur.

## Nouveautés

**1.1** — le simulateur suit Flok : pause d'absence, forfait à 3 minutes (au lieu de 60 s), partie annulée,
revanche, thème, illustrations communes, règles exécutées sans rien de Node. Nouvelle commande
`npm run package`. `status` peut valoir `cancelled`. Le protocole reste le 1 : un jeu écrit pour la version
précédente fonctionne sans changement.
