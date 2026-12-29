#!/usr/bin/env bash
# build.sh        -> web/public/face.wasm (what the simulator runs)
# build.sh esp    -> compiles the same file for the ESP32-S3 to prove it fits
#                    (set XTENSA to the folder holding xtensa-esp32s3-elf-g++)
set -euo pipefail
cd "$(dirname "$0")"
if [ "${1:-}" = esp ]; then
  mkdir -p build
  "$XTENSA/xtensa-esp32s3-elf-g++" -std=c++17 -O2 -ffast-math -fno-exceptions -fno-rtti -Wall -Wdouble-promotion -c face.cpp -o build/face.o
  "$XTENSA/xtensa-esp32s3-elf-size" build/face.o
else
  # zig carries a clang with the WASM target; it lives in the server's venv
  PY="${PY:-../server/.venv/Scripts/python.exe}"; [ -x "$PY" ] || PY=../server/.venv/bin/python
  mkdir -p ../web/public
  "$PY" -m ziglang c++ -target wasm32-freestanding -std=c++17 -O3 -ffast-math -nostdlib -fno-exceptions -fno-rtti -fvisibility=hidden \
    -Wno-misleading-indentation -Wl,--no-entry -Wl,--export-dynamic -Wl,--strip-all face.cpp -o ../web/public/face.wasm
  ls -la ../web/public/face.wasm
fi
