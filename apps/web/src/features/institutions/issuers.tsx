"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, authorized } from "../auth/session";

const rosterRoute = "institutions/me/issuers";
const membershipRoute = "users/me/issuer-memberships";
const permissions = {
  ISSUE_CREDENTIAL: "Issue credentials",
  REVOKE_CREDENTIAL: "Revoke credentials",
};
type Permission = keyof typeof permissions;
type Issuer = {
  id: string;
  email: string;
  permissions: Permission[];
  expiresAt: string;
  state: "INVITED" | "ACCEPTED" | "REMOVED" | "EXPIRED";
  chainSync: "PENDING" | "NOT_READY";
};
type Membership = Issuer & {
  institution: string;
  institutionApproved: boolean;
};
const states = {
  INVITED: "Invited",
  ACCEPTED: "Accepted",
  REMOVED: "Removed",
  EXPIRED: "Expired",
};

function useIssuerData<T>(route: string, token: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    api<T>(route, authorized(token, { signal: request.signal }))
      .then((result) => {
        if (!request.signal.aborted) setData(result);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      });
    return () => request.abort();
  }, [route, token, revision]);
  function reload() {
    setError("");
    setData(undefined);
    setRevision((current) => current + 1);
  }
  return { data, error, reload };
}

function selectedPermissions(fields: FormData) {
  return fields
    .getAll("permissions")
    .filter((value) => typeof value === "string");
}

function writeOptions(
  method: string,
  data: { email?: string; permissions: string[] },
) {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  };
}

function PermissionFields({ selected }: { selected: Permission[] }) {
  return (
    <fieldset className="issuer-permissions">
      <legend>Planned permissions</legend>
      {Object.entries(permissions).map(([value, label]) => (
        <label key={value}>
          <input
            type="checkbox"
            name="permissions"
            value={value}
            defaultChecked={selected.includes(value as Permission)}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

function Expiry({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleDateString()}</time>;
}

export function IssuerRoster({ token }: { token: string }) {
  const { data, error, reload } = useIssuerData<{ issuers: Issuer[] }>(
    rosterRoute,
    token,
  );
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function change(route: string, options: RequestInit, message: string) {
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      await api(route, authorized(token, options));
      setNotice(message);
      reload();
      return true;
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : "The change could not be saved.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (
      await change(
        rosterRoute,
        writeOptions("POST", {
          email: String(fields.get("email")),
          permissions: selectedPermissions(fields),
        }),
        "Invitation created. It will appear in the recipient’s workspace.",
      )
    )
      form.reset();
  }

  return (
    <div className="issuer-section">
      <h3>Issuer management</h3>
      <p>
        Invite someone by the email they use for their verified Skill Trust
        account. Invitations expire after seven days.
      </p>
      <form className="review-form" onSubmit={invite}>
        <label>
          Issuer email
          <input name="email" type="email" required maxLength={254} />
        </label>
        <PermissionFields selected={["ISSUE_CREDENTIAL"]} />
        <button className="button" disabled={busy}>
          Create invitation
        </button>
      </form>
      {notice && <p role="status">{notice}</p>}
      {(error || actionError) && (
        <p role="alert" className="error">
          {actionError || error}
        </p>
      )}
      {!data && !error && <p role="status">Loading issuers…</p>}
      {data?.issuers.length === 0 && <p>No issuers have been invited.</p>}
      {data?.issuers.map((issuer) => (
        <article className="review-card" key={issuer.id}>
          <h3>{issuer.email}</h3>
          <p>
            {states[issuer.state]}
            {issuer.state === "INVITED" && (
              <>
                {" "}
                · Expires <Expiry value={issuer.expiresAt} />
              </>
            )}
          </p>
          {issuer.chainSync === "PENDING" && (
            <p>
              See the blockchain registration panel for confirmed permissions.
            </p>
          )}
          {(issuer.state === "INVITED" || issuer.state === "ACCEPTED") && (
            <form
              className="review-form"
              onSubmit={(event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                void change(
                  `${rosterRoute}/${issuer.id}`,
                  writeOptions("PATCH", {
                    permissions: selectedPermissions(fields),
                  }),
                  "Permissions saved.",
                );
              }}
            >
              <PermissionFields selected={issuer.permissions} />
              <div className="review-actions">
                <button className="button" disabled={busy}>
                  Save permissions
                </button>
                <button
                  className="text-action"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void change(
                      `${rosterRoute}/${issuer.id}`,
                      { method: "DELETE" },
                      "Issuer access removed.",
                    )
                  }
                >
                  {issuer.state === "INVITED"
                    ? "Cancel invitation"
                    : "Remove issuer"}
                </button>
              </div>
            </form>
          )}
        </article>
      ))}
      <button
        className="text-action"
        type="button"
        disabled={busy}
        onClick={reload}
      >
        Refresh issuers
      </button>
    </div>
  );
}

export function IssuerMemberships({ token }: { token: string }) {
  const { data, error, reload } = useIssuerData<{ memberships: Membership[] }>(
    membershipRoute,
    token,
  );
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState("");

  async function accept(id: string) {
    setActionError("");
    setNotice("");
    setBusy(true);
    try {
      await api(
        `${membershipRoute}/${id}/accept`,
        authorized(token, { method: "POST" }),
      );
      setNotice("Invitation accepted.");
      reload();
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : "The invitation could not be accepted.",
      );
    } finally {
      setBusy(false);
    }
  }

  const memberships = data?.memberships ?? [];
  const focus = memberships.find((membership) => membership.id === selected);
  return (
    <section className="workspace-card issuer-workspace">
      <h2>Issuer invitations and memberships</h2>
      {notice && <p role="status">{notice}</p>}
      {(error || actionError) && (
        <p role="alert" className="error">
          {actionError || error}
        </p>
      )}
      {!data && !error && <p role="status">Loading issuer memberships…</p>}
      {data?.memberships.length === 0 && (
        <p>No issuer invitations or memberships.</p>
      )}
      {memberships.length > 1 && (
        <label>
          Institution
          <select
            value={focus?.id ?? ""}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">All institutions</option>
            {memberships.map((membership) => (
              <option key={membership.id} value={membership.id}>
                {membership.institution}
              </option>
            ))}
          </select>
        </label>
      )}
      {(focus ? [focus] : memberships).map((member) => (
        <article className="review-card" key={member.id}>
          <h3>{member.institution}</h3>
          <p>
            {states[member.state]} ·{" "}
            {member.permissions
              .map((permission) => permissions[permission])
              .join(", ")}
          </p>
          {!member.institutionApproved && (
            <p>
              Issuer access is unavailable while this institution is suspended.
            </p>
          )}
          {member.chainSync === "PENDING" && (
            <p>
              Issuance is available when both your permissions and a template
              are confirmed on-chain.
            </p>
          )}
          {member.state === "INVITED" && member.institutionApproved && (
            <>
              <p>
                Expires <Expiry value={member.expiresAt} />.
              </p>
              <button
                className="button"
                type="button"
                disabled={busy}
                onClick={() => void accept(member.id)}
              >
                Accept invitation
              </button>
            </>
          )}
        </article>
      ))}
      <button
        className="text-action"
        type="button"
        disabled={busy}
        onClick={reload}
      >
        Refresh memberships
      </button>
    </section>
  );
}
