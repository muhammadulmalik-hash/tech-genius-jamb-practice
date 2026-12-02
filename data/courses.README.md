# The course table — `data/courses.json`

One row per JAMB course, for the course-only flow: the student picks
their aspiring course and the JAMB subjects are auto-selected from
this table, together with the compulsory O-level subjects for the
course.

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
  "variants": [{"jambSubjects": ["english", "biology", "chemistry", "mathematics"], "listings": 12}]
}
```

- `jambSubjects` — the MOST COMMON combination for the course
  (exact order of the most common listing). English is always first.
- `olevel` — the most common compulsory O-level list for the course.
- `variants` — genuinely different subject combinations some
  universities use for the same course (pure reorderings excluded),
  with their counts. Only present when they exist.

## Coverage (as derived, 2026-12-02)

- 281 courses total.
- 24 courses have genuinely different subject combinations at some
  universities; the alternatives are recorded in `variants`.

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
