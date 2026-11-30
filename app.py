import os
import time
import uuid
from pathlib import Path
from urllib.parse import quote_plus

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from google import genai
from google.genai import types
from google.genai.errors import APIError
from PIL import Image
from pydantic import BaseModel
from werkzeug.utils import secure_filename

# Load environment variables from .env
load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
GEMINI_FALLBACK_MODEL = os.getenv("GEMINI_FALLBACK_MODEL", "gemini-2.5-flash")

client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # 10 MB

UPLOAD_FOLDER = Path("uploads")
UPLOAD_FOLDER.mkdir(exist_ok=True)
ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "webp"}


class QuickStudyInfo(BaseModel):
    topic: str
    points: list[str]


class DetailedDescription(BaseModel):
    notes: list[str]


def allowed_file(filename: str) -> bool:
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def is_transient_503(err: Exception) -> bool:
    code = getattr(err, "code", None) or getattr(err, "status_code", None)
    if code in (503, 429):
        return True
    msg = str(err).upper()
    return "503" in msg or "UNAVAILABLE" in msg


def call_gemini_with_retry(pil_img, prompt: str, schema):
    models_to_try = [GEMINI_MODEL]
    if GEMINI_FALLBACK_MODEL and GEMINI_FALLBACK_MODEL not in models_to_try:
        models_to_try.append(GEMINI_FALLBACK_MODEL)

    last_error = None

    for model_index, model_name in enumerate(models_to_try):
        for attempt in range(2):
            try:
                return client.models.generate_content(
                    model=model_name,
                    contents=[pil_img, prompt],
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=schema,
                    ),
                )
            except APIError as api_err:
                last_error = api_err
                app.logger.warning(
                    "Gemini model '%s' failed (attempt %d/2): %s",
                    model_name,
                    attempt + 1,
                    api_err,
                )
                if is_transient_503(api_err) and attempt < 1:
                    time.sleep(1.5 * (attempt + 1))
                    continue
                break
            except Exception as exc:
                last_error = exc
                app.logger.warning(
                    "Unexpected error on model '%s': %s",
                    model_name,
                    exc,
                )
                break

        if model_index + 1 < len(models_to_try):
            app.logger.info("Switching from '%s' to fallback model '%s'", model_name, models_to_try[model_index + 1])

    raise last_error or RuntimeError("All configured Gemini models are currently busy.")


@app.get("/")
def home():
    return render_template("index.html")


@app.post("/api/analyze")
def analyze_image():
    if "image" not in request.files:
        return jsonify({"error": "Please choose an image first."}), 400

    image = request.files["image"]
    if not image.filename:
        return jsonify({"error": "No image selected."}), 400

    if not allowed_file(image.filename):
        return jsonify({"error": "Use a PNG, JPG, JPEG or WEBP image."}), 400

    if not client:
        return jsonify({
            "error": "GEMINI_API_KEY is missing. Add it to your .env file first."
        }), 500

    safe_name = secure_filename(image.filename)
    saved_path = UPLOAD_FOLDER / f"{uuid.uuid4().hex}_{safe_name}"
    image.save(saved_path)

    try:
        with Image.open(saved_path) as pil_img:
            prompt = (
                "You are StudyAI, a helpful study companion for students. "
                "Analyze this study image quickly and return:\n"
                "1. 'topic': The main topic or concept shown in the image (3 to 7 words).\n"
                "2. 'points': Return 9 short, crisp bullet points for quick exam revision."
            )
            response = call_gemini_with_retry(pil_img, prompt, QuickStudyInfo)

        data = QuickStudyInfo.model_validate_json(response.text)
        encoded_topic = quote_plus(data.topic)

        links = [
            {
                "title": f"Google Search: {data.topic}",
                "url": f"https://www.google.com/search?q={encoded_topic}",
            },
            {
                "title": f"YouTube learning resources: {data.topic}",
                "url": f"https://www.youtube.com/results?search_query={encoded_topic}",
            },
            {
                "title": f"Wikipedia: {data.topic}",
                "url": f"https://en.wikipedia.org/wiki/Special:Search?search={encoded_topic}",
            },
        ]

        return jsonify({
            "success": True,
            "filename": safe_name,
            "topic": data.topic,
            "points": data.points,
            "links": links,
        })

    except Exception as exc:
        return jsonify({"error": f"Failed to analyze image: {str(exc)}"}), 500

    finally:
        if saved_path.exists():
            saved_path.unlink()


@app.post("/api/description")
def generate_description():
    if "image" not in request.files:
        return jsonify({"error": "Please choose an image first."}), 400

    image = request.files["image"]
    if not image.filename:
        return jsonify({"error": "No image selected."}), 400

    if not allowed_file(image.filename):
        return jsonify({"error": "Use a PNG, JPG, JPEG or WEBP image."}), 400

    if not client:
        return jsonify({
            "error": "GEMINI_API_KEY is missing. Add it to your .env file first."
        }), 500

    safe_name = secure_filename(image.filename)
    saved_path = UPLOAD_FOLDER / f"{uuid.uuid4().hex}_{safe_name}"
    image.save(saved_path)

    try:
        with Image.open(saved_path) as pil_img:
            prompt = (
                "You are StudyAI, a helpful study companion for students. "
                "Analyze this study image carefully and return:\n"
                "- 'notes': Return 6 to 7 complete, well-written paragraphs (NOT bullet points or one-liners). "
                "Each paragraph MUST be approximately 5 lines long (around 54 to 72 words), explaining core concepts, "
                "definitions, step-by-step reasoning, and concrete examples in depth so a student can study directly from them."
            )
            response = call_gemini_with_retry(pil_img, prompt, DetailedDescription)

        parsed = DetailedDescription.model_validate_json(response.text)
        return jsonify({
            "success": True,
            "notes": parsed.notes,
        })

    except Exception as exc:
        return jsonify({"error": f"Failed to generate description: {str(exc)}"}), 500

    finally:
        if saved_path.exists():
            saved_path.unlink()


if __name__ == "__main__":
    app.run(debug=True)
