# CONTRACT_contest_v2 — shared interface for SCRIB, CHAT and RX2 (v2.0)

Owner of changes: the worker that needs a change edits this file, bumps the minor version, and lists the change at the bottom. Keep every change backwards-compatible with v2.0.

## Conventions
- Coordinates: original image pixels, same system as the existing `regions` and `lesions` polygons and `image_size` returned by `/infer`.
- Lesion types, fixed order: MA, HE, EX, SE, IRMA, NV. Lesion states keep the existing contract: found / none / not_assessed.
- Model versions are strings `lesion-vN` (lesion detectors) and `grader-<name>` (grader). The grader is never retrained by this loop.
- Reviewer identity is a pseudonymous id; no names, emails or patient identifiers in any payload or log.

## 1. Uncertainty (AI service)
`POST /ai/uncertainty` `{ case_id, model_version? }` →
```
{ model_version, method: "tta+ensemble+entropy", calibrated: bool,
  per_class: { "MA": { map_png_b64, map_box: [x0,y0,x1,y1],
                        regions: [ { id, polygon: [[x,y],...], score: 0..1,
                                     kind: "possible_miss"|"possible_false_positive"|"boundary" } ] }, ... },
  review_queue: [ region ids, most uncertain first ] }
```
`map_png_b64` is an 8-bit grayscale PNG covering `map_box` (the crop box used by `/infer`).

## 2. One-shot refinement of the current image (AI service)
`POST /ai/refine` `{ case_id, model_version, scribbles: [Scribble], decisions: [Decision] }` →
`{ lesions: <same shape as /infer "lesions" block>, refined: true, global_model_changed: false, uncertainty?: <section 1 shape> }`
Never changes the global model.

## 3. Feedback (server ⇄ AI service)
Scribble: `{ id, lesion_type, polarity: "positive"|"negative", brush_px, points: [[x,y],...], created_at }`
Decision: `{ lesion_id, action: "confirm"|"reject"|"retype"|"add", new_type?, polygon?, note? }`

`POST /api/cases/:id/feedback` body `{ model_version, reviewer_id, scribbles: [Scribble], decisions: [Decision], note?, reason_codes: [string] }` → `{ feedback_id, status: "queued" }`

`GET /api/cases/:id/feedback` → `[ { feedback_id, status, reasons: [string], used_in_model?: "lesion-vN", created_at } ]`

Status lifecycle: `queued → validated | quarantined | rejected`; validated items may later carry `used_in_model`.
Quarantine reasons (extensible): `contradicts_high_confidence`, `on_vessel`, `on_optic_disc`, `outside_fov`, `annotator_low_reliability`, `harms_anchor_set`, `gradient_conflict`, `needs_second_review`.

AI-side validation: `POST /ai/feedback/validate` `{ feedback }` → `{ status, reasons, scores: { ... } }`

## 4. Model registry and guarded retraining (AI service, admin only)
`GET /api/model/versions` → `[ { version, created_at, parent, trained_on_feedback_ids: [...], canary: { anchor_metrics: {...}, passed: bool, tolerance: {...} }, status: "active"|"candidate"|"rolled_back"|"rejected" } ]`
`POST /api/model/retrain` (admin) → `{ job_id }`; `GET /api/model/jobs/:job_id` → `{ state, progress, candidate_version? }`
`POST /api/model/promote` `{ version }` (admin, explicit human action; only if `canary.passed`) and `POST /api/model/rollback` `{ to_version }` (admin).
Nothing is promoted automatically. Retraining is off by default (feature flag) and must respect the existing GPU memory gate.

## 5. Image-grounded explanation (server → AI service → local VLM)
`POST /api/chat/explain` `{ case_id, question?, lang: "vi"|"en" }` → server adds auth/rate limits and proxies to `POST /ai/explain`.
Response:
```
{ answer_markdown, abstained: bool, model, latency_ms,
  claims: [ { text, source: "grader"|"detector"|"reviewer"|"vlm_observation",
              status: "supported"|"unsupported"|"contradicted",
              evidence_refs: [string], location?: "superior-temporal"|...|"near_disc"|"near_macula" } ],
  bundle_digest }
```
Rules: the VLM never changes the grade; unsupported VLM observations are either dropped or shown as "unverified"; images never leave the machine (local VLM only); the general RetinaX chat keeps working unchanged.

## Change log
- v2.0 (2026-11-29): initial contract written by the supervisor.
