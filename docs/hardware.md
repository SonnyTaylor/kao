# What the robots can really do

Three kinds of number appear here. **Published** comes from a maker or datasheet page. **Calculated** follows from published numbers. **Estimated** is my model, and has not been run on a real chip.

| | StackChan (CoreS3) | RIG-Arm | |
| --- | --- | --- | --- |
| Chip | ESP32-S3, 240 MHz, 2 cores | ESP32-S3 | published |
| Screen | 2.0", 320 x 240 | 1.09" round, 240 x 240 | published |
| Screen bus | SPI, 40 MHz | SPI, 80 MHz | published in driver source |
| Sending a full picture | 30.7 ms | 11.5 ms | calculated |
| Fastest full-screen rate | about 32 fps | about 87 fps | calculated |

## Frame rates in the simulator

One run, about 3.6 seconds per row, neutral face, simulated WiFi. Drawing times are **estimated** from instruction counts in the compiled code, so expect the real robot to differ.

| Robot, face, method | WiFi | fps | Delay | Data |
| --- | --- | --- | --- | --- |
| StackChan, Cooper, best of both | next room | 31 | 55 ms | 54 kbit/s |
| StackChan, Mochi, best of both | next room | 75 | 25 ms | 54 kbit/s |
| StackChan, Cooper, streamed video | next room | 30 | 77 ms | 1005 kbit/s |
| StackChan, Cooper, streamed video | far corner | 11 | 203 ms | 626 kbit/s |
| StackChan, Ember, best of both (streams) | same room | 30 | 72 ms | 1552 kbit/s |
| RIG-Arm, Cooper, best of both | next room | 36 | 43 ms | 54 kbit/s |
| RIG-Arm, Vesper, all on the robot | none needed | 63 | 12 ms | 0 |
| RIG-Arm, Ember, best of both (streams) | same room | 30 | 39 ms | 1589 kbit/s |

Drawn faces can beat the full-screen limit because only the parts that changed are sent. Talking and busy expressions are slower than these neutral ones.

JPEG decoding uses Espressif's published 66 fps for a 320 x 240 picture. WiFi quality levels are my own guesses at typical rooms, not measurements of yours.

## Not proven yet

- Nothing here has run on a physical robot. The renderer compiles for the ESP32-S3, but there is no firmware around it.
- The robot models are built from product pictures. Sizes come from the makers; small details are by eye.

## Sources

- [M5Stack CoreS3](https://docs.m5stack.com/en/core/CoreS3) and [StackChan](https://docs.m5stack.com/en/StackChan)
- [M5GFX display list](https://deepwiki.com/m5stack/M5GFX/1.3-supported-devices-and-displays)
- [Luwu's RIG firmware](https://github.com/LuwuDynamics/rig_omni)
- [Espressif JPEG decoder](https://components.espressif.com/components/espressif/esp_new_jpeg)
- [Espressif WiFi performance](https://docs.espressif.com/projects/esp-idf/en/v6.0/esp32s3/api-guides/wifi-driver/wifi-performance-and-power-save.html)
