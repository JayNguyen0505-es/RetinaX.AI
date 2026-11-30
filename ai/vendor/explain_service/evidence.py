"""Server-side adapter for native RetinaX /infer evidence; never re-runs grading."""
import hashlib
import json
from pathlib import Path
import re

from PIL import Image
from .schema import Bundle, Detection, Grader


def from_infer(case_id, image_path, infer, *, grader, reviewer=None, uncertainty=None, attention=None):
    """The caller supplies grader provenance separately from the editable concept grade.

    `reviewer` must come from authenticated server records, not untrusted chat text.
    Missing class entries stay not_assessed. No source score is inferred from a grade.
    """
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", case_id):
        raise ValueError("invalid case id")
    path = Path(image_path).resolve(strict=True)
    with Image.open(path) as image:
        size = image.size
    if "image_size" in infer and tuple(infer["image_size"]) != size:
        raise ValueError("inference geometry does not match image")
    classes = infer.get("lesions", {}).get("classes", [])
    lesions = {}
    for entry in classes:
        key = entry["key"]
        if key in lesions:
            raise ValueError("duplicate lesion class")
        state = entry.get("state", "not_assessed")
        lesions[key] = Detection(state=state, count=entry.get("count") if state != "not_assessed" else None, polygons=entry.get("polygons", []), model=infer.get("model_version", "unavailable"), threshold=entry.get("threshold"), threshold_provenance=entry.get("threshold_provenance"))
    with path.open("rb") as handle:
        image_sha = hashlib.file_digest(handle, "sha256").hexdigest()
    return Bundle(case_id=case_id, image_size=size, image_sha256=image_sha, grader=Grader.model_validate(grader), lesions=lesions, reviewer=reviewer or [], uncertainty=uncertainty or infer.get("uncertainty", {}), concept_grade=infer.get("grade"), rule_trace=infer.get("rule_trace", []), attention=attention or {})


def register_case(case_dir, image_path, bundle):
    """Atomic local store write, intended for the authenticated case server only."""
    root = Path(case_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", bundle.case_id):
        raise ValueError("invalid case id")
    path = root / (bundle.case_id + ".json")
    if path.is_symlink():
        raise ValueError("case symlinks are forbidden")
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(dict(image_path=str(Path(image_path).resolve(strict=True)), bundle=bundle.model_dump(mode="json")), ensure_ascii=False))
    tmp.replace(path)
