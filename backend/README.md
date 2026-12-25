# Meridian Research — Python Backend

Backend-only Python 3.11 codebase implementing the Meridian Research API:
ArXiv preprint retrieval, Gemini Interactions API orchestration, UCB1/Softmax RL policy
updates, and an isolated AST-validated Python 3.11 simulation sandbox.

## Run Immediately (Zero Third-Party Dependencies)

```bash
export GEMINI_API_KEY="your-key-here"
python3 backend/serve.py
```

By default this listens on `http://0.0.0.0:3000` (controlled by `HOST` and `PORT`).

## Run with FastAPI (Production / OpenAPI Docs)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

export GEMINI_API_KEY="your-key-here"
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Or build and run with Docker:

```bash
docker build -t meridian-backend ./backend
docker run -p 8000:8000 -e GEMINI_API_KEY="your-key-here" meridian-backend
```

Interactive FastAPI docs are available at `http://localhost:8000/docs`.

## Environment Variables

- `GEMINI_API_KEY` — Required for `/api/agent/*` endpoints.
- `GEMINI_MODEL_ID` — Optional model override (default: `gemini-helium`).
- `CORS_ORIGINS` — Comma-separated allowed origins (default: `http://localhost:3000,http://127.0.0.1:3000`).
- `PORT` — Server port (`3000` for `serve.py`, `8000` for `app.main:app`).
- `HOST` — Bind host (default: `0.0.0.0`).

## API Endpoints

- `GET  /` — Service info and endpoint listing
- `GET  /api/health`
- `GET  /api/arxiv/search?q=...&category=all&maxResults=8&sortBy=relevance`
- `POST /api/agent/analyze-figure`
- `POST /api/agent/hypothesize`
- `POST /api/agent/generate-code`
- `POST /api/agent/fix-code`
- `POST /api/agent/evaluate-rl`
- `POST /api/agent/synthesize-draft`
- `POST /api/sandbox/execute`
- `GET  /api/rl/strategies`
- `POST /api/rl/init`
- `POST /api/rl/recompute`

## Tests

```bash
PYTHONPATH=backend PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s backend/tests -v
```
