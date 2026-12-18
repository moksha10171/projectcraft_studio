# Hardware examples

These small source examples ship with the repository and are available from the
project catalog. They have no invented ratings, views or download counts.

- **Arduino LED blink:** Uno, classic Nano or Mega built-in LED. Open `sketch.ino`
  in Studio, then Compile. Install the `arduino:avr` core first.
- **Arduino button input:** Uno. Connect a push button between D2 and GND; the sketch
  uses `INPUT_PULLUP`, so D2 is LOW while the button is pressed. The built-in LED
  follows the button and the state is printed over serial.
- **Arduino potentiometer dimmer:** Uno, Nano or Mega. Wire a 10 kΩ potentiometer with
  one end to GND, the other end to 5V and the wiper to A0. Connect D9 through a
  330 Ω resistor to the LED anode and the cathode to GND. D9 is a PWM pin, so
  `analogWrite` dims the LED; in Studio's emulator it runs at about 490 Hz and the
  Signals tab measures its duty cycle against the slider position.
- **Raspberry Pi LED blink:** Linux Raspberry Pi using gpiozero. Wire physical pin
  11 (BCM GPIO17) through a 330 Ω resistor to the LED anode, then cathode to GND
  (physical pin 6). Install `python3-gpiozero` on the Pi. Check Syntax in Studio;
  run `python3 main.py` on the physical Pi. Ctrl+C stops it and closes the GPIO.

- **Arduino LCD hello (I2C):** Uno with a 16x2 LCD on an I2C backpack (address 0x27):
  GND to GND, VCC to 5V, SDA to A4, SCL to A5. Prints a greeting and counts seconds.
  Needs `arduino-cli lib install "LiquidCrystal I2C@1.1.2"`.
- **Arduino OLED hello (I2C):** Uno with a 128x64 SSD1306 OLED (address 0x3C), wired the
  same way. Draws a frame, a greeting and a bar that grows each second. Needs
  `arduino-cli lib install "Adafruit SSD1306@2.5.18"`, which also installs Adafruit GFX and BusIO.

- **Arduino light and temperature:** Uno with a photoresistor (LDR) module and an NTC temperature module, both
  powered from 5V and GND. AO goes to A0, DO to D2 and the temperature module's OUT to A1. Prints the light level
  in lux, whether it is dark, and the temperature in °C; the built-in LED comes on in the dark. Set the readings
  with each sensor's slider in Studio, or with `--sensor ldr=20 --sensor ntc=30` on the command line.

- **Arduino distance:** a parking sensor. Uno with an HC-SR04 ultrasonic module on 5V and GND, TRIG on D9 and ECHO on
  D8. Every 100 ms it sends a 10 µs ping, times the echo with `pulseInLong()` and prints the distance in cm; the built-in
  LED comes on closer than 20 cm. Move the object with the sensor's slider in Studio, or with `--sensor sonar=12`.

- **Arduino DHT22:** a room climate monitor. Uno with a DHT22 on 5V and GND and its data line on D2. Every two seconds
  it prints the temperature and humidity; the built-in LED comes on above 60 % humidity. Set both readings with the
  sensor's sliders in Studio, or with `--sensor air=30 --sensor air:humidity=70`. Needs
  `arduino-cli lib install "DHT sensor library@1.4.7" "Adafruit Unified Sensor@1.2.0"`.

- **Arduino BME280:** a weather station. Uno with a BME280 module on the I2C bus at 0x76: VCC to 5V, GND to GND, SDA to
  A4 and SCL to A5. Every second it prints the temperature, humidity and air pressure; the built-in LED comes on below
  1000 hPa, when rain is likely. Set the readings with the sensor's three sliders in Studio, or with
  `--sensor env=30 --sensor env:humidity=65 --sensor env:pressure=990`. Wokwi has no BME280, so this example is a
  ProjectCraft bundle (`arduino-bme280.projectcraft.json`), which Studio's Import and `pnpm projectcraft run` both read.
  Needs `arduino-cli lib install "Adafruit BME280 Library@2.3.0"`, which also installs Adafruit BusIO and Unified Sensor.
- **Arduino MPU-6050:** a tilt alarm. Uno with an MPU-6050 module on the I2C bus at 0x68, wired the same way. Five times a
  second it works out the pitch and roll from the accelerometer and prints them; the built-in LED comes on past 30°.
  Tilt it with the sensor's pitch and roll sliders in Studio, or with `--sensor imu=-20 --sensor imu:roll=45`. Needs
  `arduino-cli lib install "Adafruit MPU6050@2.2.9"`.

The two display examples and the sensor examples other than the BME280 are Wokwi project folders: each has a `diagram.json` with its circuit, which
Studio's Import (choose `diagram.json` and `sketch.ino` together) and `pnpm projectcraft run` both read.
All of them are in the Studio catalog: Open in Studio reads the diagram with the same code as Import, and the BME280 opens from its bundle.

The Python example is not for Raspberry Pi Pico/MicroPython. Compilation or
syntax checks do not verify physical wiring or GPIO library availability.
