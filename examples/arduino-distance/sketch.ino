// Distance: a parking sensor with an HC-SR04 ultrasonic module.
// A 10 µs pulse on TRIG starts a ping; ECHO then stays HIGH for 58 µs per centimetre to the object.
// This is the same timing Wokwi's HC-SR04 uses, so the sketch runs unchanged there too.
const int TRIG_PIN = 9;
const int ECHO_PIN = 8;
const int TOO_CLOSE_CM = 20;  // the built-in LED lights below this

void setup() {
  Serial.begin(9600);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println("Distance sensor ready");
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  // pulseInLong times the echo with micros(). pulseIn counts loop turns instead, and the millis() timer interrupt
  // steals some of them, so on a real Uno too it reads a long echo a few centimetres short (398 cm for 400 cm).
  unsigned long echo = pulseInLong(ECHO_PIN, HIGH, 30000UL);  // 0 when nothing answers within 30 ms
  if (echo == 0) {
    Serial.println("No echo");
  } else {
    unsigned long cm = (echo + 29) / 58;  // rounded to the nearest centimetre
    bool close = cm < TOO_CLOSE_CM;
    digitalWrite(LED_BUILTIN, close ? HIGH : LOW);
    Serial.print("Distance: ");
    Serial.print(cm);
    Serial.println(close ? " cm, Too close" : " cm, Clear");
  }
  delay(100);
}
