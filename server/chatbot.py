#pip install transformers sentence-transformers scikit-learn flask flask-ngrok pyngrok

# Upload your CSV
#from google.colab import files
#files.upload() 
import pandas as pd
import numpy as np
from sklearn.metrics.pairwise import cosine_similarity
from sentence_transformers import SentenceTransformer
import re
import json
from flask import Flask, request, jsonify
from pyngrok import ngrok
import threading

df = pd.read_csv("medical_training_dataset.csv")

# Normalize column names (strip spaces, lowercase)
df.columns = [c.strip().lower() for c in df.columns]

# Expected columns: disease, symptoms, medication
# Adjust these if your CSV uses different names
DISEASE_COL   = "disease"
SYMPTOMS_COL  = "symptoms"
MED_COL       = "medication"
def clean_text(text: str) -> str:
    """Lowercase, remove punctuation, normalise whitespace."""
    text = str(text).lower()
    text = re.sub(r"[^\w\s]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text

df["symptoms_clean"] = df[SYMPTOMS_COL].apply(clean_text)

# Build a per-symptom token list for fast keyword overlap scoring
df["symptom_tokens"] = df["symptoms_clean"].apply(lambda x: set(x.split()))
embedder = SentenceTransformer("all-MiniLM-L6-v2")

# Pre-compute embeddings for every row's symptom string
print("Computing dataset embeddings …")
df["embedding"] = list(embedder.encode(df["symptoms_clean"].tolist(), show_progress_bar=True))
print("Embeddings ready!")
def symptom_overlap_score(user_tokens: set, row_tokens: set) -> float:
    """
    Jaccard-like overlap: how many user symptoms appear in the disease row.
    Rewards diseases that cover MORE of what the user described.
    """
    if not row_tokens:
        return 0.0
    matched = user_tokens & row_tokens
    # Weight: matched / total symptoms in disease (coverage of user symptoms)
    coverage = len(matched) / len(user_tokens) if user_tokens else 0
    # Bonus: every additional matching symptom adds weight
    density  = len(matched) / len(row_tokens)
    return 0.6 * coverage + 0.4 * density


def get_recommendations(user_input: str, top_k: int = 3) -> list[dict]:
    """
    Main matching function.
    Combines:
      1. Semantic similarity  (sentence-transformer cosine, weight 0.5)
      2. Keyword overlap      (token Jaccard,               weight 0.5)
    Returns top_k diseases sorted by combined score.
    """
    clean_input   = clean_text(user_input)
    user_tokens   = set(clean_input.split())
    user_embedding = embedder.encode([clean_input])

    scores = []
    for _, row in df.iterrows():
        # 1. Semantic score
        sem_score = cosine_similarity(user_embedding, [row["embedding"]])[0][0]

        # 2. Keyword overlap score
        kw_score = symptom_overlap_score(user_tokens, row["symptom_tokens"])

        # Combined weighted score
        combined = 0.5 * sem_score + 0.5 * kw_score

        scores.append({
            "disease":    row[DISEASE_COL],
            "symptoms":   row[SYMPTOMS_COL],
            "medication": row[MED_COL],
            "score":      round(float(combined), 4),
            "sem_score":  round(float(sem_score), 4),
            "kw_score":   round(float(kw_score),  4),
        })

    # Sort descending by combined score
    scores.sort(key=lambda x: x["score"], reverse=True)

    # Filter out very low confidence matches
    filtered = [s for s in scores if s["score"] > 0.05]
    return filtered[:top_k] if filtered else scores[:top_k]


def format_response(recommendations: list[dict]) -> dict:
    """Format recommendations into a structured API response."""
    if not recommendations:
        return {
            "message": "I couldn't find a strong match. Please describe your symptoms in more detail.",
            "recommendations": [],
        }

    top = recommendations[0]
    confidence = "High" if top["score"] > 0.6 else "Moderate" if top["score"] > 0.35 else "Low"

    return {
        "message": f"Based on your symptoms, here are my recommendations (confidence: {confidence}):",
        "top_match": {
            "disease":    top["disease"],
            "symptoms":   top["symptoms"],
            "medication": top["medication"],
            "score":      top["score"],
        },
        "other_possibilities": [
            {
                "disease":    r["disease"],
                "symptoms":   r["symptoms"],
                "medication": r["medication"],
                "score":      r["score"],
            }
            for r in recommendations[1:]
        ],
        "disclaimer": (
            "⚠️  This is for informational purposes only. "
            "Please consult a qualified medical professional before taking any medication."
        ),
    }
def chat_cli():
    print("\n=== Medical Symptom Chatbot (type 'exit' to quit) ===\n")
    while True:
        user_input = input("You: ").strip()
        if user_input.lower() in ("exit", "quit"):
            print("Goodbye!")
            break
        if not user_input:
            continue
        recs = get_recommendations(user_input)
        resp = format_response(recs)
        print("\nBot:", resp["message"])
        t = resp.get("top_match")
        if t:
            print(f"  Disease    : {t['disease']}")
            print(f"  Symptoms   : {t['symptoms']}")
            print(f"  Medication : {t['medication']}")
            print(f"  Score      : {t['score']}")
        for alt in resp.get("other_possibilities", []):
            print(f"  Also possible → {alt['disease']} (score: {alt['score']})")
        print(f"\n  {resp['disclaimer']}\n")
