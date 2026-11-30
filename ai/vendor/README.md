# Local service snapshots

`scrib/contest_service`, `scrib/core.py`, and `scrib/learning.py` are snapshots of
the project's SCRIB feedback workstream. `explain_service` is the local CHAT
image-grounding workstream. `PROVENANCE.json` records original source hashes,
readiness-marker state and copied-file hashes at packaging time.

The SCRIB service's project-specific state-root restriction is adapted to a
portable deployment default (`ai/contest-state`) and an explicit trusted
constructor state directory. The runtime bridge adds private authorization,
request-bound images, case binding, memory/priority gates, durable validation,
missing-class preservation and fail-closed trainer/activation hooks.
`cached_backend.py` is ported to injected cache loading/evaluation and explicit
source-only rows: no research manifest is imported, MAPLES/Messidor are refused,
and feedback without trainable MA/HE/EX pixels cannot be falsely marked used.
`explain_service/evidence.py` is included unchanged for local-store deployments.

No dataset, model weights, Ollama settings, research data loader or experimental
training runner is included. Optional services are mounted through
`ai/contest_bridge.py`; both features are disabled by default.
