import Link from "next/link";

export interface WaecPickerSubject {
  slug: string;
  name: string;
}

/**
 * WAEC subject picker: pick a subject first, and its years
 * open on their own page (/waec/<subject>), just like the
 * Timed/Untimed choice opens on the paper page. Subjects
 * arrive already ordered (English first) from the server page.
 */
export default function WaecPicker({ subjects }: { subjects: WaecPickerSubject[] }) {
  return (
    <div>
      <p className="text-sm font-bold text-tg-blue-deep">1. Pick a subject</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {subjects.map((subject) => (
          <Link
            key={subject.slug}
            href={`/waec/${subject.slug}`}
            className="card text-left font-bold text-tg-blue-deep"
          >
            {subject.name}
          </Link>
        ))}
      </div>
    </div>
  );
}
