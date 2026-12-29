/**
 * Staff roles: viewers see the staff area and change nothing, editors also
 * change limits and retry feedback, admins also manage staff (everyone but
 * the owner, and never their own role), and the owner also picks AI models
 * and the budget. A staff row with no role is an editor.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { newBackend, signIn } from "./test.setup";

beforeEach(() => {
  vi.stubEnv("OTTO_OWNER_DISCORD_ID", "owner");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

type Backend = ReturnType<typeof newBackend>;
type Member = Awaited<ReturnType<typeof signIn>> & { staffId: Id<"staff"> };

/** A set-up staff member. `role: undefined` is a row from before roles. */
async function addStaff(
  t: Backend,
  discordId: string,
  role: "viewer" | "editor" | "admin" | undefined,
  passwordSet = true,
): Promise<Member> {
  const person = await signIn(t, { discordId });
  const staffId = await t.run((ctx) =>
    ctx.db.insert("staff", {
      userId: person.userId,
      discordId,
      email: `${discordId}@example.com`,
      passwordSet,
      ...(role ? { role } : {}),
      addedBy: "owner",
      addedAt: 0,
    }),
  );
  return { ...person, staffId };
}

async function team(t: Backend) {
  const owner = await signIn(t, { discordId: "owner" });
  const ownerStaffId = await t.run((ctx) =>
    ctx.db.insert("staff", {
      userId: owner.userId,
      discordId: "owner",
      email: "owner@example.com",
      passwordSet: true,
      addedBy: "owner",
      addedAt: 0,
    }),
  );
  return {
    owner: { ...owner, staffId: ownerStaffId },
    admin: await addStaff(t, "2000", "admin"),
    viewer: await addStaff(t, "3000", "viewer"),
    legacy: await addStaff(t, "4000", undefined),
    editor: await addStaff(t, "6000", "editor"),
  };
}

const auditActions = (t: Backend) =>
  t.run(async (ctx) => (await ctx.db.query("staffAudit").collect()).map((r) => r.action));

const setLimit = { key: "summariesPerDay", value: 12 };

test("status says what each role can do", async () => {
  const t = newBackend();
  const { owner, admin, editor, viewer } = await team(t);
  expect(await owner.as.query(api.staff.status, {})).toMatchObject({ role: "owner", canChange: true, managesStaff: true });
  expect(await admin.as.query(api.staff.status, {})).toMatchObject({ role: "admin", canChange: true, managesStaff: true });
  expect(await editor.as.query(api.staff.status, {})).toMatchObject({ role: "editor", canChange: true, managesStaff: false });
  expect(await viewer.as.query(api.staff.status, {})).toMatchObject({
    role: "viewer",
    canChange: false,
    managesStaff: false,
    needsCode: false,
  });
  const notSetUp = await addStaff(t, "5000", "viewer", false);
  expect(await notSetUp.as.query(api.staff.status, {})).toMatchObject({ role: "viewer", ready: false, needsCode: true });
});

test("a staff row with no role is an editor, so nothing changes on deploy", async () => {
  const t = newBackend();
  const { owner, legacy } = await team(t);
  expect(await legacy.as.query(api.staff.status, {})).toMatchObject({ role: "editor", canChange: true, managesStaff: false });
  const { people } = await owner.as.query(api.staff.people, {});
  expect(people.find((p) => p.staffId === legacy.staffId)?.role).toBe("editor");
  await legacy.as.mutation(api.staff.setLimit, setLimit);
  await expect(
    legacy.as.mutation(api.staff.add, { who: "newperson", email: "new@example.com" }),
  ).rejects.toThrow(/Only admins and Otto's owner/);
  // Read as editor, never written: the row still has no role.
  expect((await t.run((ctx) => ctx.db.get(legacy.staffId)))?.role).toBeUndefined();
});

test("viewers see every staff page", async () => {
  const t = newBackend();
  const { viewer } = await team(t);
  await viewer.as.query(api.staff.people, {});
  await viewer.as.query(api.staff.limits, {});
  await viewer.as.query(api.staff.findServers, { search: "test" });
  await viewer.as.query(api.staff.home, {});
  await viewer.as.query(api.staff.usage, {});
  await viewer.as.query(api.staff.ratings, {});
  await viewer.as.query(api.staff.aiSettingsView, {});
  await viewer.as.query(api.staff.aiSpend, {});
  await viewer.as.query(api.staff.auditLog, { paginationOpts: { numItems: 10, cursor: null } });
});

test("viewers can't change limits or retry feedback", async () => {
  const t = newBackend();
  const { viewer } = await team(t);
  await expect(viewer.as.mutation(api.staff.setLimit, setLimit)).rejects.toThrow(/Viewers can't change that/);
  await expect(viewer.as.mutation(api.staff.retryFeedback, {})).rejects.toThrow(/Viewers can't change that/);
  expect(await t.run((ctx) => ctx.db.query("limitOverrides").collect())).toEqual([]);
  expect(await auditActions(t)).toEqual([]);
});

test("editors, admins, staff from before roles, and the owner change limits", async () => {
  const t = newBackend();
  const { owner, admin, editor, legacy } = await team(t);
  await editor.as.mutation(api.staff.setLimit, setLimit);
  await admin.as.mutation(api.staff.setLimit, { ...setLimit, value: 13 });
  await legacy.as.mutation(api.staff.setLimit, { ...setLimit, value: 14 });
  await owner.as.mutation(api.staff.setLimit, { ...setLimit, value: 15 });
  const [row] = await t.run((ctx) => ctx.db.query("limitOverrides").collect());
  expect(row).toMatchObject({ key: "summariesPerDay", value: 15, updatedBy: "owner" });
  expect(await auditActions(t)).toEqual(["limit.update", "limit.update", "limit.update", "limit.update"]);
});

test("editors get past the role check to retry feedback", async () => {
  const t = newBackend();
  const { editor } = await team(t);
  // Linear isn't set up in tests, so getting this far is the role check passing.
  await expect(editor.as.mutation(api.staff.retryFeedback, {})).rejects.toThrow(/Linear isn't set up/);
});

test("editors and viewers can't manage staff", async () => {
  const t = newBackend();
  const { editor, viewer, legacy } = await team(t);
  for (const person of [editor, viewer]) {
    const denied = /Only admins and Otto's owner/;
    await expect(
      person.as.mutation(api.staff.add, { who: "newperson", email: "new@example.com", role: "viewer" }),
    ).rejects.toThrow(denied);
    await expect(person.as.mutation(api.staff.newSetupCode, { staffId: legacy.staffId })).rejects.toThrow(denied);
    await expect(person.as.mutation(api.staff.setRole, { staffId: legacy.staffId, role: "viewer" })).rejects.toThrow(
      denied,
    );
    await expect(person.as.mutation(api.staff.remove, { staffId: legacy.staffId })).rejects.toThrow(denied);
  }
  expect((await t.run((ctx) => ctx.db.get(legacy.staffId)))?.role).toBeUndefined();
  expect(await t.run((ctx) => ctx.db.query("staff").collect())).toHaveLength(5);
  expect(await auditActions(t)).toEqual([]);
});

test("only the owner picks AI models and the budget", async () => {
  const t = newBackend();
  const { admin, editor, viewer } = await team(t);
  for (const person of [admin, editor, viewer]) {
    const denied = /Only Otto's owner/;
    await expect(person.as.mutation(api.staff.setAiBudget, { monthlyBudget: 10 })).rejects.toThrow(denied);
    await expect(
      person.as.mutation(api.staff.setAiChoice, { feature: "aiAnswer", model: "claude-opus-5-5", effort: "high" }),
    ).rejects.toThrow(denied);
  }
  expect(await auditActions(t)).toEqual([]);
});

test("new staff are editors unless a role is picked", async () => {
  const t = newBackend();
  const { owner } = await team(t);
  await owner.as.mutation(api.staff.add, { who: "newviewer", email: "nv@example.com", role: "viewer" });
  await owner.as.mutation(api.staff.add, { who: "neweditor", email: "ne@example.com" });
  const rows = await t.run((ctx) => ctx.db.query("staff").collect());
  expect(rows.find((r) => r.invite === "newviewer")?.role).toBe("viewer");
  expect(rows.find((r) => r.invite === "neweditor")?.role).toBe("editor");
  const log = await t.run((ctx) => ctx.db.query("staffAudit").collect());
  expect(log.map((r) => r.details)).toEqual([
    "newviewer (nv@example.com) as viewer",
    "neweditor (ne@example.com) as editor",
  ]);
});

test("admins add staff, make codes, change roles and remove staff", async () => {
  const t = newBackend();
  const { admin, editor, viewer } = await team(t);
  const { code } = await admin.as.mutation(api.staff.add, { who: "newadmin", email: "na@example.com", role: "admin" });
  expect(code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await admin.as.mutation(api.staff.setRole, { staffId: editor.staffId, role: "viewer" });
  await admin.as.mutation(api.staff.setRole, { staffId: viewer.staffId, role: "admin" });
  await admin.as.mutation(api.staff.newSetupCode, { staffId: editor.staffId });

  expect(await editor.as.query(api.staff.status, {})).toMatchObject({ role: "viewer", canChange: false });
  expect(await viewer.as.query(api.staff.status, {})).toMatchObject({ role: "admin", managesStaff: true });
  // An admin manages other admins too.
  await viewer.as.mutation(api.staff.setRole, { staffId: admin.staffId, role: "editor" });
  expect(await admin.as.query(api.staff.status, {})).toMatchObject({ role: "editor", managesStaff: false });
  // An invite, since removing a signed-in person needs the username component tests don't have.
  const invite = await t.run((ctx) =>
    ctx.db
      .query("staff")
      .withIndex("by_invite", (q) => q.eq("invite", "newadmin"))
      .unique(),
  );
  await viewer.as.mutation(api.staff.remove, { staffId: invite!._id });
  expect(await t.run((ctx) => ctx.db.get(invite!._id))).toBeNull();

  const log = await t.run((ctx) => ctx.db.query("staffAudit").collect());
  expect(log.map((r) => [r.actorId, r.action, r.details])).toEqual([
    ["2000", "staff.add", "newadmin (na@example.com) as admin"],
    ["2000", "staff.role", "6000: editor → viewer"],
    ["2000", "staff.role", "3000: viewer → admin"],
    ["2000", "staff.code", "6000 (6000@example.com)"],
    ["3000", "staff.role", "2000: admin → editor"],
    ["3000", "staff.remove", "newadmin (na@example.com)"],
  ]);
});

test("admins can't touch the owner or their own row", async () => {
  const t = newBackend();
  const { owner, admin } = await team(t);
  await expect(admin.as.mutation(api.staff.setRole, { staffId: owner.staffId, role: "viewer" })).rejects.toThrow(
    /not found/,
  );
  await expect(admin.as.mutation(api.staff.newSetupCode, { staffId: owner.staffId })).rejects.toThrow(/not found/);
  await expect(admin.as.mutation(api.staff.remove, { staffId: owner.staffId })).rejects.toThrow(/not found/);
  await expect(admin.as.mutation(api.staff.add, { who: "owner", email: "o2@example.com" })).rejects.toThrow(
    /That's you, the owner/,
  );

  await expect(admin.as.mutation(api.staff.setRole, { staffId: admin.staffId, role: "viewer" })).rejects.toThrow(
    /your own role/,
  );
  await expect(admin.as.mutation(api.staff.remove, { staffId: admin.staffId })).rejects.toThrow(/remove yourself/);
  await expect(admin.as.mutation(api.staff.newSetupCode, { staffId: admin.staffId })).rejects.toThrow(
    /your own password/,
  );
  // Nobody is made the owner.
  await expect(
    admin.as.mutation(api.staff.setRole, { staffId: owner.staffId, role: "owner" as "admin" }),
  ).rejects.toThrow();

  expect(await admin.as.query(api.staff.status, {})).toMatchObject({ role: "admin" });
  expect(await owner.as.query(api.staff.status, {})).toMatchObject({ role: "owner" });
  expect(await auditActions(t)).toEqual([]);
});

test("the owner changes roles, and the change goes in the audit log", async () => {
  const t = newBackend();
  const { owner, admin, viewer } = await team(t);
  await owner.as.mutation(api.staff.setRole, { staffId: viewer.staffId, role: "editor" });
  await owner.as.mutation(api.staff.setRole, { staffId: admin.staffId, role: "viewer" });
  // No change, no log.
  await owner.as.mutation(api.staff.setRole, { staffId: admin.staffId, role: "viewer" });

  expect(await viewer.as.query(api.staff.status, {})).toMatchObject({ role: "editor", canChange: true });
  expect(await admin.as.query(api.staff.status, {})).toMatchObject({ role: "viewer", canChange: false });
  await expect(admin.as.mutation(api.staff.setLimit, setLimit)).rejects.toThrow(/Viewers can't change that/);
  await viewer.as.mutation(api.staff.setLimit, setLimit);

  const log = await t.run((ctx) => ctx.db.query("staffAudit").collect());
  expect(log.filter((r) => r.action === "staff.role").map((r) => r.details)).toEqual([
    "3000: viewer → editor",
    "2000: admin → viewer",
  ]);
});

test("nobody changes the owner's role or removes the owner", async () => {
  const t = newBackend();
  const { owner } = await team(t);
  await expect(owner.as.mutation(api.staff.setRole, { staffId: owner.staffId, role: "viewer" })).rejects.toThrow(
    /not found/,
  );
  await expect(owner.as.mutation(api.staff.remove, { staffId: owner.staffId })).rejects.toThrow(/not found/);
  expect(await owner.as.query(api.staff.status, {})).toMatchObject({ role: "owner" });
});

test("the owner removes staff", async () => {
  const t = newBackend();
  const { owner } = await team(t);
  await owner.as.mutation(api.staff.add, { who: "leaving", email: "leaving@example.com", role: "viewer" });
  const row = await t.run((ctx) =>
    ctx.db
      .query("staff")
      .withIndex("by_invite", (q) => q.eq("invite", "leaving"))
      .unique(),
  );
  await owner.as.mutation(api.staff.remove, { staffId: row!._id });
  expect(await t.run((ctx) => ctx.db.get(row!._id))).toBeNull();
  const log = await t.run((ctx) => ctx.db.query("staffAudit").collect());
  expect(log.at(-1)).toMatchObject({ action: "staff.remove", details: "leaving (leaving@example.com)" });
});

test("People shows roles, and who can manage each row", async () => {
  const t = newBackend();
  const { owner, admin, editor, viewer, legacy } = await team(t);

  const asOwner = await owner.as.query(api.staff.people, {});
  expect(asOwner.canEdit).toBe(true);
  const byId = new Map(asOwner.people.map((p) => [p.staffId, p]));
  expect(byId.get(owner.staffId)).toMatchObject({ role: "owner", isMe: true, canManage: false });
  expect(byId.get(admin.staffId)).toMatchObject({ role: "admin", canManage: true });
  expect(byId.get(editor.staffId)).toMatchObject({ role: "editor", canManage: true });
  expect(byId.get(viewer.staffId)).toMatchObject({ role: "viewer", canManage: true });
  expect(byId.get(legacy.staffId)).toMatchObject({ role: "editor", canManage: true });

  // Admins manage everyone but the owner and themselves.
  const asAdmin = await admin.as.query(api.staff.people, {});
  expect(asAdmin.canEdit).toBe(true);
  expect(asAdmin.people.filter((p) => p.canManage).map((p) => p.staffId).sort()).toEqual(
    [editor.staffId, viewer.staffId, legacy.staffId].sort(),
  );

  const asEditor = await editor.as.query(api.staff.people, {});
  expect(asEditor.canEdit).toBe(false);
  expect(asEditor.people.every((p) => !p.canManage)).toBe(true);
});

test("editors and viewers see their own email, not other staff members'", async () => {
  const t = newBackend();
  const { owner, admin, editor, viewer } = await team(t);
  await owner.as.mutation(api.staff.add, { who: "pending", email: "pending@example.com", role: "viewer" });

  for (const [person, own] of [
    [editor, "6000@example.com"],
    [viewer, "3000@example.com"],
  ] as const) {
    const { people } = await person.as.query(api.staff.people, {});
    expect(people.find((p) => p.isMe)?.email).toBe(own);
    expect(people.filter((p) => !p.isMe).every((p) => p.email === null)).toBe(true);
  }
  for (const person of [admin, owner]) {
    const { people } = await person.as.query(api.staff.people, {});
    expect(people.every((p) => p.email !== null)).toBe(true);
  }

  // The audit log hides emails from editors and viewers, and shows them to admins and the owner.
  const page = { paginationOpts: { numItems: 10, cursor: null } };
  for (const person of [editor, viewer]) {
    const log = await person.as.query(api.staff.auditLog, page);
    expect(log.page.map((r) => r.details)).toEqual(["pending (email hidden) as viewer"]);
  }
  for (const person of [admin, owner]) {
    const log = await person.as.query(api.staff.auditLog, page);
    expect(log.page.map((r) => r.details)).toEqual(["pending (pending@example.com) as viewer"]);
  }
});
