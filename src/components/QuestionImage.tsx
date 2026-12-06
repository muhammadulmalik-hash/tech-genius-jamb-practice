/**
 * The diagram, map or notation for one question, when the bank has
 * one — and nothing at all when it doesn't. A question without an
 * image renders exactly as it did before this component existed:
 * no <img>, no container, no empty box, nothing image-related.
 * That is the rule the user set, and QuestionImage.test.tsx locks
 * it in.
 *
 * Images are served straight from their source URL for now (e.g. a
 * myschool storage URL) — they are not downloaded or hosted by the
 * app. A plain <img> is used on purpose: the URL is an arbitrary
 * source host, not one next/image can be configured for without a
 * wildcard remote pattern.
 */
export default function QuestionImage({ image }: { image?: string }) {
  if (!image) return null;
  return (
    <div className="mt-3">
      <img
        src={image}
        alt="Diagram for this question"
        loading="lazy"
        className="max-w-full rounded-lg border border-slate-200"
      />
    </div>
  );
}
