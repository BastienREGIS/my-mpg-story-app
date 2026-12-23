# Publication des gazettes — mise en service

Le formulaire se trouve sous la saisie des résultats dans `/admin/match-results`. Une entrée « Publication hors journée » utilise la ligue sélectionnée. Les scores et les gazettes sont enregistrés par des actions serveur indépendantes.

## Préparation de Supabase

1. Relire puis appliquer `scripts/010_editorial_gazettes.sql` dans l'éditeur SQL Supabase. Cette migration crée deux tables dédiées et le bucket public `gazette-covers`. Elle ne modifie ni `matches`, ni les anciens `articles`.
2. Créer un compte personnel dans Supabase Auth pour l'administrateur. Le projet inspecté le 30 novembre 2026 n'avait encore aucun compte Auth. Utiliser un mot de passe fort et confirmer l'adresse e-mail selon les réglages Auth du projet.
3. Copier l'UUID de ce compte dans `ADMIN_GAZETTE_USER_IDS` sur le serveur local et dans les variables d'environnement du déploiement. Si la liste contient plusieurs UUID séparés par des virgules, placer le compte utilisé pour la connexion par mot de passe en premier.
4. Conserver `SUPABASE_SERVICE_ROLE_KEY` côté serveur. L'administrateur saisit uniquement le mot de passe du compte Supabase Auth pour accéder aux résultats et aux gazettes.
5. Dans Supabase, sous **Authentication → URL Configuration → Redirect URLs**, ajouter l'URL de production du site suivie de `/admin/match-results/reset-password/confirm`. Vérifier l'envoi des e-mails de réinitialisation pour le compte administrateur. Le lien doit être ouvert dans le même navigateur que celui utilisé pour le demander.
6. Déployer le code après validation. La migration doit précéder le déploiement de la nouvelle interface.

La connexion utilise la clé service role côté serveur pour retrouver l'adresse e-mail du compte configuré. Supabase Auth vérifie le mot de passe et gère la session. Les actions d'administration vérifient le compte avec `auth.getUser()` et `ADMIN_GAZETTE_USER_IDS` avant tout accès aux données protégées. Les tables ont RLS activée sans politique d'écriture navigateur. Le bucket est public en lecture pour permettre l'affichage des images sur la Une. Une action serveur autorisée crée une URL d'envoi temporaire. Le navigateur transmet alors directement l'image à Supabase Storage. L'action d'enregistrement vérifie ensuite le rattachement ligue/saison/journée, la taille, le type et la signature du fichier stocké.

## Usage hebdomadaire

1. Choisir la ligue et la journée, enregistrer les matchs si nécessaire.
2. Se connecter une fois à l'administration, puis déplier « Gazette de la journée ».
3. Renseigner manchette, chapô et image. L'aperçu utilise le composant de Une courant à la largeur de l'écran utilisé.
4. Enregistrer un brouillon ou publier. Cocher « Afficher à la Une » pour remplacer la Une automatique. Une gazette courte n'ajoute pas de lien « Lire la gazette » vers une page inexistante.
5. Utiliser « Revenir à la Une automatique » pour retirer la publication de la Une sans la supprimer. L'historique permet de choisir une ancienne journée puis de modifier ou republier sa gazette.

Les textes non enregistrés sont sauvegardés localement dans le navigateur, séparément par ligue, saison, journée et publication. Une image nouvellement choisie doit être sélectionnée de nouveau après un changement de journée ou un rechargement ; aucun fichier local n'est stocké dans le navigateur.

La sélection J7 actuellement écrite dans le code reste visible tant qu'aucune ligne `editorial_league_features` n'existe pour sa ligue. Dès que « Revenir à la Une automatique » ou une nouvelle publication active en crée une, le choix en base prend la priorité. Chaque ligue a sa propre ligne de sélection.
