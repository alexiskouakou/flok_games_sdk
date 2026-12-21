# Flok Games — kit développeur (1.0.0-beta.1)

Vous développez **le plateau et les règles**. Flok fournit les comptes, les adversaires, le temps réel,
la discussion, les défis, la revanche, les scores et la reprise après coupure.

## Démarrer (Node 20 ou plus, aucune installation)

```bash
npm run sim
```

Ouvrez http://127.0.0.1:8150/ : deux joueurs face à face, avec coupure réseau, abandon, pause et revanche.
Pour votre jeu : copiez `templates/batonnets` (un jeu témoin), puis

```bash
node simulator/server.js chemin/vers/mon-jeu
```

```bash
npm run validate chemin/vers/mon-jeu
```

Après une modification, relancez le simulateur et rechargez la page.

## Ce que vous livrez

```
mon-jeu/
  flok.game.json   manifeste
  index.html       page d'entrée
  game.js …        affichage
  rules.js         règles, exécutées par le serveur Flok
  assets/          images, sons, polices
```

### flok.game.json

| Champ | Valeur |
|---|---|
| `schemaVersion` / `protocolVersion` | `2` / `1` |
| `gameId` | 3 à 40 caractères `a-z 0-9 -` |
| `version` | `1.0.0` |
| `title`, `description` | titre : 40 caractères au plus |
| `orientation` | `portrait` ou `landscape` |
| `minPlayers`, `maxPlayers` | 2 à 4 |
| `turnSeconds` | 5 à 300 |
| `entry`, `rules` | `index.html`, `rules.js` |
| `category` (facultatif) | `plateau`, `cartes`, `mots`, `reflexion`, `ambiance`, `rencontre` |
| `durationMinutes` (facultatif) | durée d'une partie, `[minimum, maximum]`, 1 à 240 |

`category` est une proposition : Flok peut la changer. Le format (duel, multijoueur) est déduit
du nombre de joueurs, et la mise en avant appartient à Flok.

### rules.js — le serveur est seul juge

| Fonction | Obligatoire | Rôle |
|---|---|---|
| `setup(seats, rng)` | oui | état initial ; `seats` vaut `[0, 1, …]` |
| `turn(state)` | oui | siège (ou liste de sièges) qui doit jouer |
| `apply(state, action, seat, rng)` | oui | `{ state }` ou `{ refuse: 'raison' }` |
| `outcome(state)` | oui | `null`, ou `{ winners: [siège], draw: false, scores? }` |
| `view(state, seat)` | non | ce que ce joueur voit (cacher les cartes adverses) |
| `timeout(state, seat, rng)` | non | coup joué quand le temps expire ; sans elle : forfait |
| `leave(state, seat, rng)` | non | à 3 ou 4 joueurs, continuer sans celui qui part |

- Un seul fichier de 64 Kio au plus, sans `import` ; exportez avec `export function` ou `export const` seulement. Pas de `Math.random`, `Date`, réseau ni minuteur.
- Hasard : `rng.die(6)`, `rng.int(min, max)`, `rng.shuffle(liste)`.
- L'état est du JSON, 32 Kio au plus. Pour un match nul : `{ winners: [], draw: true }`.

### Côté affichage

```js
import { connect } from './flok-games.js';   // fourni par Flok : ne pas l'inclure

const flok = await connect();
flok.match.on('state', (s) => dessiner(s.view, s.turn.includes(s.me)));
flok.match.on('end', (resultat) => animer(resultat));
flok.on('pause', couperSon);
flok.on('resume', reprendre);
await flok.match.play({ type: 'place', cell: 4 });   // format d'action libre, 4 Kio au plus
```

`s.players` donne siège, pseudo et présence. `s.deadline - s.serverTime` donne le temps restant
à la réception. N'affichez le coup comme acquis qu'à la réponse du serveur.

## Interdits

Aucune adresse externe, aucun appel réseau, aucune publicité, aucun paiement, aucune collecte de données.
Le paquet pèse 20 Mio au plus. Public : 18 ans et plus. N'ajoutez ni discussion, ni liste de joueurs,
ni bouton « inviter » : l'application les affiche autour de votre jeu.

## Limite

Jeux au tour par tour. Les jeux d'action à haute fréquence ne sont pas pris en charge.
