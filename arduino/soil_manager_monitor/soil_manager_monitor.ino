#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <DHT.h>

// --------------------- PINS ---------------------
#define DHTPIN 7
#define DHTTYPE DHT11
#define SOIL_PIN A1
#define LDR_PIN 3

DHT dht(DHTPIN, DHTTYPE);
LiquidCrystal_I2C lcd(0x27, 16, 2);

int screen = 0;
int soilThreshold = 950;
const bool SOIL_DRY_WHEN_LOW = false;
const bool SOIL_TEST_MODE = false;
const bool DHT_TEST_MODE = false;
const int DHT_SMOOTH_SAMPLES = 6;
const float DHT_EMA_ALPHA = 0.25f;

float smoothTemperature = 0.0f;
float smoothHumidity = 0.0f;
bool hasSmooth = false;

static void emitJson(float temperature, float humidity, int soilValue, const char *soilText,
                     const char *lightText, const char *status) {
  Serial.print("{\"temperature\":");
  Serial.print(temperature, 1);
  Serial.print(",\"humidity\":");
  Serial.print(humidity, 1);
  Serial.print(",\"soilValue\":");
  Serial.print(soilValue);
  Serial.print(",\"soilStatus\":\"");
  Serial.print(soilText);
  Serial.print("\",\"lightStatus\":\"");
  Serial.print(lightText);
  Serial.print("\",\"cropStatus\":\"");
  Serial.print(status);
  Serial.println("\"}");
}

static bool readDhtAverage(float &temperature, float &humidity, int sampleDelayMs) {
  float tempSum = 0;
  float humSum = 0;
  int valid = 0;
  for (int i = 0; i < DHT_SMOOTH_SAMPLES; i++) {
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t) && !isnan(h)) {
      tempSum += t;
      humSum += h;
      valid++;
    }
    delay(sampleDelayMs);
  }
  if (valid == 0) return false;
  temperature = tempSum / valid;
  humidity = humSum / valid;
  return true;
}

static void applyEma(float newTemp, float newHum, float &outTemp, float &outHum) {
  if (!hasSmooth) {
    smoothTemperature = newTemp;
    smoothHumidity = newHum;
    hasSmooth = true;
  } else {
    smoothTemperature = smoothTemperature + DHT_EMA_ALPHA * (newTemp - smoothTemperature);
    smoothHumidity = smoothHumidity + DHT_EMA_ALPHA * (newHum - smoothHumidity);
  }
  outTemp = smoothTemperature;
  outHum = smoothHumidity;
}

void setup() {
  Serial.begin(9600);
  dht.begin();
  pinMode(LDR_PIN, INPUT);

  lcd.init();
  lcd.backlight();
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("Soil Manager");
  delay(1500);
}

void loop() {
  if (SOIL_TEST_MODE) {
    int rawA0 = analogRead(A0);
    int rawA1 = analogRead(A1);
    Serial.print("A0:");
    Serial.print(rawA0);
    Serial.print(" A1:");
    Serial.println(rawA1);
    delay(500);
    return;
  }

  if (DHT_TEST_MODE) {
    float temperature = 0;
    float humidity = 0;
    if (!readDhtAverage(temperature, humidity, 250)) {
      Serial.println("DHT11 read failed");
    } else {
      applyEma(temperature, humidity, temperature, humidity);
      Serial.print("Temp: ");
      Serial.print(temperature, 1);
      Serial.print(" C  Humidity: ");
      Serial.print(humidity, 1);
      Serial.println(" %");
    }
    delay(1500);
    return;
  }

  float temperature = 0;
  float humidity = 0;
  if (!readDhtAverage(temperature, humidity, 200)) {
    Serial.println("{\"error\":\"DHT11 read failed\"}");
    delay(2000);
    return;
  }
  applyEma(temperature, humidity, temperature, humidity);

  int soilValue = analogRead(SOIL_PIN);
  bool isDry = SOIL_DRY_WHEN_LOW ? (soilValue < soilThreshold) : (soilValue > soilThreshold);
  const char *soilText = isDry ? "DRY" : "WET";

  int ldrState = digitalRead(LDR_PIN);
  bool isBright = (ldrState == LOW);
  const char *lightText = isBright ? "BRIGHT" : "DARK";

  const char *status = "HEALTHY";
  if (isDry) {
    status = "DRY - WATER";
  } else if (temperature > 35) {
    status = "HEAT STRESS";
  } else if (!isBright) {
    status = "LOW LIGHT";
  }

  lcd.clear();
  if (screen == 0) {
    lcd.setCursor(0, 0);
    lcd.print("Temp:");
    lcd.print(temperature, 1);
    lcd.print(" C");
    lcd.setCursor(0, 1);
    lcd.print("Hum:");
    lcd.print(humidity, 1);
    lcd.print(" %");
  } else if (screen == 1) {
    lcd.setCursor(0, 0);
    lcd.print("Soil:");
    lcd.print(soilText);
    lcd.setCursor(0, 1);
    lcd.print("Light:");
    lcd.print(lightText);
  } else {
    lcd.setCursor(0, 0);
    lcd.print("Crop Status:");
    lcd.setCursor(0, 1);
    lcd.print(status);
  }

  Serial.print("Temp: ");
  Serial.print(temperature, 1);
  Serial.print(" C, Hum: ");
  Serial.print(humidity, 1);
  Serial.print(" %, Soil: ");
  Serial.print(soilText);
  Serial.print(" (");
  Serial.print(soilValue);
  Serial.print("), Light: ");
  Serial.print(lightText);
  Serial.print(", Status: ");
  Serial.println(status);

  // JSON line used by backend serial ingestion bridge.
  emitJson(temperature, humidity, soilValue, soilText, lightText, status);

  screen = (screen + 1) % 3;
  delay(3000);
}
