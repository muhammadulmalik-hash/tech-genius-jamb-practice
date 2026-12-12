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
      <p className="text-base font-black tracking-tight text-tg-ink">1. Pick a subject</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 sm:gap-4">
        {subjects.map((subject) => (
          <Link
            key={subject.slug}
            href={`/waec/${subject.slug}`}
            className="card flex min-h-16 items-center justify-between gap-3 text-left text-base font-black tracking-tight text-tg-ink transition hover:-translate-y-0.5 hover:border-sky-200 active:scale-[0.99]"
          >
            <span>{subject.name}</span>
            <span aria-hidden="true" className="text-tg-blue">→</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
