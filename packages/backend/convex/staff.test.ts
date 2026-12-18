/**
 * Staff roles: viewers see the staff area and change nothing, admins also
 * change limits and retry feedback, and the owner also manages staff, their
 * roles and AI spend. A staff row with no role is an admin.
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
  role: "admin" | "viewer" | undefined,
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
  };
}

const auditActions = (t: Backend) =>
  t.run(async (ctx) => (await ctx.db.query("staffAudit").collect()).map((r) => r.action));

const setLimit = { key: "summariesPerDay", value: 12 };

test("status says what each role can do", async () => {
  const t = newBackend();
  const { owner, admin, viewer, legacy } = await team(t);
  expect(await owner.as.query(api.staff.status, {})).toMatchObject({ role: "owner", canChange: true, managesStaff: true });
  expect(await admin.as.query(api.staff.status, {})).toMatchObject({ role: "admin", canChange: true, managesStaff: false });
  expect(await legacy.as.query(api.staff.status, {})).toMatchObject({ role: "admin", canChange: true, managesStaff: false });
  expect(await viewer.as.query(api.staff.status, {})).toMatchObject({
    role: "viewer",
    canChange: false,
    managesStaff: false,
    needsCode: false,
  });
  const notSetUp = await addStaff(t, "5000", "viewer", false);
  expect(await notSetUp.as.query(api.staff.status, {})).toMatchObject({ role: "viewer", ready: false, needsCode: true });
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

test("admins, staff from before roles, and the owner change limits", async () => {
  const t = newBackend();
  const { owner, admin, legacy } = await team(t);
  await admin.as.mutation(api.staff.setLimit, setLimit);
  await legacy.as.mutation(api.staff.setLimit, { ...setLimit, value: 13 });
  await owner.as.mutation(api.staff.setLimit, { ...setLimit, value: 14 });
  const [row] = await t.run((ctx) => ctx.db.query("limitOverrides").collect());
  expect(row).toMatchObject({ key: "summariesPerDay", value: 14, updatedBy: "owner" });
  expect(await auditActions(t)).toEqual(["limit.update", "limit.update", "limit.update"]);
});

test("admins get past the role check to retry feedback", async () => {
  const t = newBackend();
  const { admin } = await team(t);
  // Linear isn't set up in tests, so getting this far is the role check passing.
  await expect(admin.as.mutation(api.staff.retryFeedback, {})).rejects.toThrow(/Linear isn't set up/);
});

test("only the owner manages staff, roles and AI spend", async () => {
  const t = newBackend();
  const { admin, viewer, legacy } = await team(t);
  for (const person of [admin, viewer]) {
    const denied = /Only Otto's owner/;
    await expect(
      person.as.mutation(api.staff.add, { who: "newperson", email: "new@example.com", role: "viewer" }),
    ).rejects.toThrow(denied);
    await expect(person.as.mutation(api.staff.newSetupCode, { staffId: legacy.staffId })).rejects.toThrow(denied);
    await expect(person.as.mutation(api.staff.setRole, { staffId: legacy.staffId, role: "viewer" })).rejects.toThrow(
      denied,
    );
    await expect(person.as.mutation(api.staff.remove, { staffId: legacy.staffId })).rejects.toThrow(denied);
    await expect(person.as.mutation(api.staff.setAiBudget, { monthlyBudget: 10 })).rejects.toThrow(denied);
    await expect(
      person.as.mutation(api.staff.setAiChoice, { feature: "aiAnswer", model: "claude-opus-5-5", effort: "high" }),
    ).rejects.toThrow(denied);
  }
  expect((await t.run((ctx) => ctx.db.get(legacy.staffId)))?.role).toBeUndefined();
  expect(await auditActions(t)).toEqual([]);
});

test("the owner adds staff with a role; admin when none is given", async () => {
  const t = newBackend();
  const { owner } = await team(t);
  await owner.as.mutation(api.staff.add, { who: "newviewer", email: "nv@example.com", role: "viewer" });
  await owner.as.mutation(api.staff.add, { who: "newadmin", email: "na@example.com" });
  const rows = await t.run((ctx) => ctx.db.query("staff").collect());
  expect(rows.find((r) => r.invite === "newviewer")?.role).toBe("viewer");
  expect(rows.find((r) => r.invite === "newadmin")?.role).toBe("admin");
  const log = await t.run((ctx) => ctx.db.query("staffAudit").collect());
  expect(log.map((r) => r.details)).toEqual(["newviewer (nv@example.com) as viewer", "newadmin (na@example.com) as admin"]);
});

test("the owner changes roles, and the change goes in the audit log", async () => {
  const t = newBackend();
  const { owner, admin, viewer } = await team(t);
  await owner.as.mutation(api.staff.setRole, { staffId: viewer.staffId, role: "admin" });
  await owner.as.mutation(api.staff.setRole, { staffId: admin.staffId, role: "viewer" });
  // No change, no log.
  await owner.as.mutation(api.staff.setRole, { staffId: admin.staffId, role: "viewer" });

  expect(await viewer.as.query(api.staff.status, {})).toMatchObject({ role: "admin", canChange: true });
  expect(await admin.as.query(api.staff.status, {})).toMatchObject({ role: "viewer", canChange: false });
  await expect(admin.as.mutation(api.staff.setLimit, setLimit)).rejects.toThrow(/Viewers can't change that/);
  await viewer.as.mutation(api.staff.setLimit, setLimit);

  const log = await t.run((ctx) => ctx.db.query("staffAudit").collect());
  expect(log.filter((r) => r.action === "staff.role").map((r) => r.details)).toEqual([
    "3000: viewer → admin",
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

test("People shows roles, and who can change them", async () => {
  const t = newBackend();
  const { owner, admin, viewer, legacy } = await team(t);

  const asOwner = await owner.as.query(api.staff.people, {});
  expect(asOwner.canEdit).toBe(true);
  const byId = new Map(asOwner.people.map((p) => [p.staffId, p]));
  expect(byId.get(owner.staffId)).toMatchObject({ role: "owner", isMe: true, canChangeRole: false });
  expect(byId.get(admin.staffId)).toMatchObject({ role: "admin", canChangeRole: true, email: "2000@example.com" });
  expect(byId.get(viewer.staffId)).toMatchObject({ role: "viewer", canChangeRole: true });
  expect(byId.get(legacy.staffId)).toMatchObject({ role: "admin", canChangeRole: true });

  const asAdmin = await admin.as.query(api.staff.people, {});
  expect(asAdmin.canEdit).toBe(false);
  expect(asAdmin.people.every((p) => !p.canChangeRole)).toBe(true);
  expect(asAdmin.people.every((p) => p.email !== null)).toBe(true);
});

test("viewers see their own email, not other staff members'", async () => {
  const t = newBackend();
  const { owner, viewer } = await team(t);
  await owner.as.mutation(api.staff.add, { who: "pending", email: "pending@example.com", role: "viewer" });

  const { people } = await viewer.as.query(api.staff.people, {});
  expect(people.find((p) => p.isMe)?.email).toBe("3000@example.com");
  expect(people.filter((p) => !p.isMe).map((p) => p.email)).toEqual(people.filter((p) => !p.isMe).map(() => null));

  // The audit log hides emails from viewers, and shows them to admins and the owner.
  const page = { paginationOpts: { numItems: 10, cursor: null } };
  const forViewer = await viewer.as.query(api.staff.auditLog, page);
  expect(forViewer.page.map((r) => r.details)).toEqual(["pending (email hidden) as viewer"]);
  const forOwner = await owner.as.query(api.staff.auditLog, page);
  expect(forOwner.page.map((r) => r.details)).toEqual(["pending (pending@example.com) as viewer"]);
});
