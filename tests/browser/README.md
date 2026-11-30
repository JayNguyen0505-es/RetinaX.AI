# Synthetic contest browser flow

Requires Node 22+ (built-in WebSocket and SQLite), installed `server/` and `web/`
dependencies, a built web bundle, Chromium, and a Python environment with the CPU
service/test dependencies. No Playwright package is required. No weights,
research datasets, external accounts or production services are used.

```sh
npm --prefix web run build
CONTEST_TEST_PYTHON=/path/to/python \
CHROMIUM_BIN=/path/to/chromium \
RX_ARTIFACT_DIR=/path/outside/repository/browser-artifacts \
node tests/browser/run.mjs
```

The runner draws a deterministic synthetic image, selects ephemeral loopback
ports, starts only its own fake-model API/AI processes, checks the real JWT/SQLite application server and runs the full contest
flow, records requests/check results/screenshots and stops its child processes.
`CONTEST_FAKE_BACKEND=1` is forced in these children, and an ephemeral private
service token is passed through their environment. Nothing is pushed or
published. GPU inference, real training and production Ollama are never invoked.

Artifacts live outside the repository; the final JSON line gives their path.
On DGX installations that require a staged Chromium runtime, point
`CHROMIUM_BIN` at that local wrapper. This is a Chromium synthetic-flow check,
not a cross-browser or physical-device accessibility certification.
