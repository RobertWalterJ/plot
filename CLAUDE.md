# Plot: project instructions

## What this is
A site and subdivision layout tool. Read SPEC.md before any work. This is a public repository: see Privacy below. Follow the phase plan in SPEC.md section 14; do not jump ahead.

## Non-negotiables
- Generators are pure functions. No UI imports in /generators, /rules, /geometry.
- No numeric literals for planning standards in code. Every standard comes from a ruleset file with a citation.
- All geometry in metres in a projected CRS. Round only at display/label time.
- Every violation includes ruleId, citation, required, provided, delta, geometryRef.
- Geometry changes need tests, including property-based tests for partitioning (no gaps, no overlaps beyond 1e-6 m²).

## Privacy (public repository)
- No client data, ever. Fixtures are synthetic or from open data with a compatible licence (e.g. City of Toronto open data), and each fixture notes its source.
- Other than the creator credit, no personal names, email addresses, local file paths, firm names or client project names in code, comments, fixtures, docs or commit messages.
- Saved projects (`*.plot.json`), surveys and exports stay out of git; .gitignore covers them.
- No API keys or tokens in the repo; use environment variables and keep `.env` ignored.

## Workflow
- Before asking the maintainer a question, read SPEC.md 27.I (settled) and 27.G (open). Do not ask again what is settled. When the maintainer answers something new, add it to 27.I in the same change.
- Before writing a generator, write its tests against a fixture in /fixtures.
- Keep each PR to one capability. Update SPEC.md if a design decision changes.
- When a by-law value is uncertain, add it to /rulesets/OPEN_QUESTIONS.md for maintainer review; do not guess.

## Commands
- npm test (Vitest), npm run lint (type check), npm run validate:rulesets, npm run check:notice (every runtime dependency credited in NOTICE)
- npm run query -- <ruleset.json> <rule id> [name=value ...]
- Later phases add npm run dev and npm run test:e2e
