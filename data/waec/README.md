# WAEC / GCE bank

One JSON file per paper: `waec-<subject-slug>-<year>-objective.json`.
One paper per subject per year — WAEC and GCE in one, exactly as
the sources serve them. No diet split anywhere.

## Format

See `src/lib/waec.ts` for the loader and its validation. The
collected format, as in `waec-mathematics-2024-objective.json`:

- Paper metadata: `paper`, `subject`, `subjectSlug`, `year`,
  `type` ("objective"), `totalQuestions`, `optionsObserved`,
  `source`, plus collection notes.
- `questions`: one entry per question, `number` 1..N, `topic`,
  `stem`, `options` keyed by letter (A–D, or A–E when the paper
  has five), `correct` (the letter), `solution` (the worked
  answer, shown in the review).
- Quality flags: a question with a `flag` or `stemIncomplete`
  is EXCLUDED from the usable bank and logged on load — never
  silently fixed, never served. Fix the paper file, not the
  loader, when a cross-check settles a question.

## Adopted papers (Myschool)

A paper adopted from Myschool differs from a StudentFirst
paper, and the loader handles it — no code change needed:

- No `topic` on any question: nothing groups or filters by
  topic; the room shows just the question number.
- No `solution` on most questions (a few carry solutions
  written during fixing): the review shows the correct answer
  with no solution panel — never a blank one.
- Lowercase option keys (`"a"`–`"d"`, answer `"b"`): the
  loader normalises them to upper case.
- A question with a `flag` is excluded from the served set by
  the loader, as always.

## Diagrams

A question's `image` must be a public path starting with `/`,
pointing at a file under `public/images/waec/<subject-slug>/<year>/`.
Copy the figure there when the paper lands and set the `image`
field to that path. A figure that still points at a collection
working directory fails the load.

## Landing a new paper

1. Drop the paper JSON here, named
   `waec-<subject-slug>-<year>-objective.json`.
2. Copy its figures into `public/images/waec/<slug>/<year>/`
   and make sure every `image` field points at them.
3. Run the WAEC tests (`vitest run src/lib/waec.test.ts`) —
   the loader validates the paper, and a bad paper fails loudly
   instead of reaching a student.
4. No code change is needed: the picker lists whatever is on
   disk, and a subject or year with no file simply does not appear.
