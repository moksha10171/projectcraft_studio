// Room climate: a DHT22 (AM2302) reports temperature and humidity every two seconds.
// Needs the Adafruit DHT sensor library (it brings Adafruit Unified Sensor):
//   arduino-cli lib install "DHT sensor library@1.4.7" "Adafruit Unified Sensor@1.2.0"
// Wiring (diagram.json): VCC to 5V, GND to GND, the data pin (SDA on the part, but not I2C) to D2.
// The built-in LED lights while the air is above 60 % humidity.
#include <DHT.h>

const int DHT_PIN = 2;
const float HUMID_PERCENT = 60;

DHT dht(DHT_PIN, DHT22);

void setup() {
  Serial.begin(9600);
  pinMode(LED_BUILTIN, OUTPUT);
  dht.begin();
  delay(1000);  // the datasheet asks for a second after power-up before the first reading
  Serial.println("DHT22 ready");
}

void loop() {
  float humidity = dht.readHumidity();
  float celsius = dht.readTemperature();
  if (isnan(humidity) || isnan(celsius)) {
    Serial.println("No reading from the DHT22");
  } else {
    bool humid = humidity > HUMID_PERCENT;
    digitalWrite(LED_BUILTIN, humid ? HIGH : LOW);
    Serial.print("Temperature: ");
    Serial.print(celsius, 1);
    Serial.print(" C, Humidity: ");
    Serial.print(humidity, 1);
    Serial.println(humid ? " %, Humid" : " %, Comfortable");
  }
  delay(2000);  // a DHT22 measures at most once every two seconds
}
