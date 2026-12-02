import { serializeJsonLd } from "@/lib/seo";

/** Renders a JSON-LD script tag. `data` must be a plain JSON-safe object. */
export default function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
