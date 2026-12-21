# Flok Game — Pack graphique du parcours utilisateur
**Version 1.0 — 21 décembre 2026**

## 1. Objet du pack

Ce kit rassemble les illustrations PNG originales de l'environnement Flok Game au sein de Flok City. Il couvre l'accueil, le catalogue, la présentation d'un jeu, le matchmaking, la présence sociale, les réactions, les états et les résultats de partie.

Il ne contient pas les éléments internes des moteurs de jeu : aucun plateau interactif, pion dynamique, règle, texture de niveau ou sprite de gameplay. Les illustrations de catalogue sont des couvertures décoratives et ne doivent pas servir à représenter l'état réel d'une partie.

Le même pack est utilisable en thème clair et sombre. Les fichiers n'intègrent aucun fond de carte, menu ou texte d'interface. Les symboles inhérents aux objets (points de dés, X/O, signes de cartes, lettres du Petit Bac, point d'interrogation) font partie des illustrations.

## 2. Contenu

| Famille | Nombre | Répertoire |
|---|---:|---|
| Illustrations des jeux | 12 | `assets/games/` |
| Identité graphique | 6 | `assets/shared/branding/` |
| Résultats de partie | 8 | `assets/shared/results/` |
| Matchmaking et multijoueur | 7 | `assets/shared/matchmaking/` |
| Interactions sociales | 6 | `assets/shared/social/` |
| États et situations | 8 | `assets/shared/states/` |
| Réactions | 8 | `assets/shared/reactions/` |
| **Total** | **55** | **12 illustrations catalogue + 43 ressources communes** |

**Fichiers de référence :**
- `apercu.html` : catalogue visuel local, filtrable, avec bascule Light/Dark. Ouvrir dans un navigateur après extraction du ZIP.
- `manifest.json` : liste complète, chemins relatifs, libellés, catégories, usages, dimensions, poids, empreintes SHA-256 et palette.
- `inventaire.csv` : même inventaire sous forme de tableau importable.
- `theme.css` : variables de thème et classes de base proposées.
- `README.md` : ce guide.

## 3. Spécifications visuelles

- Format PNG RGBA, fond transparent, fichier indépendant.
- Artwork 3D cohérent : violet Flok, jaune, corail, menthe, bleu.
- Résolutions de livraison : 448 × 448 ou 512 × 512 px pour les ressources de carte et d'interface ; **1254 × 1254 px** pour les deux visuels principaux Ludo et trophée de victoire.
- Les images de taille courante proviennent de planches originales découpées individuellement et remises sur des surfaces carrées transparentes. Les deux visuels principaux sont des générations indépendantes grand format. Les images de taille courante ne sont pas artificiellement agrandies pour prétendre à une résolution supérieure.
- Aucun logo Flok City officiel ni photo de profil réelle : utiliser les ressources officielles de l'application et les avatars des utilisateurs.
- Les illustrations de personnages sont fictives et décoratives.

### Palette

| Variable | Light | Dark |
|---|---|---|
| Fond | #F7F3FF | #111622 |
| Cartes | #FFFFFF | #161B27 |
| En-tête | #FFFFFF | #1F2034 |
| Bordures | #E4DDED | #313547 |
| Texte | #201A2A | #F4F5FA |
| Texte secondaire | #645C70 | #9499A6 |
| Bouton principal | #6B00FF | #6B00FF |
| Accent de texte et contours | #6B00FF | #B194FF |

Les couleurs principales du mode sombre proviennent de la capture de paramètres de Flok City. Les autres valeurs complètent la palette proposée.

## 4. Affectation aux écrans

| Écran / état | Ressources à utiliser |
|---|---|
| Accueil | `shared/branding/controller_purple.png`, `dice_pair.png`, `find_match.png`, `game_objects.png` |
| Catalogue | `games/<jeu>.png` |
| Fiche Ludo | `games/ludo.png` |
| Matchmaking, attente | `shared/matchmaking/unknown_opponent.png`, `search_players.png` |
| Adversaire trouvé | `shared/matchmaking/opponent_found.png` |
| Duel, salon, équipe | `shared/matchmaking/duel.png`, `multiplayer_room.png`, `team_play.png` |
| Invitation | `shared/matchmaking/game_invitation.png` |
| Partie | `shared/reactions/*.png` ; le plateau, le score et les contrôles sont gérés par le moteur et l'UI |
| Victoire | `shared/results/victory_trophy.png`, `winner_crown.png`, `confetti.png`, `celebration_stars.png` |
| Défaite | `shared/results/defeat.png` avec message d'encouragement |
| Égalité | `shared/results/draw.png` |
| Revanche | `shared/results/rematch.png` |
| Contacts et discussion | `shared/social/new_friend.png`, `chat_bubbles.png`, `handshake.png` |
| Aucun joueur/salon | `shared/states/no_players.png`, `no_rooms.png` |
| Erreur réseau | `shared/states/connection_lost.png` |
| Abandon | `shared/states/game_abandoned.png` |
| Jeu à venir | `shared/states/coming_soon.png` |
| Nouveau jeu sans image | `shared/states/generic_game.png` |

Tous les chemins de ce tableau sont sous `assets/`. Pour les chemins exacts et les fichiers de chaque catégorie, consulter `manifest.json`.

## 5. Intégration web / HTML5

Ne pas intégrer les titres, scores et boutons directement dans les PNG. Ne pas inverser les couleurs des images en mode sombre. Garder le graphisme indépendant des états réels, qui doivent être contrôlés par l'application.

Exemple d'une carte catalogue :

```html
<link rel="stylesheet" href="theme.css">
<article class="flok-game-card">
  <img class="flok-game-art"
       src="assets/games/ludo.png"
       alt="" width="128" height="128" loading="lazy">
  <div>
    <strong>Ludo</strong>
    <div class="flok-muted">2–4 joueurs</div>
  </div>
</article>
```

Pour un visuel purement décoratif accompagné du nom du jeu, conserver `alt=""`. Pour un bouton uniquement iconographique, ajouter un nom accessible (par exemple `aria-label="Trouver une partie"`).

Dimensions d'affichage CSS conseillées :
- CTA : 48–100 px ;
- catalogue : 80–200 px selon la carte ;
- fiche Ludo : 240–320 px ;
- trophée de victoire : 160–240 px ;
- réactions : 28–48 px ; contrôler une zone tactile d'au moins 44 × 44 px ;
- états vides : 96–200 px.

Utiliser `object-fit: contain` et préserver le ratio de l'image. Éviter les filtres CSS permanents, les effets 3D et les animations gourmandes. Les confettis peuvent être affichés comme calque décoratif distinct et animés avec transform/opacity ; prévoir `prefers-reduced-motion`.

### Mode sombre

```js
// Exemple : synchroniser ce thème avec les réglages Flok City.
document.documentElement.dataset.theme = "dark"; // ou "light"
```

Dans Flutter ou un WebView, transmettre le thème depuis le conteneur natif, plutôt que déduire uniquement le thème du système.

## 6. Ajout d'un nouveau jeu

1. Produire une **illustration de catalogue PNG transparente** dans la même direction graphique. Exemple : `assets/games/nouveau_jeu.png`.
2. L'enregistrer dans la configuration/catalogue de Flok Game avec l'identifiant stable du jeu, sa traduction, ses règles et son mode de matchmaking.
3. Si l'illustration n'est pas disponible, utiliser le placeholder `assets/shared/states/generic_game.png`.
4. Ajouter son entrée dans le manifeste si celui-ci est utilisé comme registre des assets.
5. Réutiliser toutes les ressources communes : recherche, salon, invitation, réaction, victoire, défaite, égalité, revanche et états réseau. Aucune duplication du pack par jeu.

Exemple de configuration applicative indépendante du moteur :

```js
const catalogue = {
  ludo: { label: "Ludo", image: "assets/games/ludo.png" },
  tic_tac_toe: {
    label: "Tic-Tac-Toe",
    image: "assets/games/tic_tac_toe.png"
  }
};
const placeholder = "assets/shared/states/generic_game.png";
const imageFor = (gameId) => catalogue[gameId]?.image ?? placeholder;
```

## 7. Performance mobile

- Livrer les PNG comme masters. En production, générer à partir de ces mêmes masters des variantes WebP avec alpha et tailles adaptées à l'affichage si nécessaire ; ne jamais substituer un JPEG sans alpha.
- Charger les couvertures à la demande (lazy loading, cache), éviter de décoder toutes les images grand format à chaque ouverture.
- Mettre les réactions en cache et les afficher uniquement quand nécessaires.
- Les éléments tels que chevrons, icônes d'actions, bordures, texte, compteurs, états actifs, points de présence, indicateur de tour, plateau de jeu et navigation sont préférablement des composants CSS/SVG ou natifs, non des images raster.
- Les profils et la disponibilité proviennent de l'application. Ne pas utiliser les personnages illustrés comme de fausses photos d'utilisateurs.
- Respecter les préférences de confidentialité pour les distances et les invitations.

## 8. Contrôle de livraison

Le manifeste constitue la référence des 55 fichiers livrés et indique les dimensions natives de chaque PNG. Les noms sont ASCII et en minuscules avec underscores. Les illustrations sont statiques ; l'archive n'implémente pas le matchmaking, le réseau ni les règles des jeux.
