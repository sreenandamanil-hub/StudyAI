import os
import time
import uuid
from functools import wraps
from pathlib import Path
from urllib.parse import quote_plus

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request, session
from flask_sqlalchemy import SQLAlchemy
from google import genai
from google.genai import types
from google.genai.errors import APIError
from PIL import Image
from pydantic import BaseModel
from werkzeug.security import check_password_hash
from werkzeug.utils import secure_filename

load_dotenv()

app = Flask(__name__)

app.secret_key = os.getenv("SECRET_KEY", "change-this-local-secret")

app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024
app.config["SQLALCHEMY_DATABASE_URI"] = (
    os.getenv("DATABASE_URL") or "sqlite:///studyai.db"
).replace("postgres://", "postgresql://", 1)
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"

if os.getenv("RENDER"):
    app.config["SESSION_COOKIE_SECURE"] = True

db = SQLAlchemy(app)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
GEMINI_FALLBACK_MODEL = os.getenv(
    "GEMINI_FALLBACK_MODEL", GEMINI_MODEL
)

client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None

UPLOAD_FOLDER = Path("uploads")
UPLOAD_FOLDER.mkdir(exist_ok=True)

ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "webp"}


# DATABASE

class StudyHistory(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    topic = db.Column(db.String(250), nullable=False)
    filename = db.Column(db.String(250))
    points = db.Column(db.JSON, default=list)
    notes = db.Column(db.JSON, default=list)
    links = db.Column(db.JSON, default=list)
    created_at = db.Column(
        db.DateTime,
        server_default=db.func.now()
    )

    def to_dict(self):
        return {
            "id": self.id,
            "topic": self.topic,
            "filename": self.filename or "Study image",
            "points": self.points or [],
            "notes": self.notes or [],
            "links": self.links or [],
            "time": self.created_at.strftime("%d %b %Y, %I:%M %p")
            if self.created_at else ""
        }


with app.app_context():
    db.create_all()


# AUTH / SESSION HELPERS

def login_required(function):
    @wraps(function)
    def wrapper(*args, **kwargs):
        if not session.get("logged_in"):
            return jsonify({"error": "Please log in first."}), 401
        return function(*args, **kwargs)
    return wrapper


def history_access_required(function):
    """Allows access if logged in OR if STUDYAI_PASSWORD is not configured for local/demo use."""
    @wraps(function)
    def wrapper(*args, **kwargs):
        if not os.getenv("STUDYAI_PASSWORD") or session.get("logged_in"):
            return function(*args, **kwargs)
        return jsonify({"error": "Please log in first."}), 401
    return wrapper


@app.get("/")
def home():
    return render_template("index.html")


@app.post("/api/login")
def login():
    password = os.getenv("STUDYAI_PASSWORD")

    if not password:
        return jsonify({
            "error": "Set STUDYAI_PASSWORD in environment variables."
        }), 500

    data = request.get_json(silent=True) or {}
    entered = data.get("password", "")

    if password.startswith(("pbkdf2:", "scrypt:")):
        valid = check_password_hash(password, entered)
    else:
        valid = password == entered

    if not valid:
        return jsonify({"error": "Incorrect password."}), 401

    session.clear()
    session["logged_in"] = True

    return jsonify({"success": True})


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify({"success": True})


# GEMINI

class QuickStudyInfo(BaseModel):
    topic: str
    points: list[str]


class DetailedDescription(BaseModel):
    notes: list[str]


def allowed_file(filename):
    return (
        "." in filename
        and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS
    )


def is_transient_503(err):
    code = getattr(err, "code", None) or getattr(err, "status_code", None)
    return (
        code in (429, 503)
        or "503" in str(err)
        or "UNAVAILABLE" in str(err).upper()
    )


def call_gemini_with_retry(pil_img, prompt, schema):
    if not client:
        raise RuntimeError("GEMINI_API_KEY is missing.")

    models = [GEMINI_MODEL]

    if GEMINI_FALLBACK_MODEL not in models:
        models.append(GEMINI_FALLBACK_MODEL)

    last_error = None

    for model in models:
        for attempt in range(2):
            try:
                return client.models.generate_content(
                    model=model,
                    contents=[pil_img, prompt],
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=schema
                    )
                )
            except APIError as error:
                last_error = error

                if is_transient_503(error) and attempt == 0:
                    time.sleep(1.5)
                    continue

                break

    raise last_error or RuntimeError("Gemini service unavailable.")


def receive_image():
    if "image" not in request.files:
        return None, None, "Please choose an image first."

    image = request.files["image"]

    if not image.filename:
        return None, None, "No image selected."

    if not allowed_file(image.filename):
        return None, None, "Use PNG, JPG, JPEG or WEBP."

    safe_name = secure_filename(image.filename)
    path = UPLOAD_FOLDER / f"{uuid.uuid4().hex}_{safe_name}"

    image.save(path)

    return image, path, None


# STEP 1: QUICK ANALYSIS

@app.post("/api/analyze")
def analyze_image():
    image, path, error = receive_image()

    if error:
        return jsonify({"error": error}), 400

    try:
        with Image.open(path) as original:
            pil_img = original.convert("RGB")

            prompt = (
                "You are StudyAI, a helpful study companion. "
                "Analyze the uploaded study image. "
                "Return a topic of 3 to 7 words and exactly "
                "9 short, clear revision points."
            )

            response = call_gemini_with_retry(
                pil_img, prompt, QuickStudyInfo
            )

        data = QuickStudyInfo.model_validate_json(response.text)

        encoded = quote_plus(data.topic)

        links = [
            {
                "title": f"Google Search: {data.topic}",
                "url": f"https://www.google.com/search?q={encoded}"
            },
            {
                "title": f"YouTube: {data.topic}",
                "url": f"https://www.youtube.com/results?search_query={encoded}"
            },
            {
                "title": f"Wikipedia: {data.topic}",
                "url": f"https://en.wikipedia.org/wiki/Special:Search?search={encoded}"
            }
        ]

        return jsonify({
            "success": True,
            "filename": secure_filename(image.filename),
            "topic": data.topic,
            "points": data.points,
            "links": links
        })

    except Exception:
        app.logger.exception("Quick analysis failed")
        return jsonify({
            "error": "Analysis failed. Please try again."
        }), 500

    finally:
        path.unlink(missing_ok=True)


# STEP 2: DETAILED NOTES

@app.post("/api/description")
def generate_description():
    image, path, error = receive_image()

    if error:
        return jsonify({"error": error}), 400

    try:
        with Image.open(path) as original:
            pil_img = original.convert("RGB")

            prompt = (
                "You are StudyAI. Explain the study image carefully. "
                "Return 6 to 7 complete paragraphs. "
                "Each paragraph should contain approximately "
                "54 to 72 words. Include definitions, explanations, "
                "reasoning and examples. Do not return bullet points."
            )

            response = call_gemini_with_retry(
                pil_img, prompt, DetailedDescription
            )

        data = DetailedDescription.model_validate_json(response.text)

        return jsonify({
            "success": True,
            "notes": data.notes
        })

    except Exception:
        app.logger.exception("Detailed notes failed")
        return jsonify({
            "error": "Detailed notes could not be generated."
        }), 500

    finally:
        path.unlink(missing_ok=True)


# SAVE OR UPDATE HISTORY ENTRY

@app.post("/api/history")
@history_access_required
def save_history():
    data = request.get_json(silent=True) or {}

    topic = str(data.get("topic", "")).strip()
    if not topic:
        return jsonify({"error": "Topic is required."}), 400

    entry_id = data.get("id")
    filename = str(data.get("filename", "Study image"))[:250]
    points = data.get("points") if isinstance(data.get("points"), list) else []
    notes = data.get("notes") if isinstance(data.get("notes"), list) else []
    links = data.get("links") if isinstance(data.get("links"), list) else []

    if entry_id:
        entry = db.session.get(StudyHistory, entry_id)
        if entry:
            entry.topic = topic[:250]
            entry.filename = filename
            entry.points = points
            entry.notes = notes
            entry.links = links
            db.session.commit()
            return jsonify({
                "success": True,
                "id": entry.id,
                "entry": entry.to_dict()
            })

    entry = StudyHistory(
        topic=topic[:250],
        filename=filename,
        points=points,
        notes=notes,
        links=links
    )

    db.session.add(entry)
    db.session.commit()

    return jsonify({
        "success": True,
        "id": entry.id,
        "entry": entry.to_dict()
    })


# GET HISTORY

@app.get("/api/history")
@history_access_required
def get_history():
    entries = StudyHistory.query.order_by(
        StudyHistory.created_at.desc(),
        StudyHistory.id.desc()
    ).limit(100).all()

    return jsonify([item.to_dict() for item in entries])


# DELETE ONE ENTRY

@app.delete("/api/history/<int:entry_id>")
@history_access_required
def delete_history(entry_id):
    entry = db.session.get(StudyHistory, entry_id)

    if not entry:
        return jsonify({"error": "History not found."}), 404

    db.session.delete(entry)
    db.session.commit()

    return jsonify({"success": True})


# CLEAR HISTORY

@app.delete("/api/history")
@history_access_required
def clear_history():
    StudyHistory.query.delete()
    db.session.commit()

    return jsonify({"success": True})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", 5000)), debug=True)
