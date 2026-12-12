import type { Metadata } from "next";
import JoinCentreForm from "@/components/JoinCentreForm";
import { requireUser } from "@/lib/gating";

export const metadata: Metadata = {
  title: "Join Your Centre | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default async function JoinCentrePage() {
  await requireUser("/centre/join");
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Join your centre</h1>
      </div>
      <JoinCentreForm />
    </div>
  );
}
