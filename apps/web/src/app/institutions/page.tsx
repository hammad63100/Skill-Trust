import type { Metadata } from "next";
import { InstitutionDirectory } from "../../features/institutions/directory";

export const metadata: Metadata = { title: "Institutions | Skill Trust" };

export default function InstitutionsPage() {
  return (
    <main className="workspace">
      <div className="workspace-heading">
        <div>
          <h1>Institution directory</h1>
          <p>
            Browse institutions that have passed Skill Trust’s administrative
            review.
          </p>
        </div>
      </div>
      <InstitutionDirectory />
    </main>
  );
}
