// SSD1306 OLED 128x64 over I2C: draws a frame, a greeting and a bar that grows each second.
// Needs the Adafruit SSD1306 library (it brings Adafruit GFX and Adafruit BusIO):
//   arduino-cli lib install "Adafruit SSD1306@2.5.18"
// Wiring (diagram.json): OLED GND to GND, VCC to 5V, SCL to A5, SDA to A4. Most modules answer at 0x3C.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);

void setup() {
  Serial.begin(9600);
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED not found");
    for (;;) {}
  }
  display.clearDisplay();
  display.drawRect(0, 0, 128, 64, SSD1306_WHITE);
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(8, 8);
  display.print("Hello, OLED!");
  display.display();
  Serial.println("OLED ready");
}

void loop() {
  int width = (millis() / 1000) % 11 * 10;
  display.fillRect(8, 40, 110, 10, SSD1306_BLACK);
  display.drawRect(8, 40, 110, 10, SSD1306_WHITE);
  display.fillRect(8, 40, width, 10, SSD1306_WHITE);
  display.display();
  delay(250);
}
