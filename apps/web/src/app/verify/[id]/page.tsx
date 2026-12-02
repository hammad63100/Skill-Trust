import { notFound } from "next/navigation";
import Link from "next/link";
import { PublicCheck } from "../../../features/verification/public-check";

export default async function VerificationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^0x[0-9a-f]{64}$/i.test(id)) notFound();
  return (
    <main className="workspace">
      <h1>Credential verification</h1>
      <PublicCheck key={id} id={id.toLowerCase()} />
      <p>
        <Link href="/verify">Verify another credential</Link>
      </p>
    </main>
  );
}
