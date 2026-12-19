# StudyStein Visual Learning Architecture

**Status: first implementation slice delivered; broader ecosystem remains incomplete.** The current code supports AI-generated, schema-validated schematic 3D scenes and AI selection of four deterministic simulation models. It does not provide verified scientific asset coverage, arbitrary subject solvers, or live-provider verification.

## Product direction

- **3D Explorer:** evolve the existing Anatomy Studio into an interactive 3D learning space for biology, chemistry, physics, geography, mathematics, and other topics only where a reliable visual model can be represented.
- **Simulation Lab:** evolve the existing Physics Simulation Studio into a cross-subject lab with adjustable parameters, deterministic calculations, graphs, and explanatory visuals.
- **Honest fallback:** if the topic, evidence, or renderer cannot support an accurate model, explain the limitation and provide a text/diagram explanation instead. Never substitute an unrelated preset or fabricated model.

## Current implementation baseline

| Area | Current behavior | Future change boundary |
|---|---|---|
| Anatomy / 3D Explorer | `AnatomyStudio.tsx` preserves the fixed heart, brain, cell, and lungs modes. `Explorer3DStudio.tsx` requests AI scene data; `Explorer3DScene.tsx` renders allow-listed Three.js primitives, labels, relationships, and interactions. | Add evidence-aware curated assets and richer validated renderer families only with domain-specific accuracy checks. Current generated geometry is schematic, not verified or to scale. |
| Physics / Simulation Lab | `PhysicsStudio.tsx` retains four modes and UI; `server/simulationMath.ts` factors out deterministic, range-checked equations used by pendulum, projectile, and orbit calculations. AI may select and parameterize only a schema-validated supported model. | Add unit-aware models and stronger solver validation; the current model registry is limited to four physics scenarios and is not cross-subject coverage. |
| Workspace integration | Both `StudentWorkspace.tsx` and `TeacherWorkspace.tsx` pass the active topic, subject, grade, and source text to the two new AI request surfaces. | Share session scope across every visual module and connect successful activities to progress evidence without counting page opens as mastery. |
| AI and API | `server/ai.ts`, `server/types.ts`, and `server/app.ts` implement strict schemas and authenticated/rate-limited `/api/visualizations/3d/spec` and `/api/simulations/spec` routes. Provider-backed requests require configured credentials and have not been live-verified. | Add explicit schema versioning, domain validators, source provenance, and integration tests against secured staging providers. |
| Rendering | Three.js and Canvas renderers consume bounded data and fixed primitive/motion allowlists. No model-generated code or markup is executed. | Keep renderers deterministic and allow-listed. Do not run model-written code, injected scripts, arbitrary HTML, or arbitrary SVG. |

## Proposed architecture

### 1. Request and capability resolution

The client sends a bounded learning request: topic, subject, grade, study context, and (where supplied) source material. The server resolves the request against explicitly supported model families and returns either a supported specification or a clear unsupported/uncertain result. Source-derived statements must remain distinguishable from supplementary AI explanation.

The model must not decide that a topic is scientifically representable merely by returning a plausible-looking shape. Unsupported, ambiguous, or weakly sourced requests should take the explanation fallback path.

### 2. Versioned, validated specifications

Use separate, versioned Zod contracts for:

- **3D scene specifications:** semantic subject/model family, scale/orientation, allow-listed primitive or renderer identifiers, bounded transforms/material tokens, labelled structures, relationships, and source/evidence references.
- **Simulation specifications:** allow-listed model identifier, named parameters with canonical units and bounded initial values, graph series identifiers, explanatory text, and explicit model limitations.

Schemas must validate sizes, counts, finite numeric values, allowed identifiers, graph/connection references, parameter ranges, and supported units. Schema validity is only structural; domain-specific validation must additionally confirm that a specification is compatible with a supported model and its assumptions.

AI may choose and fill data fields, but it may not invent executable formulas, renderer types, shader code, functions, or arbitrary geometry. A schema-valid response is not proof of scientific accuracy.

### 3. Deterministic simulation engine

Move each supported model’s equations and numerical update functions into pure, independently tested modules (for example, under a future `server/simulations/` or shared domain directory). The specification selects a known model and supplies validated parameters; deterministic code owns calculations, unit conversions, integration method, and outputs.

- Use canonical units internally and label displayed values/graphs with units.
- Check domain/range constraints and reject non-finite or unstable states.
- Identify model assumptions and approximation limits in the UI.
- Test calculations against analytical results where available and against invariants such as expected conservation or bounded numerical error.
- AI-generated prose can explain the result but cannot override calculated values.

### 4. Allow-listed 3D rendering

The 3D renderer consumes only validated scene data and fixed renderer implementations. It must not evaluate strings or interpret model content as markup. Rendered labels are sanitized plain text. Generic primitives are appropriate only when the UI calls them schematic; they must not be presented as anatomically or scientifically accurate without evidence and domain validation.

For complex structures that cannot be constructed reliably with supported primitives, return a source-grounded explanation, a simpler labelled relationship view, or an explicit unsupported message instead of hallucinating detailed geometry.

### 5. Fallback and recovery

If specification generation fails or validation fails, retry once with validation feedback. If it still fails, show a clear explanation and Retry action. If the topic is outside supported coverage or lacks adequate evidence, show the limitation and an alternative text/diagram explanation. Do not silently display one of the four existing physics presets or a fixed anatomy model as though it were generated for the requested topic.

Existing fixed models remain accessible as clearly identified legacy experiences until each replacement has equivalent tests and an intentional migration plan.

## Candidate implementation files

The first implementation slice changed the files below. Future extension points include:

- `client/src/components/AnatomyStudio.tsx` — replace fixed spec selection over time; keep Three.js lifecycle and allow-listed rendering isolated.
- `client/src/components/PhysicsStudio.tsx` — move simulation math/state out of the component; consume validated model/parameter specs and a calculation result.
- `client/src/components/StudentWorkspace.tsx` and `client/src/components/TeacherWorkspace.tsx` — supply topic/context, handle loading/error/unsupported states, and preserve role-specific workflows.
- `server/types.ts` — add schema versioning and stronger subject-specific accuracy validation to the existing strict schemas.
- `server/ai.ts` — extend specification-generation tasks only alongside fixed, tested solvers and renderers.
- `server/app.ts` — add future authenticated routes with request validation, per-user ownership, and explicit error responses.
- New renderer/calculation modules — proposed locations include `client/src/visualizations/` and `server/simulations/` (or a shared deterministic domain package if client-side computation is required).
- `server/ai.test.ts`, new pure simulation/schema tests, and `e2e/studio.spec.ts` — cover validation, unsupported topics, math, fallback, and both workspace journeys.
- `server/db.ts` and Supabase migrations — only if saving generated specifications/history becomes part of the product requirement; current workspace persistence is incomplete.
- `README.md`, `ARCHITECTURE.md`, `API_INTEGRATIONS.md`, and `TEST_REPORT.md` — update when behavior is actually implemented and verified.

## Remaining acceptance criteria

1. A request can produce only a versioned specification accepted by its Zod schema and supported-domain validators.
2. No model-generated code, script, arbitrary markup, or untrusted SVG is executed or rendered.
3. Existing heart/brain/cell/lungs and four physics presets remain available; the new Explorer is an additional mode.
4. Current simulation equations have focused regression tests; unit-aware models and broader invariants remain future work.
5. Unknown or unsupported topics produce a clear explanation fallback, not invented geometry or a misleading preset.
6. Loading, valid-result, validation-retry/failure, unsupported-topic, and Retry states are covered by tests.
7. Student and teacher context is isolated, server role/ownership checks remain authoritative, and no student names or unnecessary personal data are sent to providers.
8. Desktop, mobile, keyboard, and reduced-motion behavior are tested; the current Three.js chunk size and lazy-loading boundaries are measured without reintroducing the nested-loading regression.
9. No live model/provider integration is called verified without a real successful staging request.
