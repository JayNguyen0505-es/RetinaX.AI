# Contestable clinician review (opt-in draft)

This extension lets clinicians contest lesion evidence with original-image
scribbles, prioritize uncertain regions, submit auditable feedback, and request
local image-grounded explanations. The model grade and saved clinical assessment
remain separate. Browser proxy grades continue to count polygons only; sparse
strokes do not silently become diagnoses or count as a complete lesion mask.

## Enable deliberately

All new service features default to **off**. The browser obtains capabilities
from the authenticated `/api/contest/config` endpoint; disabled deployments retain
the existing review workspace and chat modes.

| Setting | Process | Default | Purpose |
| --- | --- | --- | --- |
| `CONTEST_V2_ENABLED=1` | API and AI | off | Feedback, uncertainty, refinement, registry and jobs |
| `EXPLAIN_CASE_ENABLED=1` | API and AI | off | Separate `/api/chat/explain` → `/explain` route |
| `CONTEST_RETRAIN_ENABLED=1` | AI | off | Allow explicit admin-triggered candidate jobs |
| `CONTEST_ADMIN_IDS` | API | empty | Comma-separated authenticated doctor IDs; demo accounts receive no implicit admin access |
| `CONTEST_SERVICE_TOKEN` | API and AI | empty | Shared private service credential; enabled AI routes refuse an empty or incorrect token |
| `CONTEST_AI_URL` | API | `AI_URL` | Pinned private AI origin; the browser never supplies it |
| `CONTEST_STATE_DIR` | AI | `ai/contest-state` | Durable registry, jobs, validation results and audit records; exclude from git and back up with application data |
| `LESION_MODEL_VERSION` | AI | `lesion-v0` | Identifier of the actually loaded specialists; recorded with new predictions |
| `CHAT_EXPLAIN_BACKEND` | AI | `template` | `template`, `ollama`, or `transformers`; `fake` is a synthetic development fixture |
| `CHAT_EXPLAIN_MODEL` | AI | `qwen3.5:4b` | Allowlisted loopback model for the optional Ollama backend |
| `CHAT_EXPLAIN_MODEL_PATH` | AI | unset | Existing local snapshot for the Transformers backend; no remote downloads |
| `CONTEST_FAKE_BACKEND=1` | AI | off | Explicit synthetic CPU fixtures; never enable for patient review |

Use a fresh private service token supplied through the deployment environment.
Do not put it in Vite settings, browser code, source control or example commands.
Existing general chat configuration and `server/chat.js` are unchanged.

`ai/main.py` mounts the adapter and reuses its already-loaded specialists.
It does not start a second model process. The optional `contest_app:app` entry
point is useful for isolated CPU fixtures and template-only explanations. It has
no production lesion predictor by default and fails closed for uncertainty.
Install `ai/requirements-contest.txt` into a dedicated environment that can reuse
the DGX's existing PyTorch build. Tests need FastAPI, Pydantic 2, Pillow, NumPy,
SciPy, OpenCV, pytest and httpx; they do not load weights or call Ollama.

Choose a free loopback port appropriate to your environment. On the shared DGX,
ports 8000, 8010 and 8011 are reserved and must not be queried or restarted.
Start enabled GPU services under `nice -n 10`. The adapter checks the same
`free -g` MemAvailable field before GPU operations: at least 12 GiB for lesion
operations and at least 24 GiB for VLM initialization/inference. A closed gate
returns a retryable error; it does not evict or reprioritize any other process.
Do not run `start-all-dgx.sh` to test this branch on a shared machine.

## Review workflow

1. Choose a lesion type, Brush and positive or negative polarity. Brush width is
   in original image pixels. Mouse, pen and touch share the SVG coordinate
   transform, including when zoomed. Negative strokes use dashes and a minus
   label; type colours retain the existing Okabe–Ito palette.
2. Eraser removes whole vector strokes of the selected lesion type. One gesture
   is one history action. Lesion decisions, notes, strokes, erasure and uncertain
   region review all use the same undo/redo timeline. A second touch cancels a
   pending stroke before pinch zoom; pointer cancellation discards the gesture.
3. Load uncertainty explicitly, toggle the selected lesion type’s image overlay, and select “Use
   uncertainty queue with Next unreviewed”. Queue order follows the service.
   Mark a region reviewed after inspection; this queue progress is local/exported
   context and does not itself confirm or reject a lesion.
4. Choose reason codes and submit feedback. It is first stored as **queued** in
   SQLite. “Validate queued feedback” requests validation; “Refresh feedback”
   reconciles subsequent quarantine/rejection/model-use updates. An unavailable
   validator leaves a durable queued item with a retry reason.
5. Export retains polylines, polarity, brush width, image frame and review
   decisions without embedding the image. Submit/export and saving the clinical
   assessment remain separate actions. Unsaved edits retain navigation guards.

Existing cases can have an unknown historical lesion version. The UI labels
uncertainty as coming from the current model in that case; it does not invent a
version for the historical prediction. New inference results store their lesion
version. When a recorded version exists, server feedback must match it. Polygon
and retype feedback requires a second review in the vendored validator.

## API additions

The shared interface is preserved in [CONTEST_API.md](CONTEST_API.md).
The following application routes use existing session authentication, case
ownership checks, and existing request/concurrency limiters. Grounded chat also
uses the existing text-token budgets; vector coordinates use byte/geometry caps
instead of being charged as language tokens:

- `GET /api/contest/config`: capabilities and current user's admin access.
- `POST /api/cases/:id/feedback`: bounded geometry and reason codes; returns a
  durable queued item. Client identity and lifecycle fields are ignored.
- `GET /api/cases/:id/feedback` and `GET /api/cases/:id/feedback/:feedbackId`:
  case-scoped lifecycle information. Lists show the most recent 512 items.
- `POST /api/cases/:id/feedback/:feedbackId/validate`: explicit idempotent
  validation; only the private AI service supplies status and reasons.
- `POST /api/cases/:id/uncertainty` and `/refine`: owned-image context; refinement
  remains local to the image and never changes the global model.
- `GET /api/model/versions`, `GET /api/model/jobs/:jobId`, and
  `POST /api/model/retrain`, `/promote`, `/rollback`: administrator only.
- `POST /api/chat/explain`: `{case_id, question?, lang: "en"|"vi"}`. The server
  supplies the stored image, grade, lesions and validated reviewer decisions.
  Browser-supplied grades, images, models and prompts are not forwarded.

The API transmits image bytes and a minimal evidence bundle to its configured
private AI service, rather than assuming API and AI hosts share a filesystem.
No names, emails, patient codes or image paths enter the explanation bundle.
Reviewer IDs are SHA-256 pseudonyms. Feedback and mark notes remain in the API
database and are excluded from AI validation/explanation payloads. Free notes are bounded; reviewers must avoid
patient identifiers. Private AI calls require `X-Contest-Token`, with a separate
admin header accepted only after application-side authorization.

## Guarded learning and activation

The vendored SCRIB service persists candidates, anchor metrics, tolerances, jobs,
feedback provenance and explicit promotion/rollback audit events. A completed
candidate never becomes active automatically. Promotion requires a passed canary,
a current parent and a separate human action. The web panel displays anchor
metrics and parent comparisons before exposing promotion.

**Production training and atomic activation are integration extension points.**
`create_router(trainer=..., activator=..., training_case_loader=...)` must be wired to an approved source-only
trainer, replay data, fixed anchor evaluation and actual lesion checkpoint
activation. The default production adapter refuses these actions with 503;
enabling a flag alone cannot turn a metadata update into a claimed live model
switch. No grader retraining exists in this extension. MAPLES and Messidor must
never enter training, replay or trainer fitting. Their images/masks/grades are not
vendored, and no research data-manifest or experimental training runner is
imported by the deployed service. Synthetic fixture training exercises registry
lifecycle only and reports `fake_model: true`.

An integration supplying a real trainer must preserve the memory gate, process
priority, per-worker GPU budget, source-data provenance, frozen anchor evaluation
and rollbackable activation. Start jobs that can exceed an hour in a detached
pipeline that writes results and a report and touches a completion marker.
Persist the registry and candidate artifacts on the same durable deployment
volume. Source learning primitives are available under `ai/vendor/scrib/learning.py`;
they do not constitute a production training-data or checkpoint configuration.
The accompanying `CachedResearchBackend` is ported to explicit injected rows,
cache loading and evaluators. It refuses MAPLES/Messidor and unknown sources,
requires train-only feedback/replay and updates MA/HE/EX residual heads only.
It does not import the upstream experimental data manifest. Cache identities,
image binding and source provenance must be approved by the deployment owner.

## Explanation semantics

The default enabled backend summarizes recorded evidence using a deterministic
template and is labelled **no image observations**. An explicitly configured
local VLM sees the unmodified image with structured evidence. The vendored
validator accepts structured observations only and renders controlled prose;
arbitrary VLM prose or a proposed new grade is never displayed as an action.
Claims show evidence-reference chips and unsupported or contradicted observations
are visibly **Unverified**. All VLM observations remain labelled unverified in
the UI even when detector/reviewer evidence corroborates them. Missing cutoffs,
unknown lesion classes and conflicting evidence cause abstention. The stored
application prediction does not currently contain raw grader scores or cutoff
provenance; these are left unavailable rather than fabricated.

Image bytes stay within the private deployment and the local VLM. The Ollama
backend pins loopback, disables proxies and redirects, restricts model names and
bounds residency. No production Ollama configuration is changed by this branch.

## Checks and limitations

```sh
node --test server/*.test.js web/src/lesionReview.test.js web/src/contestReview.test.js
PYTHONPATH=ai PYTHONDONTWRITEBYTECODE=1 python -B -m pytest -q -p no:cacheprovider ai/tests
npm --prefix web run build
```

For the repository-independent browser harness, before/after screenshots and
full-stack synthetic fixtures, see the accompanying RX2 handoff report. Browser
verification uses the existing Chromium CDP setup; no Playwright dependency was
present. It is not a screen-reader, physical pen/tablet or cross-browser study.

Uncertainty is uncalibrated three-view TTA plus entropy in the live specialist
adapter; no independent ensemble is configured, and the method label says so.
Anatomy masks and trusted reviewer reliability are not configured in that
adapter, so the validator cannot claim vessel/disc-aware protection there.
Refinement is available through the API and does not replace the local polygon
proxy. Queue progress is local to the tab or JSON export. Feedback retrieval and
validation are explicit user actions, not background polling. The training and
activation hooks, data governance, clinical validation and deployment security
review remain prerequisites for a real learning loop. These synthetic tests
establish integration behavior, not diagnostic or clinician benefit.

A portable synthetic end-to-end flow is included in
[tests/browser](../tests/browser/README.md). It starts its own CPU-only fixtures
on ephemeral loopback ports and writes screenshots outside the repository.
Case deletion removes the application's local feedback rows; pseudonymous AI
registry provenance already used for model audits is retained separately.
