import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Page not found</h1>
      </div>
      <div className="card mt-6">
        <p className="text-sm leading-relaxed text-slate-600">
          This page does not exist. Head back home to keep practising.
        </p>
        <Link href="/" className="btn btn-primary mt-4">
          Go home
        </Link>
      </div>
    </div>
  );
}
