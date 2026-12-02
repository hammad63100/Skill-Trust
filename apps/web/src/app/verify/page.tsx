import { VerificationSearch } from "../../features/verification/public-check";

export default function VerifyPage() {
  return (
    <main className="workspace">
      <section className="workspace-card">
        <h1>Verify a credential</h1>
        <p>
          Enter the ID, paste the verification URL, or scan the certificate’s QR
          code with your camera.
        </p>
        <VerificationSearch />
      </section>
    </main>
  );
}
