import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import process from "node:process";
import { after, before, test } from "node:test";
import { URL } from "node:url";
import mongoose from "mongoose";
import { Account } from "../dist/accounts.js";
import { createApp } from "../dist/app.js";
import { hashPassword } from "../dist/password.js";

const { connection } = mongoose;

const database = `skill_trust_phase2_${randomUUID().replaceAll("-", "")}`;
const testPassword = "phase2-fixture-only-password";
const application = {
  name: "Example Academy",
  officialEmail: "office@example.edu",
  website: "https://example.edu",
  country: "Pakistan",
  institutionType: "academy",
  representative: "Fixture Representative",
  accreditation: "Synthetic accreditation evidence",
};
const template = {
  title: "Intro to TypeScript",
  credentialType: "course-completion",
  description: "",
  skills: ["TypeScript"],
  optionalFields: ["expiryDate"],
};
const issuerRoster = "/institutions/me/issuers";
const memberships = "/users/me/issuer-memberships";
const templates = "/institutions/me/templates";
let app;
let origin;
let admin;
let passwordHash;

before(
  async () => {
    const mongoUri =
      process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27017";
    const url = new URL(mongoUri);
    assert.equal(url.protocol, "mongodb:", "Tests require a local MongoDB URI");
    assert.ok(
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname),
      "Tests require a loopback MongoDB host",
    );
    app = await createApp(
      {
        mongoUri,
        jwtKey: randomBytes(32),
        origin: "http://localhost:3000",
        port: 0,
        smtpHost: "127.0.0.1",
        smtpPort: 1025,
        smtpFrom: "Skill Trust <no-reply@skill-trust.test>",
      },
      { dbName: database },
    );
    await app.listen(0, "127.0.0.1");
    origin = `${await app.getUrl()}/api/v1`;
    passwordHash = await hashPassword(testPassword);
    admin = await createUser("platform_admin");
  },
  { timeout: 20_000 },
);

after(async () => {
  try {
    await app?.close();
  } finally {
    try {
      if (connection.readyState === 1 && connection.name === database) {
        await connection.dropDatabase();
      }
    } finally {
      await connection.close();
    }
  }
});

async function request(status, method, path, actor, body) {
  const response = await globalThis.fetch(origin + path, {
    method,
    headers: {
      ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = response.status === 204 ? undefined : await response.json();
  const diagnostic = response.ok
    ? ""
    : ` (${result?.error?.code ?? "unknown error"})`;
  assert.equal(response.status, status, `${method} ${path}${diagnostic}`);
  return result;
}

async function createUser(accountType) {
  const email = `${randomUUID()}@example.test`;
  await Account.create({
    email,
    name: "Phase 2 Fixture",
    passwordHash,
    accountType,
    emailVerified: true,
  });
  const login = await request(200, "POST", "/auth/login", null, {
    email,
    password: testPassword,
  });
  return { email, token: login.accessToken };
}

async function submitInstitution(owner, name) {
  await request(201, "POST", "/institutions", owner, { ...application, name });
  const { applications } = await request(
    200,
    "GET",
    "/admin/applications?status=PENDING",
    admin,
  );
  const record = applications.find((item) => item.name === name);
  assert.ok(record, "The new application appears in the administrator queue");
  return record.id;
}

function review(
  status,
  expectedStatus,
  id,
  reason = "Fixture review decision",
) {
  return request(expectedStatus, "PATCH", `/admin/applications/${id}`, admin, {
    status,
    reason,
  });
}

async function approveInstitution(owner, name) {
  const id = await submitInstitution(owner, name);
  await review("UNDER_REVIEW", 200, id);
  await review("APPROVED", 200, id);
  return id;
}

test("application review records a single decision and keeps evidence private", async () => {
  const applicant = await createUser("institution");
  const other = await createUser("institution");
  const id = await submitInstitution(applicant, "Review Fixture Academy");
  await request(403, "GET", "/admin/applications", other);
  await request(403, "PATCH", `/admin/applications/${id}`, other, {
    status: "UNDER_REVIEW",
    reason: "Unauthorized review",
  });
  await request(409, "POST", "/institutions", applicant, application);
  assert.deepEqual(
    await request(200, "GET", "/institutions/application/me", other),
    { application: null },
  );
  await review("APPROVED", 409, id);
  await review("UNDER_REVIEW", 200, id);
  const attempts = await Promise.allSettled([
    globalThis.fetch(`${origin}/admin/applications/${id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${admin.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: "REJECTED",
        reason: "Accreditation check failed",
      }),
    }),
    globalThis.fetch(`${origin}/admin/applications/${id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${admin.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: "REJECTED",
        reason: "Accreditation check failed",
      }),
    }),
  ]);
  assert.deepEqual(
    attempts
      .map((attempt) => {
        if (attempt.status === "rejected") throw attempt.reason;
        return attempt.value.status;
      })
      .sort(),
    [200, 409],
  );
  const { application: summary } = await request(
    200,
    "GET",
    "/institutions/application/me",
    applicant,
  );
  assert.equal(summary.status, "REJECTED");
  assert.equal(summary.decisionReason, "Accreditation check failed");
  assert.equal(summary.history, undefined);
  const { applications } = await request(
    200,
    "GET",
    "/admin/applications?status=REJECTED",
    admin,
  );
  assert.deepEqual(
    applications
      .find((item) => item.id === id)
      .history.map((entry) => entry.to),
    ["UNDER_REVIEW", "REJECTED"],
  );
});

test("verified issuers can join multiple institutions and their permissions stay scoped", async () => {
  const owner = await createUser("institution");
  const other = await createUser("institution");
  const recipient = await createUser("student");
  const id = await approveInstitution(owner, "Issuer Fixture Academy");
  await approveInstitution(other, "Second Fixture Academy");
  const invitation = {
    email: recipient.email,
    permissions: ["ISSUE_CREDENTIAL"],
  };
  const { issuer } = await request(
    201,
    "POST",
    issuerRoster,
    owner,
    invitation,
  );
  const { issuer: second } = await request(
    201,
    "POST",
    issuerRoster,
    other,
    invitation,
  );
  await request(409, "POST", issuerRoster, owner, invitation);
  await request(404, "POST", `${memberships}/${issuer.id}/accept`, other);
  await request(404, "PATCH", `${issuerRoster}/${issuer.id}`, other, {
    permissions: ["REVOKE_CREDENTIAL"],
  });
  await request(204, "POST", `${memberships}/${issuer.id}/accept`, recipient);
  await request(204, "POST", `${memberships}/${second.id}/accept`, recipient);
  await request(200, "PATCH", `${issuerRoster}/${issuer.id}`, owner, {
    permissions: ["REVOKE_CREDENTIAL"],
  });
  const current = (await request(200, "GET", memberships, recipient))
    .memberships;
  assert.equal(current.length, 2);
  assert.deepEqual(current.find((item) => item.id === issuer.id).permissions, [
    "REVOKE_CREDENTIAL",
  ]);
  assert.ok(current.every((item) => item.chainSync === "PENDING"));
  await request(204, "DELETE", `${issuerRoster}/${issuer.id}`, owner);
  assert.deepEqual(
    (await request(200, "GET", memberships, recipient)).memberships.map(
      (item) => item.id,
    ),
    [second.id],
  );
  await review("SUSPENDED", 200, id);
  await request(403, "POST", issuerRoster, owner, invitation);
});

test("template revisions are immutable and approval belongs to one institution and version", async () => {
  const owner = await createUser("institution");
  const other = await createUser("institution");
  await approveInstitution(owner, "Template Fixture Academy");
  await approveInstitution(other, "Other Template Academy");
  const created = await request(201, "POST", templates, owner, template);
  const versions = `${templates}/${created.template.templateId}/versions`;
  await request(404, "GET", versions, other);
  await request(404, "POST", `${versions}/1/approve`, other);
  const approved = await request(200, "POST", `${versions}/1/approve`, owner);
  assert.equal(approved.template.chainSync, "PENDING");
  const revision = {
    ...template,
    title: "Advanced TypeScript",
    basedOnVersion: 1,
  };
  const requests = await Promise.all(
    [1, 2].map(() =>
      globalThis.fetch(origin + versions, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${owner.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(revision),
      }),
    ),
  );
  assert.deepEqual(
    requests.map((response) => response.status).sort(),
    [201, 409],
  );
  const history = await request(200, "GET", versions, owner);
  assert.deepEqual(
    history.versions.map(({ version, title, status }) => [
      version,
      title,
      status,
    ]),
    [
      [2, "Advanced TypeScript", "DRAFT"],
      [1, "Intro to TypeScript", "APPROVED"],
    ],
  );
  assert.equal(history.versions[1].approvedAt, approved.template.approvedAt);
});

test("employer profiles stay private and the public directory excludes unapproved institutions", async () => {
  const employer = await createUser("employer");
  const other = await createUser("employer");
  const applicant = await createUser("institution");
  const profile = {
    organization: "Example Employer",
    businessEmail: "contact@example.test",
    jobTitle: "Recruiter",
    website: "",
  };
  await request(403, "PUT", "/employers/me", applicant, profile);
  assert.deepEqual(
    await request(200, "PUT", "/employers/me", employer, profile),
    { profile },
  );
  assert.deepEqual(await request(200, "GET", "/employers/me", other), {
    profile: null,
  });
  await submitInstitution(applicant, "Pending Directory Fixture");
  const owner = await createUser("institution");
  const approvedId = await approveInstitution(
    owner,
    "Approved Directory Fixture",
  );
  const { institutions } = await request(200, "GET", "/institutions/directory");
  assert.ok(institutions.some((item) => item.id === approvedId));
  assert.ok(
    institutions.every((item) => item.name !== "Pending Directory Fixture"),
  );
  for (const institution of institutions) {
    assert.deepEqual(Object.keys(institution).sort(), [
      "country",
      "id",
      "institutionType",
      "name",
      "website",
    ]);
  }
  await review("SUSPENDED", 200, approvedId);
  const afterSuspension = await request(200, "GET", "/institutions/directory");
  assert.ok(
    afterSuspension.institutions.every((item) => item.id !== approvedId),
  );
});
