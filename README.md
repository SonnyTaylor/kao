<div align="center">

# Kao 顔

**Animated, talking faces for small robots, and a simulator that shows what they would really look like on the hardware.**

![Kao's characters talking on a StackChan and a RIG-Arm](docs/images/hero.gif)

![ESP32-S3](https://img.shields.io/badge/chip-ESP32--S3-e7352c)
![TypeScript](https://img.shields.io/badge/simulator-TypeScript%20%2B%20three.js-3178c6)
![C++](https://img.shields.io/badge/robot%20renderer-C%2B%2B-00599c)
![Python](https://img.shields.io/badge/voices-Python-3776ab)

</div>

Kao (顔) is Japanese for "face". It has six characters who talk, sing, sulk and blink on two desk robots: M5Stack's **StackChan** and Luwu's **RIG-Arm**.

A gaming PC can draw a lovely face. A robot with a 240 MHz chip and a two-inch screen can't always keep up. The simulator runs the robot's own drawing code and models its chip, screen and WiFi, so you see the compromise before you build it.

> [!NOTE]
> This is a simulator. The face code compiles for the ESP32-S3, but there is no robot firmware yet, and drawing speeds are estimates until it runs on a real one.

## Meet the cast

![Six characters, each showing neutral, happy, surprised, angry, sad and smug](docs/images/faces.jpg)

From the top: **Cooper**, **Mochi**, **Dot**, **Vesper**, **Scope** and **Ember**. Each one has 31 expressions, and their eyes follow your mouse.

## Try it

You need Windows, [Node.js](https://nodejs.org) 22.12 or newer, and Python 3.12 (or [uv](https://docs.astral.sh/uv/)).

```powershell
git clone https://github.com/SonnyTaylor/kao.git
cd kao
powershell -ExecutionPolicy Bypass -File start.ps1
```

The first run installs everything and downloads about 950 MB of voices. After that it opens in your browser in a few seconds. Press **Watch the show** for the two-minute tour.

## What you can do

| | |
| --- | --- |
| **Make it talk** | Type anything, or pick from 91 ready-made lines. The lips follow the sounds. |
| **Direct it** | `[happy]` changes the face mid-sentence, and `[pause 1.5]` holds for the punchline. |
| **Change its voice** | Up to 58, from a 1980 arcade chip to modern neural ones. A few sing, beatbox or miaow. |
| **Break the WiFi** | Move the robot to a far corner, or cut it off, and see how the face copes. |
| **Compare** | See the perfect picture beside what the robot's screen would show. |
| **Chat with it** | With [Ollama](https://ollama.com) running, tick **Let it answer** and it replies in character. |

| StackChan | RIG-Arm |
| --- | --- |
| ![Mochi in love on a StackChan](docs/images/app.jpg) | ![Vesper looking smug on a RIG-Arm](docs/images/rig.jpg) |

## Draw it on the robot, or stream it?

![Ember drawn by a computer, and by the robot's chip](docs/images/compare.jpg)

Drawing on the robot wins for almost every face. The server sends about 150 bytes of numbers per frame, and the chip does the rest. These are simulator results for StackChan:

| Method | WiFi | Frames per second | Delay | Data |
| --- | --- | --- | --- | --- |
| **Robot draws Cooper** | next room | 31 | 55 ms | 54 kbit/s |
| Server streams Cooper | next room | 30 | 77 ms | 1005 kbit/s |
| Server streams Cooper | far corner | 11 | 203 ms | 626 kbit/s |

Ember is the exception. That much fire is worth streaming, and the robot keeps a simpler flame for when the signal drops. [The hardware notes](docs/hardware.md) say which numbers are published, calculated or estimated.

## How it works

```mermaid
flowchart LR
  T[Text and moods] --> V[Voice server<br>sound and lip timing]
  V --> A[Animator<br>springs and choreography]
  A -->|about 150 bytes a frame| R[Robot renderer<br>C++]
  A --> S[Studio renderer<br>graphics card]
  S -->|JPEG video| P
  R --> P[Robot screen]
```

Every shape is written once, in [`core/shapes.h`](core/shapes.h), and compiled for both the graphics card and the robot.

| To change | Look in |
| --- | --- |
| Characters | [`web/src/cast.ts`](web/src/cast.ts) |
| Expressions | [`web/src/expressions.ts`](web/src/expressions.ts) |
| Lines, and the show's script | [`web/src/lines.ts`](web/src/lines.ts), [`web/src/show.ts`](web/src/show.ts) |
| The chip, screen and WiFi model | [`web/src/board.ts`](web/src/board.ts) |
| The robot's renderer | [`core/face.cpp`](core/face.cpp), then run `bash core/build.sh` |
| Voices and lip sync | [`server/voices.py`](server/voices.py), [`server/phones.py`](server/phones.py) |

For live reload, run `server/app.py` with the Python in `server/.venv`, and `npm run dev` in `web/`.

## Voices that aren't included

DECtalk (9 voices) and the Votrax chip's ROM (3 voices) are left out, because they probably can't be passed on. Kao works without them and uses another voice in their place. [The voice notes](server/engines/README.md) cover where each voice comes from and its licence.

## Thanks

[Chimera](https://github.com/jamesondh/chimera-vocal-synth) by Jameson Hodge, [Kokoro](https://github.com/thewh1teagle/kokoro-onnx), [Piper](https://huggingface.co/rhasspy/piper-voices), [eSpeak NG](https://github.com/espeak-ng/espeak-ng), sam-js, the Votrax emulator by Chris Castaldi, and [three.js](https://threejs.org).

Kao is a fan project. It isn't affiliated with M5Stack or Luwu Dynamics.

## Licence

Kao's own code is [MIT](LICENSE). The bundled and downloaded voices keep their own licences, and some are stricter. See [the voice notes](server/engines/README.md).
