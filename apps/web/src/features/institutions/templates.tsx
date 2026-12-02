"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, authorized } from "../auth/session";

const route = "institutions/me/templates";
const credentialTypes = {
  "academic-degree": "Academic degree",
  "course-completion": "Course completion",
  "professional-certification": "Professional certification",
  "internship-completion": "Internship completion",
  "skill-assessment": "Skill assessment",
  "project-completion": "Project completion",
  "hackathon-participation": "Hackathon participation",
  "professional-achievement": "Professional achievement",
};
const fields = {
  expiryDate: "Expiry date",
  gradeOrScore: "Grade or score",
  assessment: "Assessment information",
  documentReference: "Document reference",
};
type Template = {
  id: string;
  templateId: string;
  version: number;
  title: string;
  credentialType: keyof typeof credentialTypes;
  description: string;
  skills: string[];
  optionalFields: (keyof typeof fields)[];
  status: "DRAFT" | "APPROVED";
  chainSync: "NOT_READY" | "PENDING";
  approvedAt: string | null;
};

function json(payload: object): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  };
}

export function CredentialTemplates({ token }: { token: string }) {
  const [templates, setTemplates] = useState<Template[]>();
  const [versions, setVersions] = useState<Template[]>();
  const [selected, setSelected] = useState("");
  const [editing, setEditing] = useState<Template | "new" | null>(null);
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    api<{ templates: Template[] }>(
      route,
      authorized(token, { signal: request.signal }),
    )
      .then((data) => {
        if (!request.signal.aborted) setTemplates(data.templates);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setError(failure.message);
      });
    return () => request.abort();
  }, [token, refresh]);

  useEffect(() => {
    if (!selected) return;
    const request = new AbortController();
    api<{ versions: Template[] }>(
      `${route}/${selected}/versions`,
      authorized(token, { signal: request.signal }),
    )
      .then((data) => {
        if (!request.signal.aborted) setVersions(data.versions);
      })
      .catch((failure: Error) => {
        if (!request.signal.aborted) setHistoryError(failure.message);
      });
    return () => request.abort();
  }, [token, selected, refresh]);

  function reload() {
    setError("");
    setHistoryError("");
    setVersions(undefined);
    setRefresh((current) => current + 1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const form = new FormData(event.currentTarget);
    const previous = editing === "new" ? null : editing;
    const definition = {
      title: form.get("title"),
      credentialType: form.get("credentialType"),
      description: form.get("description"),
      skills: String(form.get("skills"))
        .split(",")
        .map((skill) => skill.trim())
        .filter(Boolean),
      optionalFields: form.getAll("optionalFields"),
    };
    setBusy(true);
    setNotice("");
    setActionError("");
    try {
      const { template } = await api<{ template: Template }>(
        previous ? `${route}/${previous.templateId}/versions` : route,
        authorized(
          token,
          json(
            previous
              ? { ...definition, basedOnVersion: previous.version }
              : definition,
          ),
        ),
      );
      setTemplates((current) => [
        template,
        ...(current ?? []).filter(
          (item) => item.templateId !== template.templateId,
        ),
      ]);
      setSelected(template.templateId);
      setEditing(null);
      setNotice(`Version ${template.version} saved as a draft.`);
      reload();
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : "The template could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function approve(template: Template) {
    setBusy(true);
    setNotice("");
    setActionError("");
    try {
      await api(
        `${route}/${template.templateId}/versions/${template.version}/approve`,
        authorized(token, { method: "POST" }),
      );
      setNotice(
        `Version ${template.version} approved. Blockchain registration is pending.`,
      );
      reload();
    } catch (failure) {
      setActionError(
        failure instanceof Error
          ? failure.message
          : "The version could not be approved.",
      );
    } finally {
      setBusy(false);
    }
  }

  const initial = editing && editing !== "new" ? editing : undefined;
  const latest = versions?.[0];
  return (
    <section className="workspace-card issuer-workspace">
      <h2>Credential templates</h2>
      <p>
        Save a new version when the definition changes. Approval applies to one
        version at a time.
      </p>
      <div className="review-actions">
        <button
          type="button"
          className="text-action"
          disabled={busy}
          onClick={() => {
            setActionError("");
            setEditing("new");
          }}
        >
          New template
        </button>
        <button
          type="button"
          className="text-action"
          disabled={busy}
          onClick={reload}
        >
          Refresh templates
        </button>
      </div>
      {(error || historyError || actionError) && (
        <p role="alert" className="error">
          {actionError || historyError || error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!templates && !error && <p role="status">Loading templates…</p>}
      {templates?.length === 0 && <p>No credential templates yet.</p>}
      {!!templates?.length && (
        <label>
          Template
          <select
            value={selected}
            disabled={busy}
            onChange={(event) => {
              setVersions(undefined);
              setHistoryError("");
              setActionError("");
              setEditing(null);
              setSelected(event.target.value);
            }}
          >
            <option value="">Choose a template</option>
            {templates.map((template) => (
              <option key={template.templateId} value={template.templateId}>
                {template.title} · v{template.version}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected && !versions && !historyError && (
        <p role="status">Loading version history…</p>
      )}
      {latest && (
        <button
          className="text-action"
          type="button"
          disabled={busy}
          onClick={() => {
            setActionError("");
            setEditing(latest);
          }}
        >
          Create a revision of version {latest.version}
        </button>
      )}
      {editing && (
        <form
          className="review-form"
          key={initial?.id ?? "new"}
          onSubmit={save}
        >
          <h3>
            {initial
              ? `Revise version ${initial.version}`
              : "New credential template"}
          </h3>
          <label>
            Title
            <input
              name="title"
              defaultValue={initial?.title}
              minLength={2}
              maxLength={120}
              required
            />
          </label>
          <label>
            Credential type
            <select
              name="credentialType"
              defaultValue={initial?.credentialType ?? ""}
              required
            >
              <option value="" disabled>
                Choose a type
              </option>
              {Object.entries(credentialTypes).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Description
            <textarea
              name="description"
              defaultValue={initial?.description}
              maxLength={1000}
              rows={3}
            />
          </label>
          <label>
            Skill tags
            <input
              name="skills"
              defaultValue={initial?.skills.join(", ")}
              maxLength={520}
            />
            <span className="hint">
              Enter up to 12 skills separated by commas.
            </span>
          </label>
          <fieldset className="issuer-permissions">
            <legend>Optional credential fields</legend>
            {Object.entries(fields).map(([value, label]) => (
              <label key={value}>
                <input
                  type="checkbox"
                  name="optionalFields"
                  value={value}
                  defaultChecked={initial?.optionalFields.includes(
                    value as keyof typeof fields,
                  )}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <div className="review-actions">
            <button className="button" disabled={busy}>
              {busy ? "Saving…" : "Save draft version"}
            </button>
            <button
              type="button"
              className="text-action"
              disabled={busy}
              onClick={() => {
                setActionError("");
                setEditing(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {versions?.map((template) => (
        <article key={template.id} className="review-card">
          <h3>
            Version {template.version} · {template.title}
          </h3>
          <p>
            {credentialTypes[template.credentialType]} ·{" "}
            {template.status === "APPROVED" ? "Approved" : "Draft"}
          </p>
          {template.description && <p>{template.description}</p>}
          {template.skills.length > 0 && (
            <p>Skills: {template.skills.join(", ")}</p>
          )}
          {template.optionalFields.length > 0 && (
            <p>
              Optional fields:{" "}
              {template.optionalFields.map((field) => fields[field]).join(", ")}
            </p>
          )}
          {template.chainSync === "PENDING" && (
            <p>
              See the blockchain registration panel for the current on-chain
              status.
            </p>
          )}
          {template.status === "DRAFT" && (
            <button
              className="text-action"
              type="button"
              disabled={busy}
              onClick={() => void approve(template)}
            >
              Approve version {template.version}
            </button>
          )}
        </article>
      ))}
    </section>
  );
}
