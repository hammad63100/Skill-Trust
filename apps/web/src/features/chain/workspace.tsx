"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, authorized, post } from "../auth/session";
import { credentialFrom } from "../verification/result";

type Wallet = {
  request: (options: {
    method: string;
    params?: unknown[];
  }) => Promise<unknown>;
};
type WalletStatus = {
  enabled: boolean;
  wallet: string | null;
  chainId: number | null;
};
type Transaction = { chainId: number; from: string; to: string; data: string };
type Intent = {
  confirmation?: { title: string; credentialId: string; reason: string };
  id: string;
  kind: string;
  state: string;
  transactionHash: string | null;
  credentialId: string | null;
  transaction: Transaction;
  preview?: {
    title: string;
    institution: string;
    recipient: string;
    commitment: string;
  };
};
type Action = {
  recordId: string;
  label: string;
  kind: string;
  state: string;
  reason?: string;
};
type Template = {
  id: string;
  title: string;
  version: number;
  institution: string;
  optionalFields: string[];
};
const actionNames: Record<string, string> = {
  REVOKE: "Revoke credential",
  REGISTER: "Register institution",
  SUSPEND: "Suspend institution",
  PERMISSIONS: "Set issuer permissions",
  SCHEMA: "Register template version",
  ISSUE: "Issue credential",
};
const revocationReasons: Record<string, string> = {
  ISSUED_IN_ERROR: "Issued in error",
  INCORRECT_DETAILS: "Incorrect details",
  REQUIREMENTS_NOT_MET: "Requirements not met",
  OTHER: "Other",
};
const statusNames: Record<string, string> = {
  READY: "Ready",
  CONFIRMED: "Confirmed",
  BLOCKED: "Waiting for setup",
  AWAITING_SIGNATURE: "Awaiting signature",
  SUBMITTED: "Submitted",
  CONFIRMING: "Confirming",
  UNRESOLVED: "Awaiting reconciliation",
  REVERTED: "Reverted",
};

function browserWallet(): Wallet {
  const provider = (window as Window & { ethereum?: Wallet }).ethereum;
  if (!provider)
    throw new Error("Connect an Ethereum wallet extension to continue.");
  return provider;
}

async function addressFor(wallet: Wallet, chainId: number) {
  const accounts = await wallet.request({ method: "eth_requestAccounts" });
  const chain = await wallet.request({ method: "eth_chainId" });
  if (typeof chain !== "string" || Number(chain) !== chainId) {
    throw new Error(
      `Switch your wallet to chain ${chainId} before continuing.`,
    );
  }
  if (!Array.isArray(accounts) || typeof accounts[0] !== "string")
    throw new Error("No wallet account is selected.");
  return accounts[0] as string;
}

function messageHex(message: string) {
  return (
    "0x" +
    Array.from(new TextEncoder().encode(message), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("")
  );
}

function failureText(failure: unknown) {
  if (
    failure &&
    typeof failure === "object" &&
    "code" in failure &&
    failure.code === 4001
  )
    return "The wallet request was declined.";
  return failure instanceof Error
    ? failure.message
    : "The wallet request could not be completed.";
}

async function fileDigest(file: File) {
  if (file.size > 10 * 1024 * 1024)
    throw new Error("Use a source file no larger than 10 MB.");
  return (
    "0x" +
    Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
      ),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("")
  );
}

export function BlockchainWorkspace({
  token,
  mode,
}: {
  token: string;
  mode: "governance" | "issuance";
}) {
  const [wallet, setWallet] = useState<WalletStatus>();
  const [actions, setActions] = useState<Action[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [intents, setIntents] = useState<Intent[]>([]);
  const [selected, setSelected] = useState("");
  const [prepared, setPrepared] = useState<Intent>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestKey = useRef<{ fingerprint: string; id: string } | null>(null);

  useEffect(() => {
    const request = new AbortController();
    api<WalletStatus>(
      "chain/wallet",
      authorized(token, { signal: request.signal }),
    )
      .then((status) => {
        if (!request.signal.aborted) setWallet(status);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      });
    return () => request.abort();
  }, [token, revision]);

  const address = wallet?.wallet;
  useEffect(() => {
    if (!address) return;
    const request = new AbortController();
    const options = authorized(token, { signal: request.signal });
    const list =
      mode === "governance"
        ? api<{ actions: Action[] }>("chain/governance", options).then(
            (data) => {
              if (!request.signal.aborted) setActions(data.actions);
            },
          )
        : api<{ templates: Template[] }>(
            "chain/credentials/options",
            options,
          ).then((data) => {
            if (!request.signal.aborted) setTemplates(data.templates);
          });
    list
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    async function loadIntents() {
      try {
        const data = await api<{ intents: Intent[] }>("chain/intents", options);
        if (!request.signal.aborted) setIntents(data.intents);
      } catch {
        /* The refresh button remains available after a transient failure. */
      }
    }
    void loadIntents();
    const timer = window.setInterval(() => void loadIntents(), 6000);
    return () => {
      request.abort();
      window.clearInterval(timer);
    };
  }, [token, address, mode, revision]);

  function refresh() {
    setLoading(Boolean(address));
    setRevision((value) => value + 1);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (failure) {
      setError(failureText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function link() {
    if (!wallet?.chainId) return;
    const extension = browserWallet();
    const address = await addressFor(extension, wallet.chainId);
    const challenge = await api<{ challengeId: string; message: string }>(
      "chain/wallet/challenge",
      authorized(token, post({ address })),
    );
    const signature = await extension.request({
      method: "personal_sign",
      params: [messageHex(challenge.message), address],
    });
    if (typeof signature !== "string")
      throw new Error("The wallet did not return a signature.");
    const linked = await api<{ wallet: string; chainId: number }>(
      "chain/wallet/verify",
      authorized(
        token,
        post({ challengeId: challenge.challengeId, signature }),
      ),
    );
    setLoading(true);
    setWallet({ ...linked, enabled: true });
  }

  function requestId(payload: Record<string, string>) {
    const fingerprint = JSON.stringify(payload);
    if (requestKey.current?.fingerprint !== fingerprint)
      requestKey.current = { fingerprint, id: crypto.randomUUID() };
    return requestKey.current.id;
  }

  async function prepareAction(action: Action) {
    const body = { kind: action.kind, recordId: action.recordId };
    setPrepared(
      await api<Intent>(
        "chain/governance",
        authorized(token, post({ ...body, requestId: requestId(body) })),
      ),
    );
  }

  function prepareRevocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      const credentialId = credentialFrom(String(form.get("credential")));
      if (!credentialId)
        throw new Error("Enter a credential ID or verification URL.");
      const body = { credentialId, reason: String(form.get("reason")) };
      setPrepared(
        await api<Intent>(
          "chain/revocations",
          authorized(token, post({ ...body, requestId: requestId(body) })),
        ),
      );
    });
  }

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void run(async () => {
      const body: Record<string, string> = {
        templateVersionId: selected,
        recipientEmail: String(fields.get("recipientEmail")),
      };
      for (const name of ["expiresOn", "gradeOrScore", "assessment"]) {
        const value = fields.get(name);
        if (typeof value === "string" && value.trim())
          body[name] = value.trim();
      }
      const file = fields.get("sourceDocument");
      if (file instanceof File && file.size)
        body.documentDigest = await fileDigest(file);
      setPrepared(
        await api<Intent>(
          "chain/credentials",
          authorized(token, post({ ...body, requestId: requestId(body) })),
        ),
      );
    });
  }

  async function send(intent: Intent) {
    const extension = browserWallet();
    const tx = intent.transaction;
    const from = await addressFor(extension, tx.chainId);
    if (from.toLowerCase() !== tx.from.toLowerCase())
      throw new Error("Select the wallet linked to this account.");
    const hash = await extension.request({
      method: "eth_sendTransaction",
      params: [{ from, to: tx.to, data: tx.data, value: "0x0" }],
    });
    if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) {
      throw new Error(
        "The wallet did not return a transaction hash. Check its activity before trying again.",
      );
    }
    setPrepared(undefined);
    setNotice("Transaction sent. The app will check for confirmations.");
    try {
      await api(
        `chain/intents/${intent.id}/submitted`,
        authorized(token, post({ hash })),
      );
    } catch {
      setNotice(
        "Transaction sent. The indexer will check for it even if the wallet has not reported it yet.",
      );
    }
    refresh();
  }

  if (wallet && !wallet.enabled) return null;
  const template = templates.find((item) => item.id === selected);
  const history = intents.filter((item) =>
    mode === "issuance"
      ? item.kind === "ISSUE" || item.kind === "REVOKE"
      : item.kind !== "ISSUE",
  );
  const indexed = history.find((item) => item.id === prepared?.id);
  const canSend =
    prepared && (indexed?.state ?? prepared.state) === "AWAITING_SIGNATURE";

  return (
    <section className="workspace-card issuer-workspace">
      <h2>
        {mode === "governance"
          ? "Blockchain registration"
          : "Issue a credential"}
      </h2>
      {!wallet && !error && <p role="status">Checking blockchain settings…</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {wallet?.enabled && !address && (
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void run(link)}
        >
          Link wallet
        </button>
      )}
      {address && (
        <>
          <p>
            Linked wallet: <code>{address}</code>
          </p>
          <button
            type="button"
            className="text-action"
            disabled={busy}
            onClick={() => {
              setError("");
              refresh();
            }}
          >
            Refresh blockchain status
          </button>
          {loading && <p role="status">Checking confirmed registry state…</p>}
          {mode === "governance" &&
            actions.map((action) => (
              <article
                className="review-card"
                key={action.recordId + action.kind}
              >
                <h3>{action.label}</h3>
                <p>
                  {actionNames[action.kind]} · {statusNames[action.state]}
                </p>
                {action.reason && <p>{action.reason}</p>}
                {action.state === "READY" && (
                  <button
                    type="button"
                    className="text-action"
                    disabled={busy}
                    onClick={() => void run(() => prepareAction(action))}
                  >
                    Prepare transaction
                  </button>
                )}
              </article>
            ))}
          {mode === "governance" &&
            actions.length === 0 &&
            !loading &&
            !error && <p>No registration actions are available.</p>}
          {mode === "issuance" &&
            templates.length === 0 &&
            !loading &&
            !error && (
              <p>
                No templates are available for your confirmed issuer
                permissions.
              </p>
            )}
          {mode === "issuance" && templates.length > 0 && (
            <form className="review-form" onSubmit={preview}>
              <label>
                Template version
                <select
                  value={selected}
                  required
                  onChange={(event) => {
                    setSelected(event.target.value);
                    setPrepared(undefined);
                  }}
                >
                  <option value="">Choose an approved template</option>
                  {templates.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.institution} · {item.title} · v{item.version}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Verified student email
                <input
                  name="recipientEmail"
                  type="email"
                  maxLength={254}
                  required
                />
              </label>
              {template?.optionalFields.includes("expiryDate") && (
                <label>
                  Expiry date (UTC)
                  <input type="date" name="expiresOn" />
                </label>
              )}
              {template?.optionalFields.includes("gradeOrScore") && (
                <label>
                  Grade or score
                  <input name="gradeOrScore" maxLength={120} />
                </label>
              )}
              {template?.optionalFields.includes("assessment") && (
                <label>
                  Assessment
                  <textarea name="assessment" maxLength={2000} />
                </label>
              )}
              {template?.optionalFields.includes("documentReference") && (
                <label>
                  Source document (optional)
                  <input type="file" name="sourceDocument" />
                  <span className="hint">Only the document hash is saved.</span>
                </label>
              )}
              <button type="submit" className="button" disabled={busy}>
                Preview credential
              </button>
            </form>
          )}
          <details className="review-card">
            <summary>Revoke a credential</summary>
            <p>
              Only an authorized revoker can prepare this action. Confirmed
              revocation is permanent.
            </p>
            <form className="review-form" onSubmit={prepareRevocation}>
              <label>
                Credential ID or verification URL
                <input name="credential" required maxLength={512} />
              </label>
              <label>
                Reason
                <select name="reason" defaultValue="" required>
                  <option value="" disabled>
                    Choose a reason
                  </option>
                  {Object.entries(revocationReasons).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button className="button" disabled={busy}>
                Review revocation
              </button>
            </form>
          </details>
          {prepared && (
            <article className="review-card">
              <h3>{actionNames[prepared.kind]}</h3>
              {prepared.confirmation && (
                <div>
                  <p>
                    <strong>{prepared.confirmation.title}</strong>
                  </p>
                  <p>
                    <code>{prepared.confirmation.credentialId}</code>
                  </p>
                  <p>
                    Reason: {revocationReasons[prepared.confirmation.reason]}
                  </p>
                  <p>
                    After confirmation, this credential will be permanently
                    revoked.
                  </p>
                </div>
              )}
              {prepared.preview && (
                <dl>
                  <dt>Credential</dt>
                  <dd>{prepared.preview.title}</dd>
                  <dt>Institution</dt>
                  <dd>{prepared.preview.institution}</dd>
                  <dt>Recipient</dt>
                  <dd>{prepared.preview.recipient}</dd>
                  <dt>Commitment</dt>
                  <dd>
                    <code>{prepared.preview.commitment}</code>
                  </dd>
                </dl>
              )}
              {canSend ? (
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => void run(() => send(prepared))}
                >
                  {prepared.kind === "REVOKE"
                    ? "Confirm revocation in wallet"
                    : "Review and sign in wallet"}
                </button>
              ) : (
                <p>
                  {statusNames[indexed?.state ?? prepared.state] ??
                    prepared.state}
                </p>
              )}
            </article>
          )}
          {history.length > 0 && (
            <>
              <h3>Recent transactions</h3>
              <ul>
                {history.map((intent) => (
                  <li key={intent.id} className="review-card">
                    <strong>{actionNames[intent.kind]}</strong> ·{" "}
                    {statusNames[intent.state] ?? intent.state}
                    {intent.transactionHash && (
                      <p>
                        <code>{intent.transactionHash}</code>
                      </p>
                    )}
                    {intent.state === "AWAITING_SIGNATURE" &&
                      intent.kind === "ISSUE" && (
                        <button
                          type="button"
                          className="text-action"
                          disabled={busy}
                          onClick={() => {
                            setNotice(
                              "Check wallet activity before signing a prepared transaction again.",
                            );
                            setPrepared(intent);
                          }}
                        >
                          Recover prepared transaction
                        </button>
                      )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
