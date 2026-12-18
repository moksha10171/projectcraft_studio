// Tilt alarm: an MPU-6050 on the I2C bus reports which way the board is tilted.
// The built-in LED comes on when the pitch or the roll passes 30 degrees.
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <Wire.h>

Adafruit_MPU6050 mpu;

void setup() {
  Serial.begin(9600);
  pinMode(LED_BUILTIN, OUTPUT);
  if (!mpu.begin(0x68)) {
    Serial.println("MPU-6050 not found. Check the wiring and the address.");
    while (true) delay(10);
  }
  mpu.setAccelerometerRange(MPU6050_RANGE_2_G);
  Serial.println("MPU-6050 ready");
}

void loop() {
  sensors_event_t accel, gyro, temp;
  mpu.getEvent(&accel, &gyro, &temp);
  float x = accel.acceleration.x, y = accel.acceleration.y, z = accel.acceleration.z;
  // Held still, the accelerometer only feels gravity, so its direction gives the tilt.
  float pitch = atan2(-x, sqrt(y * y + z * z)) * 180.0 / PI;
  float roll = atan2(y, z) * 180.0 / PI;
  bool tilted = fabs(pitch) > 30 || fabs(roll) > 30;
  digitalWrite(LED_BUILTIN, tilted ? HIGH : LOW);
  Serial.print("Pitch: ");
  Serial.print(pitch, 1);
  Serial.print(", Roll: ");
  Serial.print(roll, 1);
  Serial.println(tilted ? ", Tilted" : ", Level");
  delay(200);
}
