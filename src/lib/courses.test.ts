import { describe, expect, it } from "vitest";
import { loadCourses } from "./courses.server";
import {
  findCourse,
  listCourses,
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
      jambSubjects: ["english", "government", "economics", "commerce"],
      olevel: ["English Language", "Mathematics", "Government", "Economics", "Commerce"],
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
      // O-level subjects, and optionally its variants.
      expect(Object.keys(c).filter((k) => k !== "variants").sort()).toEqual([
        "course",
        "jambSubjects",
        "olevel",
      ]);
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
  });

  it("24 courses record genuinely different subject combinations", async () => {
    const courses = await loadCourses();
    expect(courses.filter((c) => c.variants && c.variants.length > 0)).toHaveLength(24);
  });
});
