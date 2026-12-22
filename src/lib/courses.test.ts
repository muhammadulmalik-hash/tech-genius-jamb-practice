import { describe, expect, it } from "vitest";
import { loadCourses } from "./courses.server";
import {
  courseSubjectSlots,
  findCourse,
  hasQuestionBank,
  listCourses,
  splitAvailableSubjects,
  suggestCourses,
  subjectDisplayName,
  validateChosenSubjects,
  validateCourseEntry,
  validateCoursesFile,
  type CourseEntry,
} from "./courses";

function makeEntry(overrides: Partial<CourseEntry> = {}): CourseEntry {
  return {
    course: "Medicine and Surgery",
    jambSubjects: ["english", "biology", "chemistry", "physics"],
    olevel: ["English Language", "Mathematics", "Biology", "Chemistry", "Physics"],
    ...overrides,
  };
}

describe("validateCourseEntry", () => {
  it("accepts a well-formed entry, with optional fields missing", () => {
    expect(() => validateCourseEntry(makeEntry(), "x")).not.toThrow();
    const { variants: _v, ...minimal } = makeEntry();
    void _v;
    expect(() => validateCourseEntry(minimal, "x")).not.toThrow();
  });

  it("rejects a missing course and a bad combination", () => {
    expect(() => validateCourseEntry({ ...makeEntry(), course: "" }, "x")).toThrow("course");
    expect(() => validateCourseEntry({ ...makeEntry(), jambSubjects: ["english", "biology"] }, "x")).toThrow(
      "jambSubjects",
    );
    expect(
      () => validateCourseEntry({ ...makeEntry(), jambSubjects: ["biology", "chemistry", "physics", "english"] }, "x"),
    ).toThrow("jambSubjects");
    expect(
      () => validateCourseEntry({ ...makeEntry(), jambSubjects: ["english", "biology", "biology", "physics"] }, "x"),
    ).toThrow("jambSubjects");
  });

  it("rejects duplicate course names in a file", () => {
    expect(() => validateCoursesFile([makeEntry(), makeEntry()])).toThrow("duplicate course");
  });
});

describe("lookups", () => {
  const courses = [
    makeEntry(),
    makeEntry({
      course: "Law",
      jambSubjects: ["english", "literature", "government", "economics"],
      olevel: ["English Language", "Literature in English", "Mathematics"],
    }),
    makeEntry({
      course: "Political Science",
      jambSubjects: ["english", "government", "economics", "geography"],
      olevel: ["English Language", "Mathematics", "Government", "Economics", "Commerce"],
      alternatives: { geography: ["literature"] },
      variants: [{ jambSubjects: ["english", "government", "economics", "literature"], listings: 56 }],
    }),
  ];

  it("lists courses and finds one by name, case-insensitively", () => {
    expect(listCourses(courses)).toEqual(["Medicine and Surgery", "Law", "Political Science"]);
    expect(findCourse(courses, "Law")?.jambSubjects).toEqual([
      "english",
      "literature",
      "government",
      "economics",
    ]);
    expect(findCourse(courses, "law")?.course).toBe("Law");
    expect(findCourse(courses, "Dentistry")).toBeUndefined();
  });

  it("splits a combination into available and not-yet-available subjects", () => {
    const split = splitAvailableSubjects(["english", "government", "economics", "german"]);
    expect(split.available).toEqual(["english", "government", "economics"]);
    expect(split.unavailable).toEqual(["german"]);
  });

  it("names banked and unbanked subjects, and falls back for unknown slugs", () => {
    expect(subjectDisplayName("physics")).toBe("Physics");
    expect(subjectDisplayName("commerce")).toBe("Commerce");
    expect(subjectDisplayName("crs")).toBe("Christian Religious Studies");
    expect(subjectDisplayName("agricultural-science")).toBe("Agricultural Science");
    expect(subjectDisplayName("some-new-subject")).toBe("Some New Subject");
  });
});

describe("the real course table", () => {
  it("loads data/courses.json: 281 university courses, all well-formed", async () => {
    const courses = await loadCourses();
    expect(courses).toHaveLength(281);
    expect(new Set(courses.map((c) => c.course)).size).toBe(281);
    for (const c of courses) {
      expect(c.jambSubjects).toHaveLength(4);
      expect(c.jambSubjects[0]).toBe("english");
      expect(new Set(c.jambSubjects).size).toBe(4);
      expect(c.olevel.length).toBeGreaterThan(0);
      // Each entry carries only the course, its combination, its
      // O-level subjects, and optionally its alternatives and variants.
      expect(
        Object.keys(c).filter((k) => k !== "variants" && k !== "alternatives").sort(),
      ).toEqual(["course", "jambSubjects", "olevel"]);
    }
  });

  it("spot-checks the big courses against the derivation", async () => {
    const courses = await loadCourses();
    const med = findCourse(courses, "Medicine and Surgery");
    expect(med?.jambSubjects).toEqual(["english", "biology", "chemistry", "physics"]);
    expect(findCourse(courses, "Law")?.jambSubjects).toEqual([
      "english",
      "literature",
      "government",
      "economics",
    ]);
    expect(findCourse(courses, "Nursing Science")?.jambSubjects).toEqual([
      "english",
      "biology",
      "chemistry",
      "physics",
    ]);
    // Political Science: the standard combination uses Geography,
    // with Literature as the recorded alternative at other
    // universities.
    const pol = findCourse(courses, "Political Science");
    expect(pol?.jambSubjects).toEqual(["english", "government", "economics", "geography"]);
    expect(pol?.alternatives).toEqual({ geography: ["literature", "history"] });
    expect(pol?.variants?.[0].jambSubjects).toEqual([
      "english",
      "government",
      "economics",
      "literature",
    ]);
  });

  it("every course combination uses only banked subjects or the known non-JAMB entries", async () => {
    const courses = await loadCourses();
    // German, Portuguese and Sociology are not JAMB subjects — they
    // sit in three courses' combinations as the brochure records
    // them, and the app shows them as not yet available.
    const knownUnbanked = new Set(["german", "portuguese", "sociology"]);
    for (const c of courses) {
      for (const slug of c.jambSubjects) {
        expect(hasQuestionBank(slug) || knownUnbanked.has(slug)).toBe(true);
      }
      for (const alts of Object.values(c.alternatives ?? {})) {
        for (const alt of alts) {
          expect(hasQuestionBank(alt)).toBe(true);
        }
      }
    }
  });

  it("Accounting defaults to Principles of Accounts, with Commerce an accepted alternative", async () => {
    const courses = await loadCourses();
    for (const name of ["Accountancy", "Accounting"]) {
      const entry = findCourse(courses, name);
      expect(entry?.jambSubjects).toEqual([
        "english",
        "mathematics",
        "economics",
        "principles-of-accounts",
      ]);
      expect(entry?.alternatives).toEqual({
        "principles-of-accounts": ["government", "geography", "commerce"],
      });
      expect(entry?.olevel).toEqual([
        "English Language",
        "Mathematics",
        "Economics",
        "Principles of Accounts",
        "Government",
      ]);
    }
  });

  it("alternatives only ever list subjects with a question bank", async () => {
    const courses = await loadCourses();
    for (const c of courses) {
      for (const [slot, alts] of Object.entries(c.alternatives ?? {})) {
        expect(c.jambSubjects).toContain(slot);
        for (const alt of alts) {
          expect(hasQuestionBank(alt)).toBe(true);
          expect(c.jambSubjects).not.toContain(alt);
        }
      }
    }
    expect(courses.filter((c) => c.alternatives)).toHaveLength(47);
  });

  it("24 courses record genuinely different subject combinations", async () => {
    const courses = await loadCourses();
    expect(courses.filter((c) => c.variants && c.variants.length > 0)).toHaveLength(24);
  });
});

describe("subject slots and alternatives", () => {
  const accounting = makeEntry({
    course: "Accounting",
    jambSubjects: ["english", "mathematics", "economics", "principles-of-accounts"],
    olevel: ["English Language", "Mathematics", "Economics", "Principles of Accounts", "Government"],
    alternatives: { "principles-of-accounts": ["government", "geography"] },
  });

  it("shows the default plus its alternatives for a slot that has them", () => {
    const slots = courseSubjectSlots(accounting);
    expect(slots.map((s) => s.defaultSlug)).toEqual([
      "mathematics",
      "economics",
      "principles-of-accounts",
    ]);
    expect(slots[0].options).toEqual(["mathematics"]);
    expect(slots[0].hasChoice).toBe(false);
    expect(slots[2].options).toEqual(["principles-of-accounts", "government", "geography"]);
    expect(slots[2].hasChoice).toBe(true);
    expect(slots[2].free).toBe(false);
  });

  it("marks a slot with no banked option as free", () => {
    const slots = courseSubjectSlots(
      makeEntry({
        course: "German",
        jambSubjects: ["english", "chemistry", "biology", "german"],
        olevel: ["English Language", "Mathematics", "Chemistry", "Biology"],
      }),
    );
    expect(slots[2]).toEqual({
      defaultSlug: "german",
      options: [],
      hasChoice: false,
      free: true,
    });
  });

  it("accepts the default combination and choosing an alternative", () => {
    expect(
      validateChosenSubjects(accounting, [
        "english",
        "mathematics",
        "economics",
        "principles-of-accounts",
      ]),
    ).toBeNull();
    expect(
      validateChosenSubjects(accounting, ["english", "mathematics", "economics", "government"]),
    ).toBeNull();
    expect(
      validateChosenSubjects(accounting, ["english", "mathematics", "economics", "geography"]),
    ).toBeNull();
  });

  it("rejects a choice that is not a listed alternative for the slot", () => {
    // Commerce is banked, but this fixture does not list it as an alternative.
    expect(
      validateChosenSubjects(accounting, ["english", "mathematics", "economics", "commerce"]),
    ).toMatch(/available to practise|JAMB-accepted/);
    // Literature is banked, but it is not an alternative for the
    // Principles of Accounts slot.
    expect(
      validateChosenSubjects(accounting, ["english", "mathematics", "economics", "literature"]),
    ).toMatch(/JAMB-accepted/);
    // A subject already used by another slot cannot fill this one.
    expect(
      validateChosenSubjects(accounting, ["english", "mathematics", "economics", "mathematics"]),
    ).toMatch(/different/);
  });

  it("rejects a missing English and a wrong count", () => {
    expect(
      validateChosenSubjects(accounting, ["mathematics", "economics", "principles-of-accounts"]),
    ).toMatch(/English/);
    expect(
      validateChosenSubjects(accounting, ["english", "mathematics", "economics"]),
    ).toMatch(/3 other/);
  });

  it("lets a free slot take any banked subject", () => {
    const german = makeEntry({
      course: "German",
      jambSubjects: ["english", "chemistry", "biology", "german"],
      olevel: ["English Language", "Mathematics", "Chemistry", "Biology"],
    });
    expect(
      validateChosenSubjects(german, ["english", "chemistry", "biology", "mathematics"]),
    ).toBeNull();
    expect(
      validateChosenSubjects(german, ["english", "chemistry", "biology", "physics"]),
    ).toBeNull();
  });

  it("accepts choosing a listed alternative for a banked slot", () => {
    const agriculture = makeEntry({
      course: "Agriculture",
      jambSubjects: ["english", "chemistry", "biology", "agricultural-science"],
      olevel: ["English Language", "Mathematics", "Chemistry", "Biology"],
      alternatives: { "agricultural-science": ["mathematics"] },
    });
    expect(
      validateChosenSubjects(agriculture, ["english", "chemistry", "biology", "mathematics"]),
    ).toBeNull();
    expect(
      validateChosenSubjects(agriculture, ["english", "chemistry", "biology", "physics"]),
    ).toMatch(/JAMB-accepted/);
  });

  it("accepts any 3 banked subjects when the course is not in the table", () => {
    expect(
      validateChosenSubjects(undefined, ["english", "mathematics", "geography", "statistics"]),
    ).toBeNull();
    expect(
      validateChosenSubjects(undefined, ["english", "mathematics", "geography", "german"]),
    ).toMatch(/available to practise/);
  });

  it("rejects alternatives that are unbanked or already in the combination", () => {
    expect(() =>
      validateCourseEntry(
        makeEntry({ alternatives: { mathematics: ["german"] } }),
        "x",
      ),
    ).toThrow("alternatives");
    expect(() =>
      validateCourseEntry(
        makeEntry({ alternatives: { mathematics: ["economics"] } }),
        "x",
      ),
    ).toThrow("alternatives");
    expect(() =>
      validateCourseEntry(makeEntry({ alternatives: { english: ["geography"] } }), "x"),
    ).toThrow("alternatives");
  });
});

describe("suggestCourses", () => {
  const table = [
    "Medicine and Surgery",
    "Medical Laboratory Science",
    "Nursing Science",
    "Computer Science",
    "Science Laboratory Technology",
    "Law",
  ].map((course) => makeEntry({ course }));

  it("suggests nothing for an empty query or an exact listed course", () => {
    expect(suggestCourses(table, "")).toEqual([]);
    expect(suggestCourses(table, "   ")).toEqual([]);
    expect(suggestCourses(table, "law")).toEqual([]);
    expect(suggestCourses(table, "Medicine and Surgery")).toEqual([]);
  });

  it("ranks starts-with first, then word-starts, then contains", () => {
    const names = suggestCourses(table, "sci").map((c) => c.course);
    expect(names).toEqual([
      "Science Laboratory Technology",
      "Computer Science",
      "Medical Laboratory Science",
      "Nursing Science",
    ]);
    expect(suggestCourses(table, "MED").map((c) => c.course)).toEqual([
      "Medical Laboratory Science",
      "Medicine and Surgery",
    ]);
    expect(suggestCourses(table, "ursing").map((c) => c.course)).toEqual(["Nursing Science"]);
  });

  it("returns nothing when no course matches, and respects the limit", () => {
    expect(suggestCourses(table, "astrophysics")).toEqual([]);
    expect(suggestCourses(table, "s", 2)).toHaveLength(2);
  });
});

describe("course combination audit (2026-12-22)", () => {
  it("Business Administration captures Commerce as a relevant subject", async () => {
    const courses = await loadCourses();
    const entry = findCourse(courses, "Business Administration");
    expect(entry?.jambSubjects).toEqual([
      "english",
      "mathematics",
      "economics",
      "government",
    ]);
    const offered = courseSubjectSlots(entry!).flatMap((slot) => slot.options);
    expect(offered).toContain("commerce");
    expect(
      validateChosenSubjects(entry, ["english", "mathematics", "economics", "commerce"]),
    ).toBeNull();
  });

  it("every course has a valid English + 3 set from the banked subjects", async () => {
    const courses = await loadCourses();
    expect(courses).toHaveLength(281);
    const knownUnbanked = new Set(["german", "portuguese", "sociology"]);
    for (const c of courses) {
      expect(c.jambSubjects).toHaveLength(4);
      expect(c.jambSubjects[0]).toBe("english");
      expect(new Set(c.jambSubjects).size).toBe(4);
      for (const slug of c.jambSubjects) {
        expect(hasQuestionBank(slug) || knownUnbanked.has(slug)).toBe(true);
      }
      for (const [slot, alts] of Object.entries(c.alternatives ?? {})) {
        expect(c.jambSubjects).toContain(slot);
        expect(slot).not.toBe("english");
        expect(new Set(alts).size).toBe(alts.length);
        for (const alt of alts) {
          expect(hasQuestionBank(alt)).toBe(true);
          expect(c.jambSubjects).not.toContain(alt);
        }
      }
      // The standard combination itself always validates when
      // every subject in it has a question bank.
      if (c.jambSubjects.every((slug) => hasQuestionBank(slug))) {
        expect(validateChosenSubjects(c, [...c.jambSubjects])).toBeNull();
      }
    }
  });

  it("manual selection without a course is unchanged: any 3 banked subjects", () => {
    expect(
      validateChosenSubjects(undefined, ["english", "commerce", "history", "crs"]),
    ).toBeNull();
    expect(
      validateChosenSubjects(undefined, ["english", "commerce", "history"]),
    ).toMatch(/3 other/);
    expect(
      validateChosenSubjects(undefined, ["commerce", "history", "crs", "geography"]),
    ).toMatch(/English/);
  });
});
