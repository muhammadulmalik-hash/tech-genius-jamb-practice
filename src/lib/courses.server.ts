/**
 * Loading the course table — SERVER ONLY. Never import this module
 * from a browser page: it reads files from disk.
 *
 * Reads data/courses.json (see ./courses.ts for the schema). Returns
 * an empty list (not an error) when no data is there yet — the flow
 * then offers manual subject picking.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { validateCoursesFile, type CourseEntry } from "./courses";

const COURSES_FILE = path.join(process.cwd(), "data", "courses.json");

let cached: CourseEntry[] | null = null;

export async function loadCourses(): Promise<CourseEntry[]> {
  if (cached) return cached;
  try {
    const raw = await readFile(COURSES_FILE, "utf-8");
    cached = validateCoursesFile(JSON.parse(raw));
  } catch {
    // No data yet — the flow offers manual subject picking.
    cached = [];
  }
  return cached;
}
