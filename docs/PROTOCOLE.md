# Protocole 1 — entre le jeu et l'hôte

Document interne (application Flok et backend). Le développeur de jeu n'utilise que le SDK.

## Canal

| Hôte | Jeu → hôte | Hôte → jeu |
|---|---|---|
| Application | `FlokHost.postMessage(texte)` (canal JavaScript de la WebView) | `__flokReceive(texte)` |
| Simulateur | `parent.postMessage(texte)` | `postMessage` vers le cadre |

Messages JSON, `v: 1`.

- Requête : `{v, kind:'request', id, method, params}`
- Réponse : `{v, kind:'response', id, ok, result}` ou `{v, kind:'response', id, ok:false, error:{code, message?}}`
- Événement : `{v, kind:'event', event:'state'|'pause'|'resume'|'chatUnread'|'theme', data?}`

## Méthodes

| Méthode | Paramètres | Résultat |
|---|---|---|
| `ready` | — | `{player:{id,name}, locale, theme, insets, snapshot}` |
| `match.sync` | — | `{snapshot}` |
| `match.play` | `{action, clientActionId, expectedVersion}` | `{snapshot}` |
| `ui.requestExit` | — | `{}` (l'application demande confirmation) |
| `match.rematch` | `{action: 'request'\|'cancel'\|'decline'}` | `{snapshot}` (la revanche vit dans `snapshot.rematch` ; `rematch_unavailable` dans le simulateur) |
| `ui.openChat` | — | `{}` (l'application ouvre la discussion de partie ; `chat_unavailable` dans le simulateur) |

L'application liste blanche ces six méthodes, borne la taille des messages et vérifie l'origine de la page.

## Instantané

`{matchId, version, status:'active'|'finished'|'cancelled', me, players:[{seat,id,name,connected}], view, turn, deadline, serverTime, outcome, pause?, rematch?}`

Chaque envoi est complet. Le SDK ignore une version plus ancienne. Un changement de présence ne change pas la version.

## Erreurs

`illegal_action`, `not_your_turn`, `version_conflict`, `match_over`, `not_a_player`, `rate_limited`,
`too_large`, `match_paused`, `bad_request`, `rules_error`, `unknown_method` ; `offline` et `timeout` sont réessayés
par le SDK avec le même `clientActionId`.

## Comportement de référence

Le backend fait foi (`App\Domain\Games`). `runtime/match.js` en reproduit ce qu'un développeur observe :
ordre des contrôles, doublons, forfait, pause après 10 s, 3 min d'absence cumulées, annulation, temps de tour,
5 actions/s. `tests/parity.test.js` et `tests/match.test.js` le figent : toute évolution du backend s'y reporte.

## Thème

`ready` donne `theme` (`'light'` ou `'dark'`) ; l'événement `theme` (`data: 'light' | 'dark'`) le redonne quand
l'utilisateur change de thème. Le jeu l'applique, par exemple `document.documentElement.dataset.theme = theme`
(voir `docs/design.md`). Il ne le déduit pas du système.


## En-tête et thème : c'est l'application qui les gère

- **Pas d'en-tête dans le jeu.** Flok dessine déjà la barre du haut (fermer, titre du jeu, discussion). Un jeu ne dessine ni
  flèche retour, ni titre, ni bouton « quitter » : il commence sous cette barre. Si une maquette en contient un, marquez-le
  `data-flok-header` : le kit le masque dans Flok (il reste visible en test hors Flok).
- **Thème automatique.** Le kit applique le thème de l'application (clair/sombre), pas celui du téléphone : il pose
  `data-theme` sur `<html>` et fait suivre les règles `@media (prefers-color-scheme: …)` de vos feuilles de style. Écrivez
  votre CSS avec `prefers-color-scheme` (ou `[data-theme]`) et c'est tout. L'événement `theme` reste disponible via
  `flok.on('theme', …)`.

## Score de manches (facultatif)

L'issue renvoyée par `rules.js` peut contenir `scores: { "0": 2, "1": 1 }` (points par siège). Flok l'affiche sur la page de
fin de partie. Sans `scores` dans l'issue (abandon, temps écoulé), Flok lit `scores` (liste indexée par siège) dans le dernier
état du plateau ; sans score connu, la page affiche « VS ».
