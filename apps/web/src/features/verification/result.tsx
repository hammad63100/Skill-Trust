export type Verification = {
  credentialId: string;
  checkedAt: string;
  status: "VALID" | "REVOKED" | "EXPIRED" | "INVALID" | "NOT_FOUND" | "PENDING";
  network: string;
  chainId: number;
  title?: string;
  institution?: string;
  issuedAt?: string;
  expiresAt?: string | null;
  institutionActive?: boolean;
  transactionHash?: string;
};

export const fieldLabels: Record<string, string> = {
  recipientName: "Recipient name",
  skills: "Skills",
  gradeOrScore: "Grade or score",
  assessment: "Assessment",
};
const labels = {
  VALID: "Valid",
  REVOKED: "Revoked",
  EXPIRED: "Expired",
  INVALID: "Integrity check failed",
  NOT_FOUND: "Credential not found",
  PENDING: "Confirmation pending",
};
const messages = {
  VALID: "The credential matches the confirmed registry record.",
  REVOKED:
    "The issuing institution or an authorized reviewer revoked this credential.",
  EXPIRED: "The credential has passed its expiry date.",
  INVALID:
    "Skill Trust could not match this credential to its confirmed issuance evidence.",
  NOT_FOUND: "Check the ID or scan the QR code on the original certificate.",
  PENDING:
    "Check again after the blockchain transaction has enough confirmations.",
};

export function credentialFrom(value: string) {
  const input = value.trim();
  if (/^0x[0-9a-f]{64}$/i.test(input)) return input.toLowerCase();
  try {
    const url = new URL(input);
    if (url.protocol === "https:" || url.protocol === "http:") {
      return /^\/verify\/(0x[0-9a-f]{64})\/?$/i
        .exec(url.pathname)?.[1]
        .toLowerCase();
    }
  } catch {
    return undefined;
  }
}

export function shareTokenFrom(value: string) {
  const input = value.trim();
  if (/^[A-Za-z0-9_-]{43}$/.test(input)) return input;
  try {
    const url = new URL(input);
    if (url.protocol === "https:" || url.protocol === "http:") {
      const token = new URLSearchParams(url.hash.slice(1)).get("token");
      if (
        url.pathname === "/share" &&
        token &&
        /^[A-Za-z0-9_-]{43}$/.test(token)
      )
        return token;
    }
  } catch {
    return undefined;
  }
}

export function VerificationResult({
  result,
  details,
}: {
  result: Verification;
  details?: Record<string, string | string[] | null>;
}) {
  const fields = Object.entries(details ?? {}).filter(
    ([field, value]) => fieldLabels[field] && value != null,
  );
  return (
    <section
      className="workspace-card verification-result"
      aria-label="Verification result"
    >
      <p className="verification-status" data-result={result.status}>
        {labels[result.status]}
      </p>
      <p>{messages[result.status]}</p>
      {result.institutionActive === false && (
        <p>
          The institution is currently suspended. This check uses evidence
          recorded at issuance.
        </p>
      )}
      <dl>
        {result.title && (
          <>
            <dt>Credential</dt>
            <dd>{result.title}</dd>
          </>
        )}
        {result.institution && (
          <>
            <dt>Institution</dt>
            <dd>{result.institution}</dd>
          </>
        )}
        {result.issuedAt && (
          <>
            <dt>Issued</dt>
            <dd>{result.issuedAt.slice(0, 10)}</dd>
          </>
        )}
        {result.expiresAt && (
          <>
            <dt>Expiry (UTC)</dt>
            <dd>{result.expiresAt}</dd>
          </>
        )}
        <dt>Credential ID</dt>
        <dd>
          <code>{result.credentialId}</code>
        </dd>
        <dt>Network</dt>
        <dd>
          {result.network === "sepolia" ? "Sepolia" : "Local development"} (
          {result.chainId})
        </dd>
        {result.transactionHash && (
          <>
            <dt>Issuance transaction</dt>
            <dd>
              <code>{result.transactionHash}</code>
            </dd>
          </>
        )}
        <dt>Checked at (UTC)</dt>
        <dd>
          <time dateTime={result.checkedAt}>{result.checkedAt}</time>
        </dd>
      </dl>
      {fields.length > 0 && (
        <>
          <h3>Details shared by the credential holder</h3>
          <dl>
            {fields.map(([field, value]) => (
              <div key={field}>
                <dt>{fieldLabels[field]}</dt>
                <dd>{Array.isArray(value) ? value.join(", ") : value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}
