#include <WiFi.h>
#include <Wire.h>
#include <RTClib.h>
#include <time.h>
#include <Adafruit_PN532.h>
#include <SPIFFS.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <WebServer.h>

// ================== CONFIGURATION ==================
const char* ssid     = "WiFiJo";
const char* password = "12345678";

// ================== SERVEUR API ==================
const char* serverURL = "http://10.42.0.1:3000/api";
const char* deviceID = "ESP32-001";  // Identifiant unique par campus
const char* campusName = "Campus C";

// ================== NTP ==================
const char* ntpServer = "pool.ntp.org";
const long  gmtOffset_sec = 3600;
const int   daylightOffset_sec = 0;

// ================== PINS ==================
#define PN532_SDA   21
#define PN532_SCL   22
#define RTC_SDA     16
#define RTC_SCL     17
#define LED_VERTE   25
#define LED_ROUGE   26
#define LED_BLEUE   27  // Pour mode ENROLL
#define BUZZER      32

// ================== MODULES ==================
RTC_DS3231 rtc;
Adafruit_PN532 nfc(-1, -1);
WebServer server(80);

// ================== FICHIERS SPIFFS ==================
const char* LOG_FILE = "/access_logs.json";
const char* PERSONNEL_FILE = "/personnel.json";
const char* CACHE_FILE = "/scan_cache.json";

// ================== CONSTANTES ==================
const int MAX_OFFLINE_LOGS = 1000;
const int MAX_PERSONNEL = 200;
const unsigned long SYNC_INTERVAL = 30000;      // 30 secondes
const unsigned long ANTI_DOUBLE_DELAY = 3600000; // 1 heure en ms
const unsigned long ENROLL_TIMEOUT = 60000;      // 60 secondes

// ================== MODES ==================
enum DeviceMode {
  MODE_NORMAL,
  MODE_ENROLL
};

DeviceMode currentMode = MODE_NORMAL;
unsigned long enrollStartTime = 0;
String enrollSessionId = "";

// ================== STRUCTURE PERSONNEL ==================
struct Personnel {
  uint32_t cardId;
  char nom[50];
  char matricule[20];
  char poste[50];
  bool autorise;
  bool actif;
};

Personnel personnelDB[MAX_PERSONNEL];
int personnelCount = 0;

// ================== CACHE ANTI-DOUBLE SCAN ==================
struct ScanCache {
  uint32_t cardId;
  unsigned long timestamp;
  char type[4];  // "IN" ou "OUT"
};

ScanCache scanCache[50];
int cacheCount = 0;

// ================== VARIABLES GLOBALES ==================
bool ntpSuccess = false;
struct tm ntpTime;
unsigned long lastSyncAttempt = 0;
unsigned long lastPersonnelSync = 0;

// ================== PROTOTYPES ==================
void setupWiFi();
void setupWebServer();
void setupSPIFFS();
void chargerPersonnel();
void sauvegarderPersonnel();
int rechercherPersonnel(uint32_t cardId);
bool verifierAntiDouble(uint32_t cardId);
void ajouterCache(uint32_t cardId, const char* type);
String determinerTypeAcces(uint32_t cardId);
void enregistrerAcces(uint32_t cardId, int personnelIndex, DateTime now, const char* type);
void sauvegarderLogOffline(JsonObject& log);
bool envoyerLogServeur(JsonObject& log);
void synchroniserLogs();
void synchroniserPersonnel();
int compterLogsNonSyncs();
String getDateTimeString(DateTime dt);
void accesAutorise();
void accesRefuse();
void accesEnroll();
void tonaliteDemarrage();
void tonaliteEnroll();

// API Handlers
void handleRoot();
void handleGetStatus();
void handleGetLogs();
void handleSyncPersonnel();
void handleClearLogs();
void handleSetEnrollMode();
void handleCancelEnroll();

// ================== SETUP ==================
void setup() {
  Serial.begin(115200);
  delay(1000);

  pinMode(LED_VERTE, OUTPUT);
  pinMode(LED_ROUGE, OUTPUT);
  pinMode(LED_BLEUE, OUTPUT);
  pinMode(BUZZER, OUTPUT);
  
  digitalWrite(LED_VERTE, LOW);
  digitalWrite(LED_ROUGE, LOW);
  digitalWrite(LED_BLEUE, LOW);
  digitalWrite(BUZZER, LOW);

  Serial.println();
  Serial.println("╔═══════════════════════════════════════════════════╗");
  Serial.println("║   SYSTEME DE CONTROLE D'ACCES NFC V3.0            ║");
  Serial.println("║   Multi-Campus | Offline/Online | Anti-Double     ║");
  Serial.println("╚═══════════════════════════════════════════════════╝");
  Serial.printf("   Device ID: %s\n", deviceID);

Serial.printf("   Campus: %s\n", campusName);
  Serial.println();

  // 1️⃣ SPIFFS
  setupSPIFFS();

  // 2️⃣ WIFI + NTP (AVANT I2C)
  setupWiFi();

  delay(100);

  // 3️⃣ RTC DS3231
  Serial.print("🔌 Initialisation RTC DS3231... ");
  Wire1.begin(RTC_SDA, RTC_SCL);
  
  if (!rtc.begin(&Wire1)) {
    Serial.println("❌ NON DÉTECTÉ !");
    while (1);
  }
  Serial.println("✅ OK");

  if (ntpSuccess) {
    rtc.adjust(DateTime(
      ntpTime.tm_year + 1900,
      ntpTime.tm_mon + 1,
      ntpTime.tm_mday,
      ntpTime.tm_hour,
      ntpTime.tm_min,
      ntpTime.tm_sec
    ));
    Serial.println("🕒 RTC synchronisé avec NTP");
  }

  // 4️⃣ PN532 NFC
  Serial.print("🔌 Initialisation PN532 NFC... ");
  Wire.begin(PN532_SDA, PN532_SCL);
  nfc.begin();
  
  uint32_t versiondata = nfc.getFirmwareVersion();
  if (!versiondata) {
    Serial.println("❌ NON DÉTECTÉ !");
    while (1);
  }
  Serial.print("✅ Firmware ");
  Serial.print((versiondata >> 16) & 0xFF, DEC);
  Serial.print(".");
  Serial.println((versiondata >> 8) & 0xFF, DEC);
  nfc.SAMConfig();

  // 5️⃣ Charger le personnel local
  chargerPersonnel();

  // 6️⃣ Serveur Web
  if (WiFi.status() == WL_CONNECTED) {
    setupWebServer();
    synchroniserPersonnel();
  }

  // Affichage final
  Serial.println();
  DateTime now = rtc.now();
  Serial.printf("🕒 Heure: %02d/%02d/%04d à %02d:%02d:%02d\n",
                now.day(), now.month(), now.year(),
                now.hour(), now.minute(), now.second());
  Serial.printf("👥 Personnel chargé: %d\n", personnelCount);
  Serial.printf("📊 Logs en attente: %d\n", compterLogsNonSyncs());

  tonaliteDemarrage();

  Serial.println();
  Serial.println("═══════════════════════════════════════════════════");
  Serial.println("   🎯 SYSTEME PRET - MODE NORMAL");
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("   🌐 API: http://");
    Serial.println(WiFi.localIP());
  }
  Serial.println("═══════════════════════════════════════════════════");
  Serial.println();
}

// ================== LOOP ==================
void loop() {
  // Gérer les requêtes HTTP
  if (WiFi.status() == WL_CONNECTED) {
    server.handleClient();
  }

  // Vérifier timeout mode ENROLL
  if (currentMode == MODE_ENROLL) {
    if (millis() - enrollStartTime > ENROLL_TIMEOUT) {
      Serial.println("⏱️ Timeout ENROLL - Retour mode normal");
      currentMode = MODE_NORMAL;
      digitalWrite(LED_BLEUE, LOW);
      enrollSessionId = "";
    } else {
      // Clignotement LED bleue en mode ENROLL
      digitalWrite(LED_BLEUE, (millis() / 500) % 2);
    }
  }

  // Synchronisation périodique
  if (millis() - lastSyncAttempt > SYNC_INTERVAL) {
    lastSyncAttempt = millis();
    
    if (WiFi.status() != WL_CONNECTED) {
      Serial.println("📶 Tentative reconnexion WiFi...");
      WiFi.begin(ssid, password);
      delay(5000);
      if (WiFi.status() == WL_CONNECTED) {
        Serial.println("📶 WiFi reconnecté !");
        setupWebServer();
      }
    }
    
    if (WiFi.status() == WL_CONNECTED) {
      synchroniserLogs();
      
      // Sync personnel toutes les 5 minutes
      if (millis() - lastPersonnelSync > 300000) {
        synchroniserPersonnel();
        lastPersonnelSync = millis();
      }
    }
  }

  // Lecture carte NFC
  uint8_t uid[7];
  uint8_t uidLength;

  if (nfc.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &uidLength)) {
    
    uint32_t cardId = 0;
    if (uidLength == 4) {
      cardId = ((uint32_t)uid[0] << 24) | ((uint32_t)uid[1] << 16) | 
               ((uint32_t)uid[2] << 8) | uid[3];
    }

    DateTime now = rtc.now();

    // ══════════════════════════════════════════════
    // MODE ENROLL - Enregistrement nouveau badge
    // ══════════════════════════════════════════════
    if (currentMode == MODE_ENROLL) {
      Serial.println();
      Serial.println("╔═══════════════════════════════════════════════════╗");
      Serial.println("║         📝 MODE ENREGISTREMENT BADGE              ║");
      Serial.println("╠═══════════════════════════════════════════════════╣");
      
      Serial.print("║ 🏷️  UID: ");

for (uint8_t i = 0; i < uidLength; i++) {
        if (uid[i] < 0x10) Serial.print("0");
        Serial.print(uid[i], HEX);
        Serial.print(" ");
      }
      Serial.println();
      Serial.printf("║ 🔢 ID: %lu\n", cardId);
      
      // Vérifier si carte déjà existante
      int existant = rechercherPersonnel(cardId);
      if (existant >= 0) {
        Serial.println("╠═══════════════════════════════════════════════════╣");
        Serial.println("║     ⚠️ CARTE DÉJÀ ENREGISTRÉE !                   ║");
        Serial.printf("║     Nom: %s\n", personnelDB[existant].nom);
        Serial.println("╚═══════════════════════════════════════════════════╝");
        accesRefuse();
      } else {
        // Envoyer au serveur pour association
        if (WiFi.status() == WL_CONNECTED) {
          HTTPClient http;
          String url = String(serverURL) + "/badge/enroll";
          
          http.begin(url);
          http.addHeader("Content-Type", "application/json");
          http.setTimeout(10000);
          
          StaticJsonDocument<256> doc;
          doc["cardId"] = cardId;
          doc["deviceId"] = deviceID;
          doc["campus"] = campusName;
          doc["sessionId"] = enrollSessionId;
          doc["timestamp"] = getDateTimeString(now);
          
          String payload;
          serializeJson(doc, payload);
          
          int httpCode = http.POST(payload);
          String response = http.getString();
          http.end();
          
          if (httpCode == 200 || httpCode == 201) {
            Serial.println("╠═══════════════════════════════════════════════════╣");
            Serial.println("║     ✅ CARTE ENVOYÉE AU SERVEUR                   ║");
            Serial.println("║     En attente d'association...                   ║");
            Serial.println("╚═══════════════════════════════════════════════════╝");
            accesEnroll();
          } else {
            Serial.println("╠═══════════════════════════════════════════════════╣");
            Serial.println("║     ❌ ERREUR SERVEUR                             ║");
            Serial.println("╚═══════════════════════════════════════════════════╝");
            accesRefuse();
          }
        } else {
          Serial.println("╠═══════════════════════════════════════════════════╣");
          Serial.println("║     ❌ PAS DE CONNEXION - ENROLL IMPOSSIBLE        ║");
          Serial.println("╚═══════════════════════════════════════════════════╝");
          accesRefuse();
        }
      }
      
      // Retour mode normal
      currentMode = MODE_NORMAL;
      digitalWrite(LED_BLEUE, LOW);
      enrollSessionId = "";
      delay(2000);
      return;
    }

    // ══════════════════════════════════════════════
    // MODE NORMAL - Contrôle d'accès
    // ══════════════════════════════════════════════
    int personnelIndex = rechercherPersonnel(cardId);
    
    Serial.println();
    Serial.println("╔═══════════════════════════════════════════════════╗");
    Serial.println("║               🔍 BADGE DÉTECTÉ                    ║");
    Serial.println("╠═══════════════════════════════════════════════════╣");
    
    Serial.printf("║ 📅 %02d/%02d/%04d à %02d:%02d:%02d\n",
                  now.day(), now.month(), now.year(),
                  now.hour(), now.minute(), now.second());
    Serial.printf("║ 📍 Lieu: %s\n", campusName);
    
    Serial.print("║ 🏷️  UID: ");
    for (uint8_t i = 0; i < uidLength; i++) {
      if (uid[i] < 0x10) Serial.print("0");
      Serial.print(uid[i], HEX);
      Serial.print(" ");
    }
    Serial.println();
    Serial.printf("║ 🔢 ID: %lu\n", cardId);
    
    Serial.println("╠═══════════════════════════════════════════════════╣");

    if (personnelIndex >= 0) {
      Personnel& p = personnelDB[personnelIndex];
      
      Serial.printf("║ 👤 Nom: %s\n", p.nom);
      Serial.printf("║ 🔖 Matricule: %s\n", p.matricule);
      Serial.printf("║ 💼 Poste: %s\n", p.poste);
      
      if (!p.actif) {
        Serial.println("╠═══════════════════════════════════════════════════╣");

Serial.println("║     🚫 BADGE DÉSACTIVÉ                            ║");
        Serial.println("╚═══════════════════════════════════════════════════╝");
        enregistrerAcces(cardId, personnelIndex, now, "BLOCKED");
        accesRefuse();
      }
      else if (!p.autorise) {
        Serial.println("╠═══════════════════════════════════════════════════╣");
        Serial.println("║     ❌❌❌ ACCÈS REFUSÉ ❌❌❌                      ║");
        Serial.println("╚═══════════════════════════════════════════════════╝");
        enregistrerAcces(cardId, personnelIndex, now, "DENIED");
        accesRefuse();
      }
      else {
        // Vérifier anti-double scan
        if (verifierAntiDouble(cardId)) {
          Serial.println("╠═══════════════════════════════════════════════════╣");
          Serial.println("║     ⏱️ SCAN IGNORÉ (déjà scanné récemment)        ║");
          Serial.println("╚═══════════════════════════════════════════════════╝");
          // Petit bip pour indiquer que c'est pris en compte mais ignoré
          tone(BUZZER, 1000, 100);
          digitalWrite(LED_VERTE, HIGH);
          delay(300);
          digitalWrite(LED_VERTE, LOW);
        } else {
          // Déterminer type d'accès (IN/OUT)
          String typeAcces = determinerTypeAcces(cardId);
          
          Serial.printf("║ 🚪 Type: %s\n", typeAcces.c_str());
          Serial.println("╠═══════════════════════════════════════════════════╣");
          Serial.println("║     ✅✅✅ ACCÈS AUTORISÉ ✅✅✅                   ║");
          Serial.println("╚═══════════════════════════════════════════════════╝");
          
          enregistrerAcces(cardId, personnelIndex, now, typeAcces.c_str());
          ajouterCache(cardId, typeAcces.c_str());
          accesAutorise();
        }
      }
    } 
    else {
      Serial.println("║ 👤 Nom: INCONNU");
      Serial.println("║ 💼 Statut: Badge non enregistré");
      Serial.println("╠═══════════════════════════════════════════════════╣");
      Serial.println("║     ⚠️⚠️⚠️ BADGE INCONNU ⚠️⚠️⚠️                     ║");
      Serial.println("╚═══════════════════════════════════════════════════╝");
      enregistrerAcces(cardId, -1, now, "UNKNOWN");
      accesRefuse();
    }

    // Afficher état sync
    int pending = compterLogsNonSyncs();
    if (pending > 0) {
      Serial.printf("📊 [%d logs en attente de sync]\n", pending);
    }

    delay(1500);
  }
}

// ================== SPIFFS ==================
void setupSPIFFS() {
  Serial.print("💾 Initialisation SPIFFS... ");
  if (!SPIFFS.begin(true)) {
    Serial.println("❌ Erreur !");
  } else {
    Serial.println("✅ OK");
  }
}

// ================== WIFI ==================
void setupWiFi() {
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  delay(100);

  Serial.print("📶 Connexion WiFi");
  WiFi.begin(ssid, password);
  
  int timeout = 0;
  while (WiFi.status() != WL_CONNECTED && timeout < 30) {
    delay(500);
    Serial.print(".");
    timeout++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println(" ✅ Connecté !");
    Serial.print("   IP: ");
    Serial.println(WiFi.localIP());
    
    configTime(gmtOffset_sec, daylightOffset_sec, ntpServer);
    Serial.print("🌐 Synchronisation NTP");
    
    int retry = 0;
    while (!getLocalTime(&ntpTime) && retry < 10) {
      Serial.print(".");
      delay(1000);
      retry++;
    }
    
    if (retry < 10) {
      Serial.println(" ✅ OK");
      ntpSuccess = true;
    } else {
      Serial.println(" ❌ Échec");
    }
  } else {
    Serial.println(" ⚠️ Mode OFFLINE");
  }
}

// ================== WEB SERVER ==================
void setupWebServer() {
  server.on("/", HTTP_GET, handleRoot);
  server.on("/api/status", HTTP_GET, handleGetStatus);
  server.on("/api/logs", HTTP_GET, handleGetLogs);
  server.on("/api/personnel/sync", HTTP_GET, handleSyncPersonnel);
  server.on("/api/logs/clear", HTTP_POST, handleClearLogs);
  server.on("/api/enroll/start", HTTP_POST, handleSetEnrollMode);
  server.on("/api/enroll/cancel", HTTP_POST, handleCancelEnroll);
  
  server.begin();
  Serial.

println("🌐 Serveur Web démarré");
}

// ================== API HANDLERS ==================

void handleRoot() {
  String html = "<!DOCTYPE html><html><head><meta charset='UTF-8'>";
  html += "<title>NFC Access Control - " + String(deviceID) + "</title>";
  html += "<style>";
  html += "body{font-family:Arial,sans-serif;background:#0f172a;color:#e2e8f0;padding:20px;margin:0;}";
  html += ".container{max-width:800px;margin:0 auto;}";
  html += ".card{background:#1e293b;border-radius:12px;padding:20px;margin:15px 0;box-shadow:0 4px 6px rgba(0,0,0,0.3);}";
  html += ".header{text-align:center;padding:20px 0;}";
  html += ".status{display:inline-block;padding:5px 15px;border-radius:20px;font-size:14px;}";
  html += ".online{background:#22c55e;color:#fff;}";
  html += ".offline{background:#ef4444;color:#fff;}";
  html += ".enroll{background:#3b82f6;color:#fff;}";
  html += "h1{margin:0;font-size:24px;}";
  html += "h2{color:#94a3b8;font-size:18px;margin-top:0;}";
  html += ".stat{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #334155;}";
  html += ".stat:last-child{border-bottom:none;}";
  html += ".btn{background:#3b82f6;color:#fff;border:none;padding:12px 24px;border-radius:8px;cursor:pointer;font-size:14px;margin:5px;}";
  html += ".btn:hover{background:#2563eb;}";
  html += ".btn.danger{background:#ef4444;}.btn.danger:hover{background:#dc2626;}";
  html += ".btn.success{background:#22c55e;}.btn.success:hover{background:#16a34a;}";
  html += "</style></head><body>";
  
  html += "<div class='container'>";
  html += "<div class='header'>";
  html += "<h1>🔐 Contrôle d'Accès NFC</h1>";
  html += "<h2>" + String(campusName) + "</h2>";
  
  if (currentMode == MODE_ENROLL) {
    html += "<span class='status enroll'>MODE ENREGISTREMENT</span>";
  } else {
    html += "<span class='status online'>EN LIGNE</span>";
  }
  html += "</div>";
  
  html += "<div class='card'>";
  html += "<h3>📊 État du Système</h3>";
  
  DateTime now = rtc.now();
  char dateStr[25];
  sprintf(dateStr, "%02d/%02d/%04d %02d:%02d:%02d", 
          now.day(), now.month(), now.year(),
          now.hour(), now.minute(), now.second());
  
  html += "<div class='stat'><span>Device ID</span><span>" + String(deviceID) + "</span></div>";
  html += "<div class='stat'><span>Heure</span><span>" + String(dateStr) + "</span></div>";
  html += "<div class='stat'><span>Personnel chargé</span><span>" + String(personnelCount) + "</span></div>";
  html += "<div class='stat'><span>Logs en attente</span><span>" + String(compterLogsNonSyncs()) + "</span></div>";
  html += "<div class='stat'><span>WiFi</span><span>" + String(WiFi.status() == WL_CONNECTED ? "Connecté" : "Déconnecté") + "</span></div>";
  html += "</div>";
  
  html += "<div class='card'>";
  html += "<h3>🎮 Actions</h3>";
  html += "<button class='btn success' onclick=\"fetch('/api/enroll/start',{method:'POST'}).then(()=>location.reload())\">📝 Mode Enregistrement</button>";
  html += "<button class='btn' onclick=\"fetch('/api/personnel/sync').then(()=>location.reload())\">🔄 Sync Personnel</button>";
  html += "<button class='btn danger' onclick=\"if(confirm('Effacer les logs synchronisés ?'))fetch('/api/logs/clear',{method:'POST'}).then(()=>location.reload())\">🗑️ Vider Logs</button>";
  html += "</div>";
  
  html += "<div class='card'>";
  html += "<h3>🔗 API Endpoints</h3>";
  html += "<div class='stat'><span>GET /api/status</span><span>État du système</span></div>";
  html += "<div class='stat'><span>GET /api/logs</span><span>Récupérer les logs</span></div>";
  html += "<div class='stat'><span>GET /api/personnel/sync</span><span>Synchroniser personnel</span></div>";
  html += "<div class='stat'><span>POST /api/enroll/start</span><span>Démarrer enregistrement</span></div>";
  html += "<div class='stat'><span>POST /api/enroll/cancel</span><span>Annuler enregistrement</span></div>";
  html += "<div class='stat'><span>POST /api/logs/clear</span><span>Effacer logs sync</span></div>";
  html += "</div>";
  
  html += "</div></body></html>";
  
  server.send(200, "text/html", html);
}

void handleGetStatus() {
  StaticJsonDocument<512> doc;
  
  doc["deviceId"] = deviceID;
  doc["campus"] = campusName;
  doc["mode"] = (currentMode == MODE_ENROLL) ? "ENROLL" : "NORMAL";
  doc["wifiConnected"] = (WiFi.status() == WL_CONNECTED);
  doc["pendingLogs"] = compterLogsNonSyncs();
  doc["personnelCount"] = personnelCount;
  doc["cacheCount"] = cacheCount;
  
  DateTime now = rtc.now();
  doc["dateTime"] = getDateTimeString(now);
  doc["uptime"] = millis() / 1000;
  
  if (currentMode == MODE_ENROLL) {
    doc["enrollTimeout"] = (ENROLL_TIMEOUT - (millis() - enrollStartTime)) / 1000;
  }
  
  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
}

void handleGetLogs() {
  if (!SPIFFS.exists(LOG_FILE)) {
    server.send(200, "application/json", "[]");
    return;
  }
  
  File file = SPIFFS.open(LOG_FILE, "r");
  if (!file) {
    server.send(500, "application/json", "{\"error\":\"Cannot read file\"}");
    return;
  }
  
  String content = file.readString();
  file.close();
  server.send(200, "application/json", content);
}

void handleSyncPersonnel() {
  synchroniserPersonnel();
  
  StaticJsonDocument<256> doc;
  doc["status"] = "ok";
  doc["personnelCount"] = personnelCount;
  
  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
}

void handleClearLogs() {
  if (SPIFFS.exists(LOG_FILE)) {
    File file = SPIFFS.open(LOG_FILE, "r");
    String content = file.readString();
    file.close();
    
    DynamicJsonDocument doc(16384);
    DeserializationError error = deserializeJson(doc, content);
    
    if (!error) {
      DynamicJsonDocument newDoc(16384);
      JsonArray newArray = newDoc.to<JsonArray>();
      
      JsonArray array = doc.as<JsonArray>();
      for (JsonObject log : array) {
        if (!log["synced"].as<bool>()) {
          newArray.add(log);
        }
      }
      
      File newFile = SPIFFS.open(LOG_FILE, "w");
      serializeJson(newDoc, newFile);
      newFile.close();
    }
  }
  
  server.send(200, "application/json", "{\"status\":\"ok\"}");
}

void handleSetEnrollMode() {
  currentMode = MODE_ENROLL;
  enrollStartTime = millis();
  enrollSessionId = String(millis());
  
  Serial.println("📝 Mode ENROLL activé");
  tonaliteEnroll();
  
  StaticJsonDocument<256> doc;
  doc["status"] = "ok";
  doc["mode"] = "ENROLL";
  doc["sessionId"] = enrollSessionId;
  doc["timeout"] = ENROLL_TIMEOUT / 1000;
  
  String response;
  serializeJson(doc, response);
  server.send(200, "application/json", response);
}

void handleCancelEnroll() {
  currentMode = MODE_NORMAL;
  digitalWrite(LED_BLEUE, LOW);
  enrollSessionId = "";
  
  Serial.println("📝 Mode ENROLL annulé");
  
  server.send(200, "application/json", "{\"status\":\"ok\",\"mode\":\"NORMAL\"}");
}

// ================== PERSONNEL ==================

void chargerPersonnel() {
  Serial.print("👥 Chargement personnel... ");
  
  if (!SPIFFS.exists(PERSONNEL_FILE)) {
    Serial.println("Fichier non trouvé, base vide");
    personnelCount = 0;
    return;
  }
  
  File file = SPIFFS.open(PERSONNEL_FILE, "r");
  if (!file) {
    Serial.println("Erreur lecture");
    return;
  }
  
  DynamicJsonDocument doc(16384);
  DeserializationError error = deserializeJson(doc, file);
  file.close();
  
  if (error) {
    Serial.println("Erreur JSON");
    return;
  }
  
  JsonArray array = doc.as<JsonArray>();
  personnelCount = 0;
  
  for (JsonObject p : array) {
    if (personnelCount >= MAX_PERSONNEL) break;
    
    personnelDB[personnelCount].cardId = p["cardId"].as<uint32_t>();
    strncpy(personnelDB[personnelCount].nom, p["nom"] | "Inconnu", sizeof(personnelDB[personnelCount].nom));
    strncpy(personnelDB[personnelCount].matricule, p["matricule"] | "", sizeof(personnelDB[personnelCount].matricule));
    strncpy(personnelDB[personnelCount].poste, p["poste"] | "", sizeof(personnelDB[personnelCount].poste));
    personnelDB[personnelCount].autorise = p["autorise"] | false;
    personnelDB[personnelCount].actif = p["actif"] | true;
    
    personnelCount++;
  }
  
  Serial.printf("%d personnes\n", personnelCount);
}

void sauvegarderPersonnel() {
  DynamicJsonDocument doc(16384);
  JsonArray array = doc.to<JsonArray>();
  
  for (int i = 0; i < personnelCount; i++) {
    JsonObject p = array.createNestedObject();
    p["cardId"] = personnelDB[i].cardId;
    p["nom"] = personnelDB[i].nom;
    p["matricule"] = personnelDB[i].matricule;
    p["poste"] = personnelDB[i].poste;
    p["autorise"] = personnelDB[i].autorise;
    p["actif"] = personnelDB[i].actif;
  }
  
  File file = SPIFFS.open(PERSONNEL_FILE, "w");
  serializeJson(doc, file);
  file.close();
}

int rechercherPersonnel(uint32_t cardId) {
  for (int i = 0; i < personnelCount; i++) {
    if (personnelDB[i].cardId == cardId) return i;
  }
  return -1;
}

void synchroniserPersonnel() {
  if (WiFi.status() != WL_CONNECTED) return;
  
  Serial.print("🔄 Synchronisation personnel... ");
  
  HTTPClient http;
  String url = String(serverURL) + "/personnel/sync?deviceId=" + String(deviceID);
  
  http.begin(url);
  http.setTimeout(10000);
  
  int httpCode = http.GET();
  
  if (httpCode == 200) {
    String payload = http.getString();
    
    DynamicJsonDocument doc(16384);
    DeserializationError error = deserializeJson(doc, payload);
    
    if (!error) {
      JsonArray array = doc.as<JsonArray>();
      personnelCount = 0;
      
      for (JsonObject p : array) {
        if (personnelCount >= MAX_PERSONNEL) break;
        
        personnelDB[personnelCount].cardId = p["cardId"].as<uint32_t>();
        strncpy(personnelDB[personnelCount].nom, p["nom"] | "Inconnu", sizeof(personnelDB[personnelCount].nom));
        strncpy(personnelDB[personnelCount].matricule, p["matricule"] | "", sizeof(personnelDB[personnelCount].matricule));
        strncpy(personnelDB[personnelCount].poste, p["poste"] | "", sizeof(personnelDB[personnelCount].poste));
        personnelDB[personnelCount].autorise = p["autorise"] | false;
        personnelDB[personnelCount].actif = p["actif"] | true;
        
        personnelCount++;
      }
      
      sauvegarderPersonnel();
      Serial.printf("✅ %d personnes\n", personnelCount);
    } else {
      Serial.println("❌ Erreur JSON");
    }
  } else {
    Serial.printf("❌ HTTP %d\n", httpCode);
  }
  
  http.end();
}

// ================== ANTI-DOUBLE SCAN ==================

bool verifierAntiDouble(uint32_t cardId) {
  unsigned long now = millis();
  
  for (int i = 0; i < cacheCount; i++) {
    if (scanCache[i].cardId == cardId) {
      if (now - scanCache[i].timestamp < ANTI_DOUBLE_DELAY) {
        return true;  // Double scan détecté
      }
    }
  }
  
  return false;
}

void ajouterCache(uint32_t cardId, const char* type) {
  // Chercher si existe déjà
  for (int i = 0; i < cacheCount; i++) {
    if (scanCache[i].cardId == cardId) {
      scanCache[i].timestamp = millis();
      strncpy(scanCache[i].type, type, sizeof(scanCache[i].type));
      return;
    }
  }
  
  // Ajouter nouveau
  if (cacheCount < 50) {
    scanCache[cacheCount].cardId = cardId;
    scanCache[cacheCount].timestamp = millis();
    strncpy(scanCache[cacheCount].type, type, sizeof(scanCache[cacheCount].type));
    cacheCount++;
  } else {
    // Remplacer le plus ancien
    int oldest = 0;
    for (int i = 1; i < cacheCount; i++) {
      if (scanCache[i].timestamp < scanCache[oldest].timestamp) {
        oldest = i;
      }
    }
    scanCache[oldest].cardId = cardId;
    scanCache[oldest].timestamp = millis();
    strncpy(scanCache[oldest].type, type, sizeof(scanCache[oldest].type));
  }
}

String determinerTypeAcces(uint32_t cardId) {
  // Chercher le dernier type pour cette carte
  for (int i = 0; i < cacheCount; i++) {
    if (scanCache[i].cardId == cardId) {
      // Alterner IN/OUT
      if (strcmp(scanCache[i].type, "IN") == 0) {
        return "OUT";
      } else {
        return "IN";
      }
    }
  }
  
  // Premier scan de la journée = IN
  return "IN";
}

// ================== LOGS ==================

void enregistrerAcces(uint32_t cardId, int personnelIndex, DateTime now, const char* type) {
  DynamicJsonDocument logDoc(512);
  JsonObject log = logDoc.to<JsonObject>();
  
  log["cardId"] = cardId;
  log["deviceId"] = deviceID;
  log["campus"] = campusName;
  log["timestamp"] = getDateTimeString(now);
  log["type"] = type;
  log["synced"] = false;
  
  if (personnelIndex >= 0) {
    log["nom"] = personnelDB[personnelIndex].nom;
    log["matricule"] = personnelDB[personnelIndex].matricule;
    log["poste"] = personnelDB[personnelIndex].poste;
    log["autorise"] = personnelDB[personnelIndex].autorise;
  } else {
    log["nom"] = "INCONNU";
    log["matricule"] = "";
    log["poste"] = "Non enregistré";
    log["autorise"] = false;
  }
  
  // Essayer d'envoyer au serveur
  if (WiFi.status() == WL_CONNECTED) {
    if (envoyerLogServeur(log)) {
      log["synced"] = true;
      Serial.println("☁️  Log synchronisé");
    }
  }
  
  // Sauvegarder localement
  sauvegarderLogOffline(log);
}

void sauvegarderLogOffline(JsonObject& log) {
  DynamicJsonDocument doc(32768);
  
  if (SPIFFS.exists(LOG_FILE)) {
    File file = SPIFFS.open(LOG_FILE, "r");
    deserializeJson(doc, file);
    file.close();
  }
  
  JsonArray array;
  if (doc.is<JsonArray>()) {
    array = doc.as<JsonArray>();
  } else {
    array = doc.to<JsonArray>();
  }
  
  // Limiter le nombre de logs
  while (array.size() >= MAX_OFFLINE_LOGS) {
    for (int i = 0; i < array.size(); i++) {
      if (array[i]["synced"].as<bool>()) {
        array.remove(i);
        break;
      }
    }
    if (array.size() >= MAX_OFFLINE_LOGS) {
      array.remove(0);
    }
  }
  
  // Ajouter le nouveau log
  array.add(log);
  
  File file = SPIFFS.open(LOG_FILE, "w");
  serializeJson(doc, file);
  file.close();
}

bool envoyerLogServeur(JsonObject& log) {
  if (WiFi.status() != WL_CONNECTED) return false;
  
  HTTPClient http;
  String url = String(serverURL) + "/access";
  
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(5000);
  
  String payload;
  serializeJson(log, payload);
  
  int httpCode = http.POST(payload);
  http.end();
  
  return (httpCode == 200 || httpCode == 201);
}

void synchroniserLogs() {
  if (!SPIFFS.exists(LOG_FILE)) return;
  
  File file = SPIFFS.open(LOG_FILE, "r");
  String content = file.readString();
  file.close();
  
  DynamicJsonDocument doc(32768);
  DeserializationError error = deserializeJson(doc, content);
  if (error) return;
  
  JsonArray array = doc.as<JsonArray>();
  bool updated = false;
  int syncCount = 0;
  
  for (JsonObject log : array) {
    if (!log["synced"].as<bool>()) {
      if (envoyerLogServeur(log)) {
        log["synced"] = true;
        updated = true;
        syncCount++;
      }
    }
  }
  
  if (updated) {
    File newFile = SPIFFS.open(LOG_FILE, "w");
    serializeJson(doc, newFile);
    newFile.close();
    Serial.printf("☁️  %d logs synchronisés\n", syncCount);
  }
}

int compterLogsNonSyncs() {
  if (!SPIFFS.exists(LOG_FILE)) return 0;
  
  File file = SPIFFS.open(LOG_FILE, "r");
  String content = file.readString();
  file.close();
  
  DynamicJsonDocument doc(32768);
  DeserializationError error = deserializeJson(doc, content);
  if (error) return 0;
  
  JsonArray array = doc.as<JsonArray>();
  int count = 0;
  
  for (JsonObject log : array) {
    if (!log["synced"].as<bool>()) count++;
  }
  
  return count;
}

// ================== UTILITAIRES ==================

String getDateTimeString(DateTime dt) {
  char buffer[25];
  sprintf(buffer, "%04d-%02d-%02dT%02d:%02d:%02d",
          dt.year(), dt.month(), dt.day(),
          dt.hour(), dt.minute(), dt.second());
  return String(buffer);
}

void accesAutorise() {
  digitalWrite(LED_VERTE, HIGH);
  tone(BUZZER, 1500, 100);
  delay(120);
  tone(BUZZER, 2000, 100);
  delay(120);
  tone(BUZZER, 2500, 200);
  delay(1000);
  digitalWrite(LED_VERTE, LOW);
}

void accesRefuse() {
  digitalWrite(LED_ROUGE, HIGH);
  tone(BUZZER, 400, 200);
  delay(250);
  tone(BUZZER, 400, 200);
  delay(250);
  tone(BUZZER, 300, 400);

delay(1000);
  digitalWrite(LED_ROUGE, LOW);
}

void accesEnroll() {
  for (int i = 0; i < 3; i++) {
    digitalWrite(LED_BLEUE, HIGH);
    tone(BUZZER, 2000, 100);
    delay(150);
    digitalWrite(LED_BLEUE, LOW);
    delay(100);
  }
}

void tonaliteDemarrage() {
  tone(BUZZER, 800, 100);
  delay(100);
  tone(BUZZER, 1200, 100);
  delay(100);
  tone(BUZZER, 1600, 100);
  delay(100);
  tone(BUZZER, 2000, 200);
}

void tonaliteEnroll() {
  tone(BUZZER, 1000, 200);
  delay(100);
  tone(BUZZER, 1500, 200);
  delay(100);
  tone(BUZZER, 2000, 300);
}