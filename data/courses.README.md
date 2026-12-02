# The course table — `data/courses.json`

One row per JAMB course, for the course-only flow: the student picks
their aspiring course, the JAMB subjects are auto-selected from this
table, and the student is shown the minimum score to beat for it.

## Scope

**281 courses** — the complete union of courses offered across all
Nigerian universities (federal, state and private), derived from the
archived university files in `research/requirements-archive/` (7,308
entries across 317 universities). Polytechnics and colleges of
education are NOT in this list.

## Entry schema

```json
{
  "course": "Medicine and Surgery",
  "jambSubjects": ["english", "biology", "chemistry", "physics"],
  "olevel": ["English Language", "Mathematics", "Biology", "Chemistry", "Physics"],
  "minScore": 180,
  "minScoreYear": 2026,
  "minScoreBasis": 65,
  "variants": [{"jambSubjects": ["english", "biology", "chemistry", "mathematics"], "listings": 12}],
  "note": "Some institutions ask for Mathematics instead of Physics in this combination (12 of 93 listings)."
}
```

- `jambSubjects` — the MOST COMMON combination for the course
  (exact order of the most common listing). English is always first.
- `olevel` — the most common compulsory O-level list for the course.
- `minScore` — the minimum score to beat (out of 400). A GENERAL
  guide, never an official departmental cut-off.
- `minScoreYear` — the admission year the score is drawn from.
- `minScoreBasis` — how many published cut-offs the score is drawn
  from. 0 means no published cut-off was found anywhere for the
  course and the figure is the national minimum itself.
- `variants` — genuinely different subject combinations some
  universities use for the same course (pure reorderings excluded),
  with their counts. Only present when they exist.
- `note` — plainly-worded caveats, only when needed: a thin basis
  (fewer than 5 published cut-offs), a fallback to the national
  minimum, or the largest variant.

## The score rule

`minScore` is the 75th percentile (nearest-rank) of the PUBLISHED
cut-off marks for the course across universities, rounded UP to the
nearest 10 and floored at 150 — the JAMB national minimum for
universities (2026, set at the 11 May 2026 policy meeting).

Why the 75th percentile and not the most common figure: the most
common published cut-off is 150 (the national minimum) for nearly
every course, which says nothing about what a course actually
demands. The 75th percentile reflects what universities generally
require for that course — three in four universities that published
a cut-off for the course set it at or below this figure.

The site always labels the score as a general guide, with its
admission year, and never as an official departmental cut-off.

## Coverage (as derived, 2026-12-02)

- 281 courses total.
- 264 have a researched general score (`minScoreBasis` > 0).
- 17 have NO published cut-off anywhere — Management Technology,
  Health Education, Geophysics, Molecular Biology, Igbo, Agricultural
  Economics and Farm Management, Plant Science, Water Resources
  Management, Environmental Health Science, Material and
  Metallurgical Engineering, Science Education, Water Resources
  Engineering, Logistics and Transport Management, Maritime
  Management, Sports Science, Journalism, Film Production. For
  these the table shows the national minimum (150) and says so
  plainly — never a guessed number.
- 24 courses have genuinely different subject combinations at some
  universities; the alternatives are recorded in `variants`.
- 155 courses rest on fewer than 5 published cut-offs; their `note`
  says to treat the target as a rough guide.

## Regenerating / yearly update

```bash
python3 scripts/derive-courses.py
```

The script reads ONLY the university files in
`research/requirements-archive/` (seed, federal A–L, federal M–Z,
state, private). A new admission year is a new archive file drop
plus a re-run — no code change. After regenerating, run
`pnpm test` (the suite asserts the table's invariants and spot
checks) and rebuild.
