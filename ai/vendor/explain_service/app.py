from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from pathlib import Path
from fastapi import FastAPI, HTTPException
from pydantic import Field
from PIL import Image

from .backends import FakeBackend, OllamaBackend, TransformersBackend
from .core import explain, template
from .schema import Bundle, Strict

ROOT = Path(__file__).resolve().parents[1]


class ExplainRequest(Strict):
    case_id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,128}$")
    question: str | None = Field(default=None, max_length=1000)
    lang: str = Field(default="en", pattern=r"^(vi|en)$")


class CaseStore:
    def __init__(self, root, image_roots):
        self.root = Path(root).resolve()
        self.image_roots = [Path(p).resolve() for p in image_roots]

    def load(self, case_id):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", case_id):
            raise ValueError("invalid case id")
        path = (self.root / (case_id + ".json")).resolve()
        if not path.is_relative_to(self.root):
            raise ValueError("case store escape")
        data = json.loads(path.read_text())
        image_path = Path(data["image_path"]).resolve(strict=True)
        if not any(image_path.is_relative_to(root) for root in self.image_roots):
            raise ValueError("image outside allowed local roots")
        b = Bundle.model_validate(data["bundle"])
        if b.case_id != case_id:
            raise ValueError("case binding mismatch")
        sha = hashlib.sha256(image_path.read_bytes()).hexdigest()
        if b.image_sha256 is not None and sha != b.image_sha256:
            raise ValueError("image hash mismatch")
        b.image_sha256 = sha
        with Image.open(image_path) as image:
            rgb = image.convert("RGB")
        if rgb.size != b.image_size:
            raise ValueError("image dimensions mismatch")
        return b, rgb


def create_app(store=None, backend=None):
    app = FastAPI(title="RetinaX local evidence explanation", docs_url=None, redoc_url=None)
    store = store or CaseStore(os.getenv("CHAT_CASE_DIR", str(ROOT / "cases")), os.getenv("CHAT_IMAGE_ROOTS", str(ROOT.parent)).split(os.pathsep))
    if backend is None:
        kind = os.getenv("CHAT_EXPLAIN_BACKEND", "template")
        if kind == "fake":
            backend = FakeBackend()
        elif kind == "ollama":
            backend = OllamaBackend(os.getenv("CHAT_EXPLAIN_MODEL", "qwen3.5:4b"))
        elif kind == "transformers":
            backend = TransformersBackend(os.environ["CHAT_EXPLAIN_MODEL_PATH"])
        elif kind != "template":
            raise ValueError("unknown backend")
    lock = threading.Lock()

    @app.get("/health")
    def health():
        return {"ok": True, "backend": backend.name if backend else "template", "local_only": True}

    @app.post("/explain")
    @app.post("/ai/explain")
    def endpoint(request: ExplainRequest):
        try:
            b, image = store.load(request.case_id)
        except FileNotFoundError:
            raise HTTPException(404, "case unavailable")
        except Exception:
            raise HTTPException(422, "invalid case evidence or image binding")
        if not lock.acquire(blocking=False):
            raise HTTPException(429, "explanation busy")
        try:
            return explain(b, image, backend, request.lang, request.question) if backend else template(b, request.lang)
        finally:
            lock.release()

    return app


app = create_app()
