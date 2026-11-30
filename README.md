# StudyAI frontend starter

A responsive navy-themed student study assistant frontend using HTML, CSS and JavaScript, with a small Python Flask backend.

## Run locally

1. Install Python 3.10 or newer.
2. Open a terminal in this project folder.
3. Create and activate a virtual environment (recommended).
4. Install dependencies:

```bash
pip install -r requirements.txt
```

5. Start the app:

```bash
python app.py
```

6. Open http://127.0.0.1:5000 in your browser.

## Current features

- Responsive navy dashboard
- Three learning modes: Detailed Notes, Explore and Short Points
- Image selection, preview, drag-and-drop and file validation
- Flask image-upload endpoint
- Demo output so the interface can be tested before AI integration

## Important

This starter does NOT yet call Gemini or Tavily. The returned notes and links are clearly marked demo content. The next development step is to connect Gemini to the `/api/analyze` route and Tavily (or another search provider) to the Explore mode.

Uploaded images are saved in the local `uploads/` folder. Do not deploy this starter publicly with real student images until you add secure file handling, retention/deletion rules, rate limiting and API-key protection.
