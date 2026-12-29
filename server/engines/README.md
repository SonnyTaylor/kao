# Borrowed voices

| Folder | What | Where from | Can you pass it on? |
| --- | --- | --- | --- |
| `chimera/` | Simulated vocal tract by Jameson Hodge | https://github.com/jamesondh/chimera-vocal-synth, built from source | Yes, MIT |
| `votrax/votrax.py` | SC-01A chip emulator by Chris Castaldi | bundled here | Yes, MIT |
| `votrax/votrax-sc01a.bin` | The chip's 512-byte ROM | not in this repo | Treat as no: it is copyrighted chip data |
| `dectalk/` | DECtalk 1980s synthesiser | https://github.com/dectalk/dectalk, release 2023-10-30. Not in this repo | Treat as no: the licence is unclear |

Installed by pip or npm: Kokoro (Apache 2.0), Piper and eSpeak NG (GPL 3), sam-js (a reverse-engineered SAM; its licence is unclear too).
Each Piper voice has its own licence on its model card. Check it before any commercial use.
The "no" rows are kept out of Git. To use those voices, put your own copies in the folders above.
The Homebrew voices are written from scratch in `server/voices.py`.
