#include <Wire.h>
#include <math.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

const char* WIFI_SSID = "PeakordRoRr5r5r5";                        
uint8_t gatewayAddress[] = {0xD8, 0xBF, 0xC0, 0x98, 0x15, 0x40};  
#define NODE_ID           1
#define SEND_INTERVAL_MS  1500    


#define TRIG_PIN   5
#define ECHO_PIN   18
#define LDR_PIN    34
#define PULSE_PIN  35
#define I2C_SDA    21
#define I2C_SCL    22

const uint8_t MPU_ADDR = 0x68;

#define DISTANCE_WARNING   100    // cm


#define LDR_DARK_IS_HIGH   true
#define DARK_ON_PERCENT    40
#define DARK_OFF_PERCENT   25
#define ABS_DARK_LEVEL     3600
#define BASELINE_ADAPT     0.02


#define IMPACT_G           2.5
#define TILT_ANGLE_LIMIT   60.0
#define TILT_RECOVER_ANGLE 45.0
#define TILT_HOLD_MS       1500
#define IMPACT_TILT_MS     500
#define IMPACT_WINDOW_MS   2000
#define RECOVER_MS         1000


#define PULSE_SAMPLE_MS    10
#define PULSE_MIN_AMP      40
#define BPM_LOW            50
#define BPM_HIGH           120


#define MPU_INTERVAL_MS    20
#define SENSOR_INTERVAL_MS 500    


typedef struct struct_message {
  int     node_id;
  int     seq;
  float   distance_cm;   // -1.0 = ไม่พบวัตถุ / timeout
  
  int     light_pct;     
  uint8_t is_dark;       
  uint8_t obstacle;     
  uint8_t fall_alert;    
  uint8_t pulse_ok;      
  float   tilt_deg;      
  int     bpm;           
} struct_message;

struct_message myData;
int  seqCounter = 1;
bool espNowOK = false;


bool  mpuOK = false;
float refX = 0, refY = 0, refZ = 1;
float fx = 0, fy = 0, fz = 1;
const float FILTER_ALPHA = 0.1;

float lastTotalG = 0, tiltAngle = 0, peakG = 0;
bool  mpuReadOK = false;

unsigned long lastImpactMs = 0, tiltStartMs = 0, recoverStartMs = 0;
bool  emergency = false;
const char *emergencyReason = "";


float lightBaseline = -1;
bool  isDark = false;


int   pulseRaw = 0;
float pulseDC = -1;
float pulseAmp = 0;
bool  pulseSignalOk = false;
bool  pulseArmed = true;
unsigned long lastBeatMs = 0;

const uint8_t RATE_SIZE = 6;
float   rates[RATE_SIZE];
uint8_t rateSpot = 0, rateCount = 0;
float   bpmAvg = 0;

float lastDistance = -1;
int   lastLightPct = 100;

unsigned long lastMpuMs = 0, lastPulseMs = 0, lastSensorMs = 0, lastSendMs = 0;
bool  lastSentEmergency = false;


//MPU6050

bool mpuWrite(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(val);
  return Wire.endTransmission(true) == 0;
}

bool readAccel(float &ax, float &ay, float &az) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((uint8_t)MPU_ADDR, (size_t)6, true) != 6) return false;

  int16_t rawX = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rawY = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rawZ = (int16_t)((Wire.read() << 8) | Wire.read());

  ax = rawX / 8192.0;   // ช่วง ±4g
  ay = rawY / 8192.0;
  az = rawZ / 8192.0;
  return true;
}

void resetBeats();

void calibrateTilt() {
  Serial.println("[MPU] กำลังคาลิเบรตท่าปกติ... วางให้นิ่ง 1 วินาที");
  delay(500);

  float sx = 0, sy = 0, sz = 0;
  int n = 0;
  for (int i = 0; i < 100; i++) {
    float x, y, z;
    if (readAccel(x, y, z)) { sx += x; sy += y; sz += z; n++; }
    delay(10);
  }

  float mag = sqrt(sx * sx + sy * sy + sz * sz);
  if (n == 0 || mag < 0.01) {
    Serial.println("[MPU] คาลิเบรตไม่สำเร็จ อ่านค่า MPU6050 ไม่ได้");
    return;
  }

  refX = sx / mag;  refY = sy / mag;  refZ = sz / mag;
  fx = sx / n;      fy = sy / n;      fz = sz / n;
  tiltStartMs = recoverStartMs = lastImpactMs = 0;
  emergency = false;
  resetBeats();
  Serial.println("[MPU] คาลิเบรตท่าปกติเสร็จ");
}

void updateMPU() {
  float ax, ay, az;
  mpuReadOK = mpuOK && readAccel(ax, ay, az);
  if (!mpuReadOK) return;

  unsigned long now = millis();
  lastTotalG = sqrt(ax * ax + ay * ay + az * az);
  if (lastTotalG > peakG) peakG = lastTotalG;

  fx += FILTER_ALPHA * (ax - fx);
  fy += FILTER_ALPHA * (ay - fy);
  fz += FILTER_ALPHA * (az - fz);

  float fmag = sqrt(fx * fx + fy * fy + fz * fz);
  if (fmag > 0.1) {
    float c = constrain((fx * refX + fy * refY + fz * refZ) / fmag, -1.0f, 1.0f);
    tiltAngle = acos(c) * 180.0 / PI;
  }

  if (lastTotalG > IMPACT_G) lastImpactMs = now;

  if (!emergency) {
    if (tiltAngle > TILT_ANGLE_LIMIT) {
      if (tiltStartMs == 0) tiltStartMs = now;
      unsigned long tiltFor = now - tiltStartMs;
      bool recentImpact = lastImpactMs != 0 &&
                          (lastImpactMs >= tiltStartMs ||
                           tiltStartMs - lastImpactMs < IMPACT_WINDOW_MS);

      if (recentImpact && tiltFor >= IMPACT_TILT_MS) {
        emergency = true;
        emergencyReason = "ล้มกระแทกพื้น";
      } else if (tiltFor >= TILT_HOLD_MS) {
        emergency = true;
        emergencyReason = "ไม้เท้าเอียง/นอนอยู่กับพื้น";
      }
      if (emergency) {
        recoverStartMs = 0;
        Serial.printf("\n[ฉุกเฉิน] %s\n\n", emergencyReason);
      }
    } else {
      tiltStartMs = 0;
    }
  } else {
    if (tiltAngle < TILT_RECOVER_ANGLE) {
      if (recoverStartMs == 0) recoverStartMs = now;
      if (now - recoverStartMs >= RECOVER_MS) {
        emergency = false;
        tiltStartMs = lastImpactMs = 0;
        Serial.println("\n[แจ้ง] ไม้เท้ากลับสู่ท่าปกติแล้ว ยกเลิกสถานะฉุกเฉิน\n");
      }
    } else {
      recoverStartMs = 0;
    }
  }
}

// Pulse Sensor (XD-58C)
void resetBeats() {
  rateSpot = rateCount = 0;
  bpmAvg = 0;
  lastBeatMs = 0;
  pulseArmed = true;
}

bool bpmIsValid() {
  return pulseSignalOk && rateCount >= 3 && lastBeatMs != 0 &&
         (millis() - lastBeatMs) < 3000;
}

void updatePulse() {
  int raw = analogRead(PULSE_PIN);
  pulseRaw = raw;
  unsigned long now = millis();

  if (pulseDC < 0) pulseDC = raw;
  pulseDC += 0.01 * (raw - pulseDC);
  float ac = raw - pulseDC;

  pulseAmp *= 0.995;
  if (fabs(ac) > pulseAmp) pulseAmp = fabs(ac);

  if (pulseAmp < PULSE_MIN_AMP) {
    if (pulseSignalOk) resetBeats();
    pulseSignalOk = false;
    return;
  }
  pulseSignalOk = true;

  float threshold = 0.5 * pulseAmp;
  if (pulseArmed && ac > threshold && (lastBeatMs == 0 || now - lastBeatMs > 300)) {
    if (lastBeatMs != 0) {
      float bpm = 60000.0 / (float)(now - lastBeatMs);
      if (bpm >= 30 && bpm <= 200) {
        rates[rateSpot] = bpm;
        rateSpot = (rateSpot + 1) % RATE_SIZE;
        if (rateCount < RATE_SIZE) rateCount++;

        float sum = 0;
        for (uint8_t i = 0; i < rateCount; i++) sum += rates[i];
        bpmAvg = sum / rateCount;
      }
    }
    lastBeatMs = now;
    pulseArmed = false;
  }

  if (!pulseArmed && ac < 0) pulseArmed = true;
  if (lastBeatMs != 0 && now - lastBeatMs > 3000) resetBeats();
}

// LDR
int readLightRaw() {
  long sum = 0;
  for (int i = 0; i < 20; i++) {
    sum += analogRead(LDR_PIN);
    delayMicroseconds(100);
  }
  return sum / 20;
}

int darkLevel(int raw) {
  return LDR_DARK_IS_HIGH ? raw : 4095 - raw;
}

void resetLightBaseline() {
  lightBaseline = darkLevel(readLightRaw());
  isDark = false;
  Serial.printf("[แสง] ตั้งแสงตอนนี้เป็นแสงปกติแล้ว (ระดับ %d)\n", (int)lightBaseline);
}

int updateLight(int raw) {
  int d = darkLevel(raw);
  if (lightBaseline < 0) lightBaseline = d;

  if (d < lightBaseline) lightBaseline += 0.5 * (d - lightBaseline);

  float room = 4095.0 - lightBaseline;
  if (room < 300) room = 300;
  int dropPct = constrain((int)((d - lightBaseline) * 100.0 / room), 0, 100);

  if (!isDark && (dropPct > DARK_ON_PERCENT || d > ABS_DARK_LEVEL)) {
    isDark = true;
  } else if (isDark && dropPct < DARK_OFF_PERCENT && d < ABS_DARK_LEVEL - 200) {
    isDark = false;
  }

  if (!isDark) lightBaseline += BASELINE_ADAPT * (d - lightBaseline);
  return dropPct;
}


// HC-SR04
float readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long duration = pulseIn(ECHO_PIN, HIGH, 30000);
  if (duration == 0) return -1;
  return duration * 0.0343 / 2.0;
}

// ESP-NOW
int32_t getWiFiChannel(const char *ssid) {
  int32_t n = WiFi.scanNetworks();
  for (int32_t i = 0; i < n; i++) {
    if (!strcmp(ssid, WiFi.SSID(i).c_str())) return WiFi.channel(i);
  }
  return 0;   // ไม่เจอ
}

void setupEspNow() {
  WiFi.mode(WIFI_STA);

  Serial.printf("[ESP-NOW] กำลังค้นหา Hotspot \"%s\"...\n", WIFI_SSID);
  int32_t channel = getWiFiChannel(WIFI_SSID);
  if (channel == 0) {
    Serial.println("[ESP-NOW] ไม่เจอ Hotspot ของ Gateway! ใช้ช่อง 1 แทน (เปิด Hotspot แล้วกด EN/RST ใหม่)");
    channel = 1;
  }

  esp_wifi_set_promiscuous(true);
  esp_wifi_set_channel(channel, WIFI_SECOND_CHAN_NONE);
  esp_wifi_set_promiscuous(false);
  Serial.printf("[ESP-NOW] ล็อก Wi-Fi Channel: %d\n", channel);

  if (esp_now_init() != ESP_OK) {
    Serial.println("[ESP-NOW] เริ่มต้นไม่สำเร็จ!");
    return;
  }

  esp_now_peer_info_t peerInfo = {};
  memcpy(peerInfo.peer_addr, gatewayAddress, 6);
  peerInfo.channel = channel;
  peerInfo.encrypt = false;
  if (esp_now_add_peer(&peerInfo) != ESP_OK) {
    Serial.println("[ESP-NOW] เพิ่ม Gateway ไม่สำเร็จ!");
    return;
  }

  espNowOK = true;
  Serial.printf("[ESP-NOW] พร้อมส่ง (ขนาดแพ็กเก็ต %d bytes)\n", (int)sizeof(struct_message));
}

void sendToGateway(const char *why) {
  bool bpmOk = bpmIsValid();

  myData.node_id     = NODE_ID;
  myData.seq         = seqCounter++;
  myData.distance_cm = lastDistance;
  myData.light_pct   = lastLightPct;
  myData.is_dark     = isDark ? 1 : 0;
  myData.obstacle    = (lastDistance > 0 && lastDistance <= DISTANCE_WARNING) ? 1 : 0;
  myData.fall_alert  = emergency ? 1 : 0;
  myData.pulse_ok    = pulseSignalOk ? 1 : 0;
  myData.tilt_deg    = tiltAngle;
  myData.bpm         = bpmOk ? (int)round(bpmAvg) : 0;

  if (!espNowOK) {
    Serial.println("[ESP-NOW] ยังไม่พร้อม ไม่ได้ส่ง");
    return;
  }

  esp_err_t result = esp_now_send(gatewayAddress, (uint8_t *)&myData, sizeof(myData));
  Serial.printf("[ESP-NOW] %s seq %d (%s)\n",
                result == ESP_OK ? "ส่งสำเร็จ" : "ส่งไม่สำเร็จ", myData.seq, why);
}


// Serial
void handleSerial() {
  while (Serial.available()) {
    char ch = tolower(Serial.read());
    if (ch == 'c' && mpuOK) calibrateTilt();
    else if (ch == 'l')     resetLightBaseline();
  }
}


// แสดงผล
void printStatus(int lightRaw) {
  bool bpmOk = bpmIsValid();

  Serial.println("----------------------------------------");

  if (lastDistance < 0) {
    Serial.println("ระยะ   : ไม่พบวัตถุ (> 4 m)");
  } else {
    Serial.printf("ระยะ   : %6.1f cm   %s\n", lastDistance,
                  lastDistance <= DISTANCE_WARNING ? "[มีสิ่งกีดขวาง]" : "ทางโล่ง");
  }

  Serial.printf("แสง    : %3d %% ของปกติ  (raw %4d, ปกติ %4d)   %s\n",
                lastLightPct, lightRaw,
                (int)(LDR_DARK_IS_HIGH ? lightBaseline : 4095 - lightBaseline),
                isDark ? "[มืด]" : "สว่าง");

  if (!mpuReadOK) {
    Serial.println("เอียง   : อ่านค่า MPU6050 ไม่ได้");
  } else {
    Serial.printf("เอียง   : %5.1f องศา   แรงรวม %.2f g   (สูงสุดช่วงนี้ %.2f g)\n",
                  tiltAngle, lastTotalG, peakG);
  }
  peakG = 0;

  if (!pulseSignalOk) {
    Serial.printf("ชีพจร  : ไม่มีสัญญาณ - วางนิ้วบนเซนเซอร์  (raw %4d, ขนาดสัญญาณ %d)\n",
                  pulseRaw, (int)pulseAmp);
  } else if (!bpmOk) {
    Serial.printf("ชีพจร  : กำลังวัด... วางนิ้วนิ่ง ๆ  (ขนาดสัญญาณ %d)\n", (int)pulseAmp);
  } else {
    Serial.printf("ชีพจร  : %d BPM  (ขนาดสัญญาณ %d)\n", (int)round(bpmAvg), (int)pulseAmp);
  }

  if (lastDistance > 0 && lastDistance <= DISTANCE_WARNING)
    Serial.println("[เตือน] พบสิ่งกีดขวางด้านหน้า");
  if (isDark)
    Serial.println("[เตือน] อยู่ในพื้นที่มืด");
  if (bpmOk && bpmAvg < BPM_LOW)
    Serial.printf("[เตือน] ชีพจรต่ำผิดปกติ (%d BPM)\n", (int)round(bpmAvg));
  if (bpmOk && bpmAvg > BPM_HIGH)
    Serial.printf("[เตือน] ชีพจรสูงผิดปกติ (%d BPM)\n", (int)round(bpmAvg));

  if (emergency)             Serial.printf("สถานะ  : [ฉุกเฉิน] %s\n", emergencyReason);
  else if (tiltStartMs != 0) Serial.println("สถานะ  : เอียงเกินเกณฑ์... กำลังตรวจสอบ");
  else                       Serial.println("สถานะ  : ปกติ");
}


void setup() {
  Serial.setTxBufferSize(1024);
  Serial.begin(115200);
  delay(200);

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  analogReadResolution(12);
  analogSetPinAttenuation(LDR_PIN, ADC_11db);
  analogSetPinAttenuation(PULSE_PIN, ADC_11db);

  Wire.begin(I2C_SDA, I2C_SCL);
  mpuOK = mpuWrite(0x6B, 0x00);
  if (mpuOK) {
    mpuWrite(0x1C, 0x08);   // ±4g
    mpuWrite(0x1A, 0x03);   // DLPF ~44Hz
    Serial.println("[MPU6050] เชื่อมต่อสำเร็จ");
    calibrateTilt();
  } else {
    Serial.println("[MPU6050] หาเซนเซอร์ไม่เจอ! เช็คสาย SDA(21), SCL(22), 3V3, GND");
  }

  resetLightBaseline();
  setupEspNow();

  Serial.println("คำสั่งเสริม: c = ตั้งท่าปกติไม้เท้าใหม่, l = ตั้งแสงตอนนี้เป็นแสงปกติ");
}

void loop() {
  handleSerial();

  unsigned long now = millis();

  if (now - lastPulseMs >= PULSE_SAMPLE_MS) {
    lastPulseMs = now;
    updatePulse();
  }

  if (now - lastMpuMs >= MPU_INTERVAL_MS) {
    lastMpuMs = now;
    updateMPU();
  }

  // ฉุกเฉินเกิดขึ้น/ยกเลิก -> ส่งไป Gateway ทันที ไม่ต้องรอรอบ
  if (emergency != lastSentEmergency) {
    lastSentEmergency = emergency;
    sendToGateway(emergency ? "ฉุกเฉิน!" : "ยกเลิกฉุกเฉิน");
    lastSendMs = now;
  }

  // อ่านระยะ/แสง + แสดงผล
  if (now - lastSensorMs >= SENSOR_INTERVAL_MS) {
    lastSensorMs = now;
    lastDistance = readDistanceCm();
    int lightRaw = readLightRaw();
    lastLightPct = 100 - updateLight(lightRaw);
    printStatus(lightRaw);
  }

  // ส่งข้อมูลตามรอบ
  if (now - lastSendMs >= SEND_INTERVAL_MS) {
    lastSendMs = now;
    sendToGateway("ตามรอบ");
  }
}
