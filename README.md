# NFC Access Control Server

Serveur backend Node.js + Express avec MySQL pour gérer le système de contrôle d'accès NFC multi-campus.

## Installation

### 1. Prérequis
- Node.js v18+
- MySQL 8.0+

### 2. Configuration de la base de données

```bash
# Se connecter à MySQL
mysql -u root -p

# Exécuter le script de création
source sql/schema.sql
```

### 3. Configuration de l'environnement

```bash
# Copier le fichier exemple
cp .env.example .env

# Modifier les valeurs dans .env
nano .env
```

Variables importantes :
- `DB_PASSWORD` : Mot de passe MySQL
- `JWT_SECRET` : Clé secrète pour les tokens (générer une chaîne aléatoire)
- `JWT_REFRESH_SECRET` : Clé pour les refresh tokens

### 4. Installation des dépendances

```bash
npm install
```

### 5. Démarrage

```bash
# Production
npm start

# Développement (avec auto-reload)
npm run dev
```

Le serveur démarre sur http://localhost:3000

## Identifiants par défaut

- **Username** : admin
- **Password** : admin123

⚠️ **Changer le mot de passe en production !**

## Structure de l'API

### Endpoints ESP32 (publics)

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| POST | `/api/access` | Enregistrer un accès |
| GET | `/api/personnel/sync` | Récupérer liste personnel |
| POST | `/api/badge/enroll` | Enrôler un nouveau badge |
| POST | `/api/heartbeat` | Heartbeat device |
| POST | `/api/check-access` | Vérification rapide d'accès |

### Endpoints Admin (protégés JWT)

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| POST | `/api/auth/login` | Connexion |
| POST | `/api/auth/refresh` | Rafraîchir le token |
| GET | `/api/dashboard/stats` | Statistiques |
| GET/POST/PUT/DELETE | `/api/personnel/*` | CRUD personnel |
| GET/POST/PUT/DELETE | `/api/campus/*` | CRUD campus |
| GET/POST/PUT/DELETE | `/api/devices/*` | CRUD devices |
| GET | `/api/logs` | Historique accès |
| GET | `/api/badges/pending` | Badges en attente |
| POST | `/api/badges/associate` | Associer badge |

## Configuration ESP32

```cpp
const char* serverURL = "http://VOTRE_IP:3000/api";
```

## Créer un nouvel admin

```bash
node scripts/create-admin.js <username> <email> <password>
```

## Sécurité

1. Changer les valeurs `JWT_SECRET` et `JWT_REFRESH_SECRET` dans `.env`
2. Configurer `ESP32_API_KEY` pour sécuriser les endpoints ESP32
3. Utiliser HTTPS en production (nginx reverse proxy recommandé)
