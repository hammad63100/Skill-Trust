import { notFound } from "next/navigation";

export default async function VerificationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^0x[0-9a-f]{64}$/.test(id)) notFound();
  return (
    <main className="workspace">
      <section className="workspace-card">
        <h1>Credential verification</h1>
        <p>Credential ID</p>
        <p className="review-card">
          <code>{id}</code>
        </p>
        <p>Public verification is scheduled for the next phase.</p>
      </section>
    </main>
  );
}
