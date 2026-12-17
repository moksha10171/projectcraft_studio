// Light and temperature: reads a photoresistor (LDR) module and an NTC temperature module.
// The conversions are the ones Wokwi uses for its modules, so this sketch runs unchanged there too.
const int LIGHT_PIN = A0;        // the light module's AO
const int TEMPERATURE_PIN = A1;  // the temperature module's OUT
const int DARK_PIN = 2;          // the light module's DO: HIGH while it is dark

const float GAMMA = 0.7;  // slope of the LDR's resistance against light
const float RL10 = 50;    // LDR resistance at 10 lux, in kilohms
const float BETA = 3950;  // the thermistor's beta coefficient

void setup() {
  Serial.begin(9600);
  pinMode(DARK_PIN, INPUT);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println("Sensors ready");
}

void loop() {
  // The LDR sits in a divider with 10 kOhm: the darker it is, the higher the voltage on AO.
  float volts = analogRead(LIGHT_PIN) / 1024.0 * 5;
  float resistance = 2000 * volts / (1 - volts / 5);
  float lux = pow(RL10 * 1e3 * pow(10, GAMMA) / resistance, 1 / GAMMA);

  // The thermistor gives half the supply at 25 C, and less as it warms.
  int raw = analogRead(TEMPERATURE_PIN);
  float celsius = 1 / (log(1 / (1023.0 / raw - 1)) / BETA + 1.0 / 298.15) - 273.15;

  bool dark = digitalRead(DARK_PIN) == HIGH;
  digitalWrite(LED_BUILTIN, dark ? HIGH : LOW);  // a night light

  Serial.print("Light: ");
  Serial.print(lux, 0);
  Serial.print(" lux, ");
  Serial.print(dark ? "Dark" : "Bright");
  Serial.print(". Temperature: ");
  Serial.print(celsius, 1);
  Serial.println(" C");
  delay(500);
}
