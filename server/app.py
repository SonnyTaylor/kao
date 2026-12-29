"""Kao's voice server: words in, sound and mouth shapes out. Listens on this computer only."""
import base64
import hashlib
import io
import json
import os
import pathlib
import re
import sys
import wave
import httpx
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import phones, voices

HERE = pathlib.Path(__file__).parent
CACHE = HERE / "cache"; CACHE.mkdir(exist_ok=True)
VERSION = "1"
app = FastAPI(title="Kao voices")


class Say(BaseModel):
    text: str = Field(max_length=900)
    voice: str
    notes: list[tuple[float, float]] | None = None      # [[midi, beats], ...] for singing voices
    bpm: float = Field(104, ge=40, le=220)


class Align(BaseModel):
    text: str = Field(max_length=900)
    wav: str = Field(max_length=14_000_000)


class Chat(BaseModel):
    text: str = Field(max_length=900)
    who: str = "Kao"
    about: str = ""
    history: list[dict] = []


def store(key, x, r, meta):
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(int(r)); w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
    (CACHE / f"{key}.wav").write_bytes(b.getvalue()); (CACHE / f"{key}.json").write_text(json.dumps(meta), "utf8")


@app.get("/api/voices")
def list_voices():
    return [{k: v[k] for k in ("id", "name", "family", "note", "engine", "sam") if k in v} | {"ok": voices.available(v)} for v in voices.CATALOG]


@app.post("/api/speak")
def speak(q: Say):
    text = re.sub(r"\s+", " ", q.text).strip()
    v = voices.BY_ID.get(q.voice)
    if not v or v["engine"] == "sam": raise HTTPException(404, "No such voice on the server")
    if not re.search(r"\w", text): raise HTTPException(400, "Nothing to say")
    key = hashlib.sha1(json.dumps([VERSION, {k: v[k] for k in v if k not in ("name", "note", "family")}, text, q.notes, q.bpm]).encode()).hexdigest()[:20]
    if not (CACHE / f"{key}.json").exists():
        try:
            if q.notes and v.get("sing"):
                with voices._busy["chimera"]: x, r, known = voices.sing(text, v["body"], [list(n) for n in q.notes], q.bpm)
                x = voices.finish(x, r); meta = phones.timing(text, x, r, known)
            else: x, r, meta = voices.say(q.voice, text)
        except Exception as e:
            print("voice failed:", q.voice, repr(e)[:400], flush=True); raise HTTPException(500, f"{v['name']} couldn't say that: {str(e)[:200]}")
        store(key, x, r, meta)
    return {"url": f"/api/audio/{key}.wav", **json.loads((CACHE / f"{key}.json").read_text("utf8"))}


@app.get("/api/audio/{name}")
def audio(name: str):
    if not re.fullmatch(r"[0-9a-f]{20}\.wav", name) or not (CACHE / name).exists(): raise HTTPException(404)
    return FileResponse(CACHE / name, media_type="audio/wav", headers={"Cache-Control": "max-age=86400"})


@app.post("/api/align")
def align(q: Align):
    with wave.open(io.BytesIO(base64.b64decode(q.wav))) as w:
        r = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    return phones.timing(q.text, x, r)


# ---- a small brain, if Ollama is running on this computer
OLLAMA = os.environ.get("KAO_OLLAMA", "http://127.0.0.1:11434")
MOODS = "happy joy love sad angry scared shy surprised curious wink smug skeptical starstruck thinking sleepy groove"


@app.get("/api/brain")
def brain():
    try:
        m = [x["name"] for x in httpx.get(OLLAMA + "/api/tags", timeout=1.5).json()["models"] if "embed" not in x["name"]]
        want = os.environ.get("KAO_MODEL"); return {"model": want if want in m else (m[0] if m else None)}
    except Exception: return {"model": None}


@app.post("/api/chat")
def chat(q: Chat):
    m = brain()["model"]
    if not m: raise HTTPException(503, "Ollama isn't running")
    sys_p = (f"You are {q.who}, a small desk robot with an expressive face. {q.about}. Reply in one or two short spoken sentences. No emoji, no markdown. "
             f"Start every sentence with one mood tag in square brackets, chosen from: {MOODS}. Example: [curious] Is that a new mug? [happy] I like it.")
    h = [{"role": x.get("role"), "content": str(x.get("content"))[:900]} for x in q.history[-8:] if x.get("role") in ("user", "assistant")]
    r = httpx.post(OLLAMA + "/api/chat", timeout=90, json={"model": m, "stream": False, "think": False, "options": {"num_predict": 160}, "messages": [{"role": "system", "content": sys_p}, *h, {"role": "user", "content": q.text}]})
    if r.status_code != 200: raise HTTPException(502, r.text[:200])
    return {"text": re.sub(r"<think>.*?</think>", "", r.json()["message"]["content"], flags=re.S).strip()}


if (HERE.parent / "web/dist").exists():
    app.mount("/", StaticFiles(directory=HERE.parent / "web/dist", html=True))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("KAO_PORT", 8770)), log_level="warning")
