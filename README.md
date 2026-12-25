<h1 align="center">RetinaX.ai</h1>

<p align="center">
  <b>Explainable diabetic retinopathy screening support for ophthalmologists.</b><br>
  The AI proposes a grade and shows its evidence. The doctor decides.
</p>

<p align="center">
  <a href="https://retinax.pages.dev"><b>Live demo</b></a> ·
  <a href="https://github.com/JayNguyen0505-es/DR-CCEM"><b>Research code (DR-CCEM)</b></a> ·
  <a href="#run-it-locally">Run locally</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#license">License</a>
</p>

<p align="center">
  🏆 <b>First Prize, USTH Student Scientific Research Competition 2026</b><br>
  Built on the research project <i>Lesion-Aware Explainable AI Diabetic Retinopathy Grading on Fundus Images</i>,
  with the Analytics Everywhere Lab (University of New Brunswick) and USTH.
</p>

<table align="center">
  <tr>
    <td align="center"><img src="web/public/assets/demo-fundus.jpg" width="240" alt="Fundus photograph"><br><sub>Fundus photograph</sub></td>
    <td align="center"><img src="web/public/assets/demo-gradcam.jpg" width="240" alt="Grad-CAM++ map"><br><sub>Grad-CAM++ (on upload)</sub></td>
    <td align="center"><img src="web/public/assets/demo-ccem.jpg" width="240" alt="CCEM map"><br><sub>CCEM (proposed method)</sub></td>
  </tr>
</table>

> [!WARNING]
> **RetinaX.ai is not a medical device** and must not be used to diagnose, screen or treat anyone. It is research, education and demonstration software. Every AI grade must be confirmed by a qualified clinician. The full clinical disclaimer is in [NOTICE](NOTICE).

---

## Two repositories, one project

| Repository | What it holds |
|---|---|
| **[DR-CCEM](https://github.com/JayNguyen0505-es/DR-CCEM)** | The research: the three-stage training pipeline for the grading model, the CCEM explanation method, and the explanation benchmark against expert lesion masks. |
| **RetinaX** (this repo) | The application that puts that research in front of a doctor: web app, API, case workflow, and a model service that loads the DR-CCEM code at runtime. |

RetinaX does not copy the research code. Its model service imports the grading model, preprocessing, explainers and CCEM fusion directly from a DR-CCEM checkout (see [Using the real model](#using-the-real-model)), so the app always runs the same code the results were measured with.

## What it does

A doctor uploads a fundus photograph. The model service returns a **DR grade (0–4)** on the International Clinical DR scale, an **explanation heatmap** and **lesion marks**. The doctor then agrees, or overrides the grade with a written reason.

**The doctor's answer is the diagnosis of record. The model never overwrites it, and the model's own grade is never overwritten either.** Both are kept side by side, and every disagreement becomes a training signal for the next model version.

- **Ordinal DR grading.** EfficientNet-B7 (Noisy Student) + CBAM regression model, with three-view test-time augmentation and Nelder-Mead-optimised thresholds that turn the score into a grade.
- **Two explanation maps.** Grad-CAM++ appears instantly on upload. **CCEM** (Consensus-Calibrated Explanation Map), the project's proposed method, is computed after it.
- **Lesion localisation** for six lesion types (MA, HE, EX, SE, IRMA, NV) using separate lesion models trained on FGADR. NV is shown as "not assessed" because its recall is not yet credible.
- **Fundus gate.** A CLIP-based check rejects images that are not fundus photographs before they reach the grader.
- **Case assistant.** A local LLM (via Ollama) can discuss a case with the doctor but has **no write path**. Clinician notes are fenced so they cannot act as prompt injection.
- **Doctor accounts** with email confirmation, approval of new browsers, password reset, rate limiting, and hashed, expiring tokens.
- **Light and dark themes**, with severity colours reserved for the DR grade only.

## Architecture

Three processes, by design:

```
web/      React 18 + Vite        the doctor's screens and the public landing page
server/   Express + SQLite       accounts, cases, business rules, assistant proxy
ai/       FastAPI + PyTorch      grading model, explanation maps, lesion models, fundus gate
```

The model runs behind its own HTTP service rather than inside the API: it is a Python model and the API is Node, and the regression score and thresholds must stay inside the model service. Only the grade, the explanation maps and the lesion regions leave it.

`/` is a public landing page, styled under `.rx-landing` so it cannot leak into the app. Every other route requires a session and redirects to `/login`.

## Repository layout

```
web/                    React front end
  src/landing/          public landing page (scoped CSS)
  src/pages/            Login · Cases · NewCase · CaseDetail
  functions/api/        Cloudflare Pages Function proxying /api/*
server/                 Express API: routes, auth, business rules, mail, assistant proxy
  demo-images/          public-dataset demo images + precomputed results (never real patients)
ai/                     FastAPI service: grading, CAM/CCEM via DR-CCEM, lesion models, fundus gate
tools/                  deploy archives, status checks, backups, seeding, dataset sampling
docs/OPERATIONS.md      what to do when something is down
SETUP.md · DEPLOY.md    first-run guide and deployment runbook
KNOWN-ISSUES.md         open items and resolved issues
LICENSE · NOTICE        Apache-2.0, attributions, dataset terms, clinical disclaimer
```

## Data

No real patient images are in this repository, and none may be added. The project used these public datasets, none of which is redistributed here; each remains under its own terms.

Sources and citation requirements are in [NOTICE](NOTICE).

## Authors

- **Nguyen Truong Thinh** · [@JayNguyen0505-es](https://github.com/JayNguyen0505-es)
- **Nguyen Hai Phong** · [@Xx-Pumpkin-xX](https://github.com/Xx-Pumpkin-xX)

Developed at the University of Science and Technology of Hanoi (USTH), in collaboration with the [Analytics Everywhere Lab](https://www.cs.unb.ca/~hcao3/), University of New Brunswick.

## License

Copyright © 2026 [Nguyen Truong Thinh](https://github.com/JayNguyen0505-es) and [Nguyen Hai Phong](https://github.com/Xx-Pumpkin-xX).

This repository is published for portfolio and reference purposes; no license is granted to copy, modify or redistribute it without the authors' permission.

What this license does **not** cover:

- **The DR-CCEM research code** is a separate repository under its own terms.
- **Model weights** are not distributed and not licensed. The lesion models are derived from FGADR under a data-use agreement and must never be published.
- **Datasets and demo images** remain under the terms of their original providers (APTOS 2019, EyePACS, Messidor-2, MAPLES-DR, FGADR).
- **Clinical use.** The license grants no right to use this software on patients. RetinaX.ai is provided as is, without warranty, under Sections 7 and 8 of the license. See the clinical disclaimer in [NOTICE](NOTICE).
