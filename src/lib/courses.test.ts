import { describe, expect, it } from "vitest";
import { loadCourses } from "./courses.server";
import {
  findCourse,
  listCourses,
  MIN_SCORE_GUIDE,
  splitAvailableSubjects,
  subjectDisplayName,
  validateCourseEntry,
  validateCoursesFile,
  type CourseEntry,
} from "./courses";

function makeEntry(overrides: Partial<CourseEntry> = {}): CourseEntry {
  return {
    course: "Medicine and Surgery",
    jambSubjects: ["english", "biology", "chemistry", "physics"],
    olevel: ["English Language", "Mathematics", "Biology", "Chemistry", "Physics"],
    minScore: 180,
    minScoreYear: 2026,
    minScoreBasis: 65,
    ...overrides,
  };
}

describe("validateCourseEntry", () => {
  it("accepts a well-formed entry, with optional fields missing", () => {
    expect(() => validateCourseEntry(makeEntry(), "x")).not.toThrow();
    const { variants: _v, note: _n, ...minimal } = makeEntry();
    void _v;
    void _n;
    expect(() => validateCourseEntry(minimal, "x")).not.toThrow();
  });

  it("rejects a missing course, a bad combination and a bad score", () => {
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
    expect(() => validateCourseEntry({ ...makeEntry(), minScore: 99 }, "x")).toThrow("minScore");
    expect(() => validateCourseEntry({ ...makeEntry(), minScore: 401 }, "x")).toThrow("minScore");
    expect(() => validateCourseEntry({ ...makeEntry(), minScoreBasis: -1 }, "x")).toThrow("minScoreBasis");
  });

  it("rejects duplicate course names in a file", () => {
    expect(() =>
      validateCoursesFile([makeEntry(), makeEntry({ minScore: 200 })]),
    ).toThrow("duplicate course");
  });
});

describe("lookups", () => {
  const courses = [
    makeEntry(),
    makeEntry({
      course: "Law",
      jambSubjects: ["english", "literature", "government", "economics"],
      olevel: ["English Language", "Literature in English", "Mathematics"],
      minScore: 160,
      minScoreBasis: 107,
    }),
    makeEntry({
      course: "Political Science",
      jambSubjects: ["english", "government", "economics", "commerce"],
      olevel: ["English Language", "Mathematics", "Government", "Economics", "Commerce"],
      minScore: 160,
      minScoreBasis: 129,
      variants: [{ jambSubjects: ["english", "government", "economics", "literature"], listings: 56 }],
    }),
  ];

  it("lists courses and finds one by name, case-insensitively", () => {
    expect(listCourses(courses)).toEqual(["Medicine and Surgery", "Law", "Political Science"]);
    expect(findCourse(courses, "Law")?.minScore).toBe(160);
    expect(findCourse(courses, "law")?.course).toBe("Law");
    expect(findCourse(courses, "Dentistry")).toBeUndefined();
  });

  it("splits a combination into available and not-yet-available subjects", () => {
    const split = splitAvailableSubjects(["english", "government", "economics", "commerce"]);
    expect(split.available).toEqual(["english", "government", "economics"]);
    expect(split.unavailable).toEqual(["commerce"]);
  });

  it("names banked and unbanked subjects, and falls back for unknown slugs", () => {
    expect(subjectDisplayName("physics")).toBe("Physics");
    expect(subjectDisplayName("commerce")).toBe("Commerce");
    expect(subjectDisplayName("crs")).toBe("Christian Religious Studies");
    expect(subjectDisplayName("agricultural-science")).toBe("Agricultural Science");
    expect(subjectDisplayName("some-new-subject")).toBe("Some New Subject");
  });

  it("labels the score as a general guide, never an official cut-off", () => {
    expect(MIN_SCORE_GUIDE).toContain("General guide");
    expect(MIN_SCORE_GUIDE).toContain("not an official departmental cut-off");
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
      expect(c.minScore).toBeGreaterThanOrEqual(100);
      expect(c.minScore).toBeLessThanOrEqual(400);
      expect([2025, 2026]).toContain(c.minScoreYear);
      expect(c.minScoreBasis).toBeGreaterThanOrEqual(0);
      expect(c.olevel.length).toBeGreaterThan(0);
    }
  });

  it("spot-checks the big courses against the derivation", async () => {
    const courses = await loadCourses();
    const med = findCourse(courses, "Medicine and Surgery");
    expect(med?.minScore).toBe(180);
    expect(med?.minScoreBasis).toBe(65);
    expect(med?.jambSubjects).toEqual(["english", "biology", "chemistry", "physics"]);
    expect(findCourse(courses, "Law")?.minScore).toBe(160);
    expect(findCourse(courses, "Nursing Science")?.minScore).toBe(170);
    // Political Science: the standard combination uses Commerce, with
    // Literature as the recorded alternative at other universities.
    const pol = findCourse(courses, "Political Science");
    expect(pol?.jambSubjects).toEqual(["english", "government", "economics", "commerce"]);
    expect(pol?.variants?.[0].jambSubjects).toEqual([
      "english",
      "government",
      "economics",
      "literature",
    ]);
    expect(pol?.note).toContain("Literature instead of Commerce");
  });

  it("courses with no published cut-off fall back to the national minimum, plainly", async () => {
    const courses = await loadCourses();
    const fallbacks = courses.filter((c) => c.minScoreBasis === 0);
    expect(fallbacks).toHaveLength(17);
    expect(fallbacks.map((c) => c.course).sort()).toEqual([
      "Agricultural Economics and Farm Management",
      "Environmental Health Science",
      "Film Production",
      "Geophysics",
      "Health Education",
      "Igbo",
      "Journalism",
      "Logistics and Transport Management",
      "Management Technology",
      "Maritime Management",
      "Material and Metallurgical Engineering",
      "Molecular Biology",
      "Plant Science",
      "Science Education",
      "Sports Science",
      "Water Resources Engineering",
      "Water Resources Management",
    ]);
    for (const c of fallbacks) {
      expect(c.minScore).toBe(150);
      expect(c.note).toContain("No published cut-off found for this course");
      expect(c.note).toContain("national minimum for universities (150)");
    }
  });

  it("264 courses have a researched general score from published cut-offs", async () => {
    const courses = await loadCourses();
    expect(courses.filter((c) => c.minScoreBasis > 0)).toHaveLength(264);
  });
});
