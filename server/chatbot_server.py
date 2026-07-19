"""
chatbot_server.py
─────────────────
Place in the same folder as:
  • medical_model_data.pkl
  • medical_embedder/   ← unzipped

Install (NO ffmpeg needed):
  pip install "numpy<2" fastapi uvicorn sentence-transformers scikit-learn
              pandas scipy SpeechRecognition python-multipart

Run:
  python -m uvicorn chatbot_server:app --host 0.0.0.0 --port 5001
"""

import pickle
import re
import tempfile
import numpy as np
from pathlib import Path

#import speech_recognition as sr
from fastapi import FastAPI, File, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sentence_transformers import SentenceTransformer
from sklearn.metrics.pairwise import cosine_similarity

# ─── Paths ───────────────────────────────────────────────────────────────────
BASE_DIR     = Path(__file__).parent
PKL_PATH     = BASE_DIR / "medical_model_data.pkl"
EMBEDDER_DIR = BASE_DIR / "medical_embedder"

# ─── Load pkl ────────────────────────────────────────────────────────────────
print("📦 Loading medical_model_data.pkl …")
with open(PKL_PATH, "rb") as f:
    df = pickle.load(f)

df["symptom_tokens"] = df["symptom_tokens"].apply(
    lambda x: set(x) if not isinstance(x, set) else x
)
df["embedding"] = df["embedding"].apply(
    lambda x: np.array(x, dtype="float32") if not isinstance(x, np.ndarray) else x
)

DISEASE_COL  = "disease"
SYMPTOMS_COL = "symptoms"
MED_COL      = "medication"
print(f"✅ Loaded {len(df)} rows")

# Print sample to confirm medication format
print("=== MEDICATION SAMPLES ===")
for i in range(3):
    print(f"Row {i}: '{df[MED_COL].iloc[i]}'")

# ─── Load embedder ───────────────────────────────────────────────────────────
print(f"🤖 Loading embedder from ./{EMBEDDER_DIR.name} …")
embedder = SentenceTransformer(str(EMBEDDER_DIR))
print("✅ Embedder ready!")

# ─── Speech recognizer (Google free API — no ffmpeg, no API key) ─────────────
#recognizer = sr.Recognizer()
# Adjust for ambient noise — helps with phone recordings
#recognizer.energy_threshold        = 300
#recognizer.dynamic_energy_threshold = True
#print("✅ Speech recognizer ready — server starting …")


# ─── Helpers ─────────────────────────────────────────────────────────────────
def clean_text(text: str) -> str:
    text = str(text).lower()
    text = re.sub(r"[^\w\s]", " ", text)
    text = re.sub(r"\s+",     " ", text).strip()
    return text

def symptom_overlap_score(user_tokens: set, row_tokens: set) -> float:
    if not row_tokens:
        return 0.0
    matched  = user_tokens & row_tokens
    coverage = len(matched) / len(user_tokens) if user_tokens else 0
    density  = len(matched) / len(row_tokens)
    return 0.6 * coverage + 0.4 * density

def get_recommendations(user_input: str, top_k: int = 3) -> list[dict]:
    clean_input    = clean_text(user_input)
    user_tokens    = set(clean_input.split())
    user_embedding = embedder.encode([clean_input])

    scores = []
    for _, row in df.iterrows():
        sem_score = cosine_similarity(user_embedding, [row["embedding"]])[0][0]
        kw_score  = symptom_overlap_score(user_tokens, row["symptom_tokens"])
        combined  = 0.5 * float(sem_score) + 0.5 * kw_score
        scores.append({
            "disease":    row[DISEASE_COL],
            "symptoms":   row[SYMPTOMS_COL],
            "medication": row[MED_COL],
            "score":      round(combined, 4),
        })

    scores.sort(key=lambda x: x["score"], reverse=True)
    filtered = [s for s in scores if s["score"] > 0.05]
    return filtered[:top_k] if filtered else scores[:top_k]

def parse_medicines(med_string: str) -> list[str]:
    """
    Each space-separated word = one medicine.
    e.g. "Paracetamol Ibuprofen Aspirin" → ['Paracetamol', 'Ibuprofen', 'Aspirin']
    """
    if not med_string:
        return []
    return [m.strip() for m in med_string.strip().split() if m.strip()]


# ─── FastAPI ──────────────────────────────────────────────────────────────────
app = FastAPI(title="Medical Chatbot API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

class ChatRequest(BaseModel):
    message: str


# ─── POST /transcribe ─────────────────────────────────────────────────────────
# Receives WAV audio from expo-av.
# Uses Google Speech Recognition — free, no API key, NO ffmpeg needed.
# Google receives the raw PCM WAV directly.
@app.post("/transcribe")
async def transcribe(audio: UploadFile = File(...)):
    print(f"[1] Received file: {audio.filename}")
    contents = await audio.read()
    print(f"[2] Size: {len(contents)} bytes")

    if len(contents) == 0:
        return {"text": "", "error": "Empty audio file received"}

    with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tmp:
        tmp.write(contents)
        tmp_path = tmp.name
    print(f"[3] Saved to: {tmp_path}")

    try:
        print("[4] Opening audio file with SpeechRecognition...")
        with sr.AudioFile(tmp_path) as source:
            # Adjust for ambient noise in the first 0.5s
            recognizer.adjust_for_ambient_noise(source, duration=0.5)
            audio_data = recognizer.record(source)

        print("[5] Calling Google Speech API...")
        text = recognizer.recognize_google(audio_data, language="en-IN")
        print(f"[6] Result: '{text}'")
        return {"text": text}

    except sr.UnknownValueError:
        print("[ERROR] Could not understand audio")
        return {"text": "", "error": "Could not understand audio. Please speak clearly and try again."}
    except sr.RequestError as e:
        print(f"[ERROR] Google API error: {e}")
        return {"text": "", "error": f"Speech service unavailable: {e}"}
    except Exception as e:
        print(f"[ERROR] Unexpected: {e}")
        return {"text": "", "error": str(e)}
    finally:
        Path(tmp_path).unlink(missing_ok=True)


# ─── POST /chat ───────────────────────────────────────────────────────────────
@app.post("/chat")
def chat(req: ChatRequest):
    recs = get_recommendations(req.message)

    if not recs:
        return {
            "message":             "I couldn't find a strong match. Please describe your symptoms in more detail.",
            "top_match":           None,
            "medicines":           [],
            "other_possibilities": [],
            "disclaimer":          "⚠️ Consult a qualified medical professional before taking any medication.",
        }

    top        = recs[0]
    confidence = "High" if top["score"] > 0.6 else "Moderate" if top["score"] > 0.35 else "Low"

    # Collect top 4 medicines, deduplicated, from top match first
    MAX_MEDICINES = 4
    seen          = set()
    all_medicines = []

    for rec in recs:
        for med in parse_medicines(rec["medication"]):
            med_key = med.lower().strip()
            if med_key and med_key not in seen:
                seen.add(med_key)
                all_medicines.append(med)
            if len(all_medicines) == MAX_MEDICINES:
                break
        if len(all_medicines) == MAX_MEDICINES:
            break

    print(f"[Chat] Disease: {top['disease']} | Medicines: {all_medicines}")

    return {
        "message":    f"Based on your symptoms, here are my recommendations (confidence: {confidence}):",
        "top_match":  {
            "disease":    top["disease"],
            "medication": top["medication"],
            "score":      top["score"],
            "confidence": confidence,
        },
        "medicines":  all_medicines,
        "other_possibilities": [
            {"disease": r["disease"], "score": r["score"]}
            for r in recs[1:]
        ],
        "disclaimer": "⚠️ Consult a qualified medical professional before taking any medication.",
    }


@app.get("/health")
def health():
    return {"status": "ok", "rows": len(df)}