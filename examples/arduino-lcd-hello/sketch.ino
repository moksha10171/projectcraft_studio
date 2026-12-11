// LCD 16x2 over I2C: prints a greeting on the first line and counts seconds on the second.
// Needs the LiquidCrystal I2C library: arduino-cli lib install "LiquidCrystal I2C@1.1.2"
// Wiring (diagram.json): LCD GND to GND, VCC to 5V, SDA to A4, SCL to A5. Most backpacks answer at 0x27; some at 0x3F.
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  Serial.begin(9600);
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Hello, world!");
  Serial.println("LCD ready");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print("Uptime: ");
  lcd.print(millis() / 1000);
  lcd.print(" s");
  delay(250);
}
