// #include <ESP32Servo.h> // พักไว้ก่อน
#include <WiFi.h>
#include <esp_now.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <TinyGPSPlus.h>

// ================= ตั้งค่า Wi-Fi, Firebase และ Discord =================
const char* ssid = "PeakordRoRr5r5r5";
const char* password = "Pongsinachai";
const char* firebaseUrl = "https://smart-cane-48bb0-default-rtdb.asia-southeast1.firebasedatabase.app";
const char* discord_webhook = "https://discord.com/api/webhooks/1572973246255468644/7I2XJk7HUTEQhmL0YWnaUDNqotpR3kPYKesVA_8Esr4-Qpx0BvEVNMwk353F-QX1w69W";
// =====================================================================

// ================= ตั้งค่าสำหรับเทสต์ในตึก =================
#define USE_HARDWARE_GPS_SERIAL true   // true = อ่าน GPS จริงจาก Serial (U0R), false = พักไว้ตอนเทสต์ในตึก
#define INDOOR_GPS_FALLBACK     false    // true = ถ้า GPS ยังไม่ล็อกดาวเทียม ให้ใช้พิกัดจำลองในตึกแทน null
const double INDOOR_SIM_LAT = 13.736717;
const double INDOOR_SIM_LNG = 100.533169;
// =========================================================

TinyGPSPlus gps;

#define SOS_PIN 13    // ขาปุ่ม SOS (ต่อระหว่าง GPIO 13 กับ GND)

// โครงสร้างข้อมูล ESP-NOW (ต้องตรงกับฝั่งพรีมทุกบรรทัด)
typedef struct struct_message {
  int     node_id;
  int     seq;
  float   distance_cm;   // -1.0 = ไม่พบวัตถุ / timeout
  // ---------- ข้อมูลเพิ่ม ----------
  int     light_pct;     // ความสว่างเทียบแสงปกติ (0-100 %)
  uint8_t is_dark;       // 1 = อยู่ในที่มืด
  uint8_t obstacle;      // 1 = มีสิ่งกีดขวางในระยะเตือน
  uint8_t fall_alert;    // 1 = ฉุกเฉิน (ล้ม / ไม้เท้านอนกับพื้น)
  uint8_t pulse_ok;      // 1 = มีสัญญาณชีพจร (วางนิ้วอยู่)
  float   tilt_deg;      // มุมเอียงจากท่าปกติ (องศา)
  int     bpm;           // ชีพจร (0 = ยังวัดไม่ได้)
} struct_message;

struct_message incomingData;
struct_message latestNodeData;
volatile bool newDataReady = false;
bool hasNodeData = false;

// ตัวแปรหน่วงเวลาและสถานะ SOS
unsigned long lastSosTime = 0;
const unsigned long sosCooldown = 3000;
bool sosActive = false;
bool sosResetSent = true;

unsigned long lastFallAlertTime = 0;
const unsigned long fallAlertCooldown = 15000; // กันแจ้งเตือนล้มซ้ำถี่เกินไปทุก 15 วิ
uint8_t prevFallAlert = 0;

unsigned long lastGpsDbTime = 0;
const unsigned long gpsDbInterval = 5000; // ส่งค่า GPS เข้า Database ทุก 5 วิ

struct LocationInfo {
  bool available;
  bool simulated;
  double lat;
  double lng;
};

LocationInfo getCurrentLocation();
void sendDiscord(String message);
void sendSensorDataToFirebase(const struct_message& data);
void sendSosToFirebase(bool active);
void sendGpsToFirebase();
void readGPS();
String escapeJson(String str);

#if ESP_ARDUINO_VERSION_MAJOR >= 3
void OnDataRecv(const esp_now_recv_info_t * info, const uint8_t *data, int len) {
#else
void OnDataRecv(const uint8_t * mac, const uint8_t *data, int len) {
#endif
  if (len == sizeof(struct_message)) {
    memcpy(&incomingData, data, sizeof(struct_message));
    newDataReady = true;
  }
}

LocationInfo getCurrentLocation() {
  LocationInfo info = {false, false, 0.0, 0.0};
  if (USE_HARDWARE_GPS_SERIAL && gps.location.isValid()) {
    info.available = true;
    info.simulated = false;
    info.lat = gps.location.lat();
    info.lng = gps.location.lng();
    return info;
  }
  if (INDOOR_GPS_FALLBACK) {
    info.available = true;
    info.simulated = true;
    info.lat = INDOOR_SIM_LAT;
    info.lng = INDOOR_SIM_LNG;
  }
  return info;
}

String buildMapsUrl(const LocationInfo& loc) {
  return "https://www.google.com/maps?q=" + String(loc.lat, 6) + "," + String(loc.lng, 6);
}

void setup() {
  Serial.begin(9600);
  delay(300);
  Serial.println("\n=== Gateway Indoor Test Boot ===");

  pinMode(SOS_PIN, INPUT_PULLUP);

  WiFi.mode(WIFI_AP_STA);
  WiFi.begin(ssid, password);
  WiFi.setSleep(false);

  int retry = 0;
  while (WiFi.status() != WL_CONNECTED && retry < 30) {
    delay(500);
    Serial.print(".");
    retry++;
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("WiFi connected! IP: %s, Channel: %d\n",
                  WiFi.localIP().toString().c_str(), WiFi.channel());
  } else {
    Serial.printf("WiFi NOT connected (status=%d). Check 2.4GHz SSID/password.\n", WiFi.status());
  }

  if (esp_now_init() == ESP_OK) {
    esp_now_register_recv_cb(OnDataRecv);
    Serial.println("ESP-NOW ready");
  } else {
    Serial.println("ESP-NOW init failed");
  }

  if (WiFi.status() == WL_CONNECTED) {
    sendSosToFirebase(false); // ตั้งค่าเริ่มต้นให้สถานะ SOS เป็น false
    sendDiscord("✅ ระบบ Gateway + ปุ่ม SOS + ESP-NOW พร้อมทำงานแล้ว!");
  }

  delay(500);
}

void loop() {
  readGPS();

  // 1. รับข้อมูลครบชุดจาก Node ของพรีมผ่าน ESP-NOW แล้วส่งขึ้น Firebase
  if (newDataReady) {
    newDataReady = false;
    noInterrupts();
    latestNodeData = incomingData;
    interrupts();
    hasNodeData = true;

    Serial.printf("[ESP-NOW] seq=%d dist=%.1f bpm=%d tilt=%.1f fall=%d\n",
                  latestNodeData.seq, latestNodeData.distance_cm,
                  latestNodeData.bpm, latestNodeData.tilt_deg, latestNodeData.fall_alert);

    sendSensorDataToFirebase(latestNodeData);

    // แจ้งเตือน Discord ทันทีเมื่อตรวจพบการล้ม/ไม้เท้าเอียงฉุกเฉิน
    if (latestNodeData.fall_alert == 1 &&
        (prevFallAlert == 0 || (millis() - lastFallAlertTime >= fallAlertCooldown))) {
      lastFallAlertTime = millis();
      LocationInfo loc = getCurrentLocation();

      String fallMsg = "⚠️ **ตรวจพบการล้ม/ไม้เท้าเอียงฉุกเฉิน!** (Node " + String(latestNodeData.node_id) + ")\n";
      fallMsg += "📐 มุมเอียง: " + String(latestNodeData.tilt_deg, 1) + " องศา\n";
      if (latestNodeData.bpm > 0) {
        fallMsg += "💓 ชีพจร: " + String(latestNodeData.bpm) + " BPM\n";
      }
      if (loc.available) {
        fallMsg += "📍 พิกัด: " + buildMapsUrl(loc);
        if (loc.simulated) fallMsg += " *(จำลองในตึก)*";
      } else {
        fallMsg += "📍 พิกัด: กำลังค้นหาสัญญาณดาวเทียม";
      }
      sendDiscord(fallMsg);
    }
    prevFallAlert = latestNodeData.fall_alert;
  }

  // 2. ส่งค่า GPS เข้า Firebase ทุกๆ 5 วินาที (/smart_cane/gps.json)
  if (millis() - lastGpsDbTime >= gpsDbInterval) {
    lastGpsDbTime = millis();
    sendGpsToFirebase();
  }

  // 3. เช็กปุ่ม SOS (ส่งสถานะขึ้น Firebase + ส่งพิกัด GPS เข้า Discord)
  if (digitalRead(SOS_PIN) == LOW && (millis() - lastSosTime > sosCooldown)) {
    lastSosTime = millis();
    sosActive = true;
    sosResetSent = false;
    Serial.println("[SOS] Pressed -> sending Firebase & Discord");

    sendSosToFirebase(true);

    LocationInfo loc = getCurrentLocation();
    String sosMsg = "🚨 **SOS ฉุกเฉิน!** ผู้ใช้งานกดปุ่มขอความช่วยเหลือ!\n";
    if (hasNodeData && latestNodeData.bpm > 0) {
      sosMsg += "💓 ชีพจรล่าสุด: " + String(latestNodeData.bpm) + " BPM\n";
    }
    if (loc.available) {
      sosMsg += "📍 พิกัด: " + buildMapsUrl(loc);
      if (loc.simulated) sosMsg += " *(จำลองในตึก)*";
    } else {
      sosMsg += "📍 พิกัด: กำลังค้นหาสัญญาณดาวเทียม (อยู่ในอาคาร)";
    }
    sendDiscord(sosMsg);
  }

  // คืนค่า sos.active = false บน Firebase เมื่อพ้นช่วงคูลดาวน์และไม่ได้กดปุ่มค้างอยู่
  if (sosActive && !sosResetSent && digitalRead(SOS_PIN) == HIGH && (millis() - lastSosTime > sosCooldown)) {
    sosActive = false;
    sosResetSent = true;
    sendSosToFirebase(false);
  }

  delay(20);
}

void readGPS() {
  if (!USE_HARDWARE_GPS_SERIAL) return;
  while (Serial.available() > 0) {
    gps.encode(Serial.read());
  }
}

void sendSosToFirebase(bool active) {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;

  String url = String(firebaseUrl) + "/smart_cane/sos.json";
  if (http.begin(client, url)) {
    http.addHeader("Content-Type", "application/json");

    LocationInfo loc = getCurrentLocation();
    String locPart = "\"simulated\":false,\"lat\":null,\"lng\":null,\"maps_url\":null";
    if (loc.available) {
      locPart = "\"simulated\":" + String(loc.simulated ? "true" : "false") +
                ",\"lat\":" + String(loc.lat, 6) +
                ",\"lng\":" + String(loc.lng, 6) +
                ",\"maps_url\":\"" + buildMapsUrl(loc) + "\"";
    }

    String json = "{\"active\":" + String(active ? "true" : "false") +
                  ",\"alert\":" + String(active ? "true" : "false") +
                  ",\"updated_ms\":" + String(millis()) +
                  "," + locPart + "}";

    http.PUT(json);
    http.end();
  }
}

void sendSensorDataToFirebase(const struct_message& data) {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;

  String distStr = (data.distance_cm < 0) ? "\"invalid\"" : String(data.distance_cm, 1);
  String json = "{"
    "\"node_id\":" + String(data.node_id) + ","
    "\"seq\":" + String(data.seq) + ","
    "\"distance_cm\":" + distStr + ","
    "\"light_pct\":" + String(data.light_pct) + ","
    "\"is_dark\":" + String(data.is_dark ? "true" : "false") + ","
    "\"obstacle\":" + String(data.obstacle ? "true" : "false") + ","
    "\"fall_alert\":" + String(data.fall_alert ? "true" : "false") + ","
    "\"pulse_ok\":" + String(data.pulse_ok ? "true" : "false") + ","
    "\"tilt_deg\":" + String(data.tilt_deg, 1) + ","
    "\"bpm\":" + String(data.bpm) +
  "}";

  String latestUrl = String(firebaseUrl) + "/smart_cane/latest.json";
  if (http.begin(client, latestUrl)) {
    http.addHeader("Content-Type", "application/json");
    http.PUT(json);
    http.end();
  }

  String sensorsUrl = String(firebaseUrl) + "/smart_cane/sensors.json";
  if (http.begin(client, sensorsUrl)) {
    http.addHeader("Content-Type", "application/json");
    http.PUT(json);
    http.end();
  }
}

void sendGpsToFirebase() {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;

  String url = String(firebaseUrl) + "/smart_cane/gps.json";
  if (http.begin(client, url)) {
    http.addHeader("Content-Type", "application/json");

    LocationInfo loc = getCurrentLocation();
    String json;
    if (loc.available) {
      json = "{\"valid\":true,\"simulated\":" + String(loc.simulated ? "true" : "false") +
             ",\"lat\":" + String(loc.lat, 6) +
             ",\"lng\":" + String(loc.lng, 6) +
             ",\"maps_url\":\"" + buildMapsUrl(loc) + "\"}";
    } else {
      json = "{\"valid\":false,\"simulated\":false,\"lat\":null,\"lng\":null,\"maps_url\":null}";
    }

    http.PUT(json);
    http.end();
  }
}

String escapeJson(String str) {
  str.replace("\\", "\\\\");
  str.replace("\"", "\\\"");
  str.replace("\n", "\\n");
  return str;
}

void sendDiscord(String message) {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure();

  HTTPClient http;
  if (http.begin(client, discord_webhook)) {
    http.addHeader("Content-Type", "application/json");
    String payload = "{\"content\":\"" + escapeJson(message) + "\"}";
    http.POST(payload);
    http.end();
  }
}