# Pack graphique Flok Game (v1.0)

Les illustrations, la palette et les états communs sont **fournis par Flok** : un jeu ne les copie pas dans son paquet.

## Où les prendre
- Références (PNG, manifeste, `apercu.html` filtrable Light/Dark) : `assets/v1.0/` de ce dépôt.
- En production, servi sur la même origine que les jeux, en WebP avec transparence :
  `/games/_shared/1.0/<chemin du manifeste en .webp>` et `/games/_shared/1.0/theme.css`.

```html
<link rel="stylesheet" href="/games/_shared/1.0/theme.css">
<img src="/games/_shared/1.0/shared/results/victory_trophy.webp" alt="" width="160" height="160">
```

`npm run validate <dossier>` refuse un jeu qui référence un fichier absent du pack.

## Thème clair / sombre
Variables `--flok-*` de `theme.css`, activées par `data-theme` sur `<html>`. La valeur vient de l'application
(`ready().theme`, puis l'événement `theme`), jamais du système. Ne pas inverser les images en sombre.

## Quelle image pour quel écran
Voir la table « Affectation aux écrans » de `assets/v1.0/README.md` (victoire, défaite, égalité, revanche, états réseau,
aucun joueur, abandon, jeu à venir). Jeu sans couverture : `shared/states/generic_game.webp`.

## Règles
- Pas de titre, score ni bouton **dans** une image ; l'état réel d'une partie vient du serveur.
- Illustrations décoratives : `alt=""`. Cible tactile ≥ 44 × 44 px. Respecter `prefers-reduced-motion`.
- Pas de personnages illustrés à la place de photos de joueurs : pseudo et avatar viennent de l'application.
- Le plateau, le pion, le score et les contrôles sont dessinés par le jeu en CSS/SVG (jamais en bitmap lourd).
- Couverture de catalogue d'un nouveau jeu : PNG transparent 448 × 448 ou 512 × 512, même direction graphique, à
  remettre avec le paquet ; l'ajout au pack est fait par Flok.
