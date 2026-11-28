from __future__ import annotations

import math
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator

Lesion = Literal["MA", "HE", "EX", "SE", "IRMA", "NV"]
KEYS = ("MA", "HE", "EX", "SE", "IRMA", "NV")
Point = tuple[float, float]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Grader(Strict):
    grade: int | None = Field(default=None, ge=0, le=4)
    score: float | None = None
    model: str = "unavailable"
    cutoffs: list[float] = Field(default_factory=list)
    cutoff_provenance: str | None = None
    preprocessing: str | None = None

    @model_validator(mode="after")
    def ordered(self):
        if self.cutoffs and (len(self.cutoffs) != 4 or self.cutoffs != sorted(set(self.cutoffs))):
            raise ValueError("four strictly increasing cutoffs required")
        return self


class Detection(Strict):
    state: Literal["found", "none", "not_assessed"] = "not_assessed"
    count: int | None = Field(default=None, ge=0)
    polygons: list[list[Point]] = Field(default_factory=list)
    model: str = "unavailable"
    threshold: float | None = Field(default=None, ge=0, le=1)
    threshold_provenance: str | None = None

    @model_validator(mode="after")
    def coherent(self):
        if self.state != "found" and (self.polygons or self.count not in (None, 0)):
            raise ValueError("none/not_assessed cannot carry positive evidence")
        if self.state == "not_assessed" and self.count is not None:
            raise ValueError("not_assessed count must be null")
        if self.state == "found" and self.count == 0:
            raise ValueError("found cannot have count zero")
        if self.count is not None and len(self.polygons) > self.count:
            raise ValueError("more polygons than detections")
        return self


class Review(Strict):
    id: str
    lesion_type: Lesion
    action: Literal["confirm", "reject", "add"]
    polygon: list[Point] = Field(default_factory=list)
    lesion_id: str | None = None


class Landmark(Strict):
    point: Point
    radius: float = Field(gt=0)


class Bundle(Strict):
    case_id: str
    image_size: tuple[int, int]
    image_sha256: str | None = None
    grader: Grader = Field(default_factory=Grader)
    lesions: dict[Lesion, Detection] = Field(default_factory=dict)
    reviewer: list[Review] = Field(default_factory=list)
    uncertainty: dict = Field(default_factory=dict)
    concept_grade: int | None = Field(default=None, ge=0, le=4)
    rule_trace: list[str] = Field(default_factory=list)
    attention: dict = Field(default_factory=dict)
    landmarks: dict[Literal["near_disc", "near_macula"], Landmark] = Field(default_factory=dict)
    temporal_side: Literal["left", "right"] | None = None

    @model_validator(mode="after")
    def geometry(self):
        w, h = self.image_size
        if min(w, h) <= 0 or max(w, h) > 50000:
            raise ValueError("invalid native image dimensions")
        for key in KEYS:
            self.lesions.setdefault(key, Detection())
        for poly in [p for d in self.lesions.values() for p in d.polygons] + [r.polygon for r in self.reviewer if r.polygon]:
            if len(poly) < 3:
                raise ValueError("polygon requires at least three points")
            for x, y in poly:
                if not (math.isfinite(x) and math.isfinite(y) and 0 <= x < w and 0 <= y < h):
                    raise ValueError("polygon outside original image")
        for landmark in self.landmarks.values():
            x, y = landmark.point
            if not (0 <= x < w and 0 <= y < h):
                raise ValueError("landmark outside image")
        return self


class Observation(Strict):
    type: Literal["lesion"] = "lesion"
    lesion_type: Lesion
    present: bool
    point: Point | None = None
    location: str | None = Field(default=None, max_length=40)
    source: Literal["vlm_observation"] = "vlm_observation"
    confidence: float = Field(ge=0, le=1)


class Conflict(Strict):
    lesion_type: Lesion
    kind: Literal["not_visible", "wrong_type", "wrong_location", "uncertain"]


class VLMOutput(Strict):
    claims: list[Observation] = Field(default_factory=list, max_length=40)
    conflicts: list[Conflict] = Field(default_factory=list, max_length=6)
    abstained: bool = False
