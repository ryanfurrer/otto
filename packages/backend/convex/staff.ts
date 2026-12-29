/**
 * The Otto staff area: limits, staff and usage across every server.
 *
 * Who's in: the owner (OTTO_OWNER_DISCORD_ID) and the staff they and admins
 * add. The first time, each sets an email and password while signed in with
 * Discord; staff also need a one-time setup code from an admin or the owner. After that, signing
 * in with Discord or with the email and password both get them in (the
 * password belongs to the same account; see `signInWithUsernamePassword` in
 * auth.ts, where the email is the username).
 *
 * What each can do depends on their role (`StaffRole`): every query is open
 * to all staff, and each mutation names the role it needs.
 */
import { customMutation, customQuery } from "convex-helpers/server/customFunctions";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { aiSettings, monthSpend } from "./aiUsage";
import {
  AI_CHOICE_DEFAULTS,
  AI_EFFORTS,
  AI_FEATURES,
  AI_MODELS,
  BUDGET_ALERT_SHARE,
  formatUsd,
  spendMonth,
  vAiEffort,
  vAiModel,
  type AiChoiceFeature,
} from "./lib/aiCost";
import { audit } from "./lib/audit";
import { claudeConfigured } from "./lib/claude";
import { optionalEnv } from "./lib/env";
import { botMutation, fail, getGuild } from "./lib/functions";
import { isLimitKey, isOwner, LIMIT_KEYS, LIMITS, limit } from "./lib/limits";
import { bucketForDate, localDate, parseDate } from "./lib/periods";
import { KEPT_DAYS, MAX_THEMES, MIN_VERSION_VOTES, REVIEW_MAX, type ReviewOutcome } from "./lib/keptAnswers";
import { countOutcome, deleteKept } from "./lib/keptStore";
import { linearConfig } from "./lib/linear";
import { FEATURE_AREAS, RATING_AREAS, type RatingArea } from "./lib/ratings";
import { countUse, usageDay } from "./lib/usage";

/** Same as Convex Auth's default for its password methods. */
const MIN_PASSWORD_LENGTH = 10;
const CODE_TTL_MS = 24 * 60 * 60 * 1000;
/** No 0/O, 1/I/L: easy to read out. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/**
 * What someone can do in the staff area, each role able to do everything the
 * one before it can:
 * - viewer: sees every staff page, changes nothing.
 * - editor: also changes limits, retries feedback and reviews Not-useful answers. A staff row with no
 *   role is an editor, which is what every staff member could do before roles.
 * - admin: also adds and removes staff, makes setup codes and changes roles,
 *   for everyone but the owner and never their own role.
 * - owner: also picks AI models and the budget, and skips limits. One person,
 *   OTTO_OWNER_DISCORD_ID.
 */
export type StaffRole = "viewer" | "editor" | "admin" | "owner";
const RANK: Record<StaffRole, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };
/** The roles admins and the owner give out. Nobody is made the owner. */
const vGivenRole = v.union(v.literal("viewer"), v.literal("editor"), v.literal("admin"));
/** What a staff row with no role gets: what every staff member could do before roles. */
const NO_ROLE: StaffRole = "editor";
/** New staff, when the person adding them doesn't pick. */
const DEFAULT_ROLE = "editor" as const;

/** Who adds and removes staff and changes their roles. */
const MANAGES_STAFF: StaffRole = "admin";
/** Who sees other staff members' emails. */
const SEES_EMAILS: StaffRole = "admin";

const DENIED: Record<Exclude<StaffRole, "viewer">, string> = {
  editor: "Viewers can't change that. Ask an admin to make you an editor.",
  admin: "Only admins and Otto's owner can do that.",
  owner: "Only Otto's owner can do that.",
};

const atLeast = (role: StaffRole, need: StaffRole) => RANK[role] >= RANK[need];

/** An invite waiting for this Discord account: by user id, or by username. */
async function inviteFor(ctx: QueryCtx, user: Doc<"users">) {
  for (const key of [user.discordId, user.username.toLowerCase()]) {
    const row = await ctx.db
      .query("staff")
      .withIndex("by_invite", (q) => q.eq("invite", key))
      .first();
    if (row) return row;
  }
  return null;
}

async function whoAmI(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  const user = userId === null ? null : await ctx.db.get(userId);
  if (!user) return null;
  const row =
    (await ctx.db
      .query("staff")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .unique()) ?? (await inviteFor(ctx, user));
  const role: StaffRole | null = isOwner(user.discordId) ? "owner" : row ? (row.role ?? NO_ROLE) : null;
  return { user, row, role, ready: !!role && !!row?.passwordSet };
}

/** Staff-area functions: signed in, staff with at least the `need` role, and set up. */
export async function requireStaff(ctx: QueryCtx, need: StaffRole = "viewer") {
  const me = await whoAmI(ctx);
  if (!me?.role) fail("FORBIDDEN", "This is for Otto staff.");
  if (!me.ready) fail("SETUP", "Set up your staff sign-in first.");
  if (need !== "viewer" && !atLeast(me.role, need)) fail("FORBIDDEN", DENIED[need]);
  return { me: me.user, role: me.role };
}

/** Every staff member, viewers included. */
export const staffQuery = customQuery(query, {
  args: {},
  input: async (ctx) => ({ ctx: await requireStaff(ctx), args: {} }),
});
const editorMutation = customMutation(mutation, {
  args: {},
  input: async (ctx) => ({ ctx: await requireStaff(ctx, "editor"), args: {} }),
});
const ownerMutation = customMutation(mutation, {
  args: {},
  input: async (ctx) => ({ ctx: await requireStaff(ctx, "owner"), args: {} }),
});
const staffManagerMutation = customMutation(mutation, {
  args: {},
  input: async (ctx) => ({ ctx: await requireStaff(ctx, MANAGES_STAFF), args: {} }),
});

/**
 * Editors and viewers see other staff members' names but not their emails: an
 * email is half a sign-in, and only staff managers need them. Their own shows.
 */
const EMAIL = /[^\s@()]+@[^\s@()]+\.[^\s@()]+/g;
const hideEmails = (text: string) => text.replace(EMAIL, "email hidden");

export async function staffLog(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  details?: string,
) {
  await ctx.db.insert("staffAudit", { actorId, action, details, at: Date.now() });
}

async function sha256(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Codes are typed by hand: ignore case, spaces and the dash. */
const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

function normalizeEmail(email: string) {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 100) fail("INVALID", "Enter a valid email.");
  return clean;
}

function passwordMessage(error: { error: string; minimumLength?: number; maximumLength?: number }) {
  switch (error.error) {
    case "PASSWORD_TOO_SHORT":
      return `Use at least ${error.minimumLength ?? MIN_PASSWORD_LENGTH} characters.`;
    case "PASSWORD_TOO_LONG":
      return `Use at most ${error.maximumLength} characters.`;
    case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
      return "Take the spaces off the start and end.";
    case "PASSWORD_TOO_COMMON":
      return "That password is too common. Pick another.";
    default:
      return "That password doesn't work. Pick another.";
  }
}

// ------------------------------------------------------------ signing in

/** Where the signed-in person stands with the staff area. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    const me = await whoAmI(ctx);
    if (!me?.role) return null;
    return {
      role: me.role,
      ready: me.ready,
      email: me.row?.email ?? null,
      /** Staff who haven't set up need a code; the owner doesn't. */
      needsCode: me.role !== "owner" && !me.ready,
      /** Whether they can change limits and retry feedback. */
      canChange: atLeast(me.role, "editor"),
      /** Whether they add and remove staff and change roles. */
      managesStaff: atLeast(me.role, MANAGES_STAFF),
    };
  },
});

/**
 * Set your staff email and password, or change them later. The first time,
 * staff give the setup code from an admin or the owner (and must be signed in with
 * Discord to have reached this); the owner never needs one.
 */
export const setUp = mutation({
  args: { email: v.string(), password: v.string(), code: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ ok: true } | { ok: false; message: string }> => {
    const me = await whoAmI(ctx);
    if (!me?.role) fail("FORBIDDEN", "This is for Otto staff.");
    const email = normalizeEmail(args.email);

    const row = me.row;
    // A first setup needs a setup code. Once set up, staff can already get
    // in with Discord alone, so changing the email or password needs nothing more.
    if (me.role !== "owner" && !row?.passwordSet) {
      if (!row?.setupCodeHash || !row.setupExpiresAt || row.setupExpiresAt < Date.now()) {
        return { ok: false, message: "Your setup code has expired. Ask an admin for a new one." };
      }
      if ((await sha256(normalizeCode(args.code ?? ""))) !== row.setupCodeHash) {
        return { ok: false, message: "That setup code isn't right. Check it and try again." };
      }
      if (row.email !== email) {
        return { ok: false, message: "Use the email you were added with." };
      }
    }

    const taken = await ctx.db
      .query("staff")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    if (taken && taken._id !== row?._id) return { ok: false, message: "Another staff member uses that email." };

    const named = await ctx.runMutation(components.authUsername.public.setUsername, {
      userId: me.user._id,
      username: email,
    });
    if (!named.success) return { ok: false, message: "That email can't be used. Try another." };

    // Safe: this is the signed-in user, checked above (and by setup code for staff).
    const set = await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword, {
      userId: me.user._id,
      password: args.password,
      minimumLength: MIN_PASSWORD_LENGTH,
    });
    if (!set.success) {
      // Undo the username so a half-done setup can't be signed in to.
      if (!me.row?.passwordSet) {
        await ctx.runMutation(components.authUsername.public.deleteUsername, { userId: me.user._id });
      }
      return { ok: false, message: passwordMessage(set.userError) };
    }

    if (row) {
      // An invite becomes theirs here.
      await ctx.db.patch(row._id, {
        userId: me.user._id,
        discordId: me.user.discordId,
        invite: undefined,
        email,
        passwordSet: true,
        setupCodeHash: undefined,
        setupExpiresAt: undefined,
      });
    } else {
      await ctx.db.insert("staff", {
        userId: me.user._id,
        discordId: me.user.discordId,
        email,
        passwordSet: true,
        addedBy: me.user.discordId,
        addedAt: Date.now(),
      });
    }
    await staffLog(ctx, me.user.discordId, "staff.setup", me.row?.passwordSet ? "changed their sign-in" : undefined);
    return { ok: true };
  },
});

/** Convex Auth asks for this; staff accounts are only made by `setUp`. */
export const refusePasswordSignUp = internalMutation({
  args: { method: v.object({ name: v.literal("usernamePassword"), profile: v.object({}) }) },
  returns: v.id("users"),
  handler: async (): Promise<Id<"users">> => {
    fail("FORBIDDEN", "Staff sign-in is set up from the staff area.");
  },
});

// ------------------------------------------------------------ staff

async function profileFor(ctx: QueryCtx, discordId: string) {
  const profile = await ctx.db
    .query("discordUsers")
    .withIndex("by_userId", (q) => q.eq("userId", discordId))
    .unique();
  return { name: profile?.displayName ?? discordId, username: profile?.username, avatarUrl: profile?.avatarUrl };
}

/** A staff member's role; the owner's row says owner whatever it holds. */
const roleOf = (row: Doc<"staff">): StaffRole => (isOwner(row.discordId) ? "owner" : (row.role ?? NO_ROLE));

/** A name for the audit log: their Discord name, or the username they were invited by. */
async function nameOf(ctx: QueryCtx, row: Doc<"staff">) {
  return row.discordId ? (await profileFor(ctx, row.discordId)).name : (row.invite ?? "someone invited");
}

export const people = staffQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("staff").take(200);
    const manages = atLeast(ctx.role, MANAGES_STAFF);
    const seesEmails = atLeast(ctx.role, SEES_EMAILS);
    const list = await Promise.all(
      rows.map(async (row) => {
        const isMe = row.userId === ctx.me._id;
        const role = roleOf(row);
        return {
          staffId: row._id,
          /** `null` for an editor or viewer looking at someone else. */
          email: seesEmails || isMe ? row.email : null,
          role,
          isMe,
          /** Their role, setup codes and removal. Never your own row, and never the owner's. */
          canManage: manages && !isMe && role !== "owner",
          ready: row.passwordSet,
          /** Hasn't signed in with Discord since they were added. */
          invited: !row.discordId,
          codeExpiresAt: row.setupCodeHash && row.setupExpiresAt ? row.setupExpiresAt : null,
          isOwner: role === "owner",
          ...(row.discordId
            ? await profileFor(ctx, row.discordId)
            : { name: row.invite ?? "Invited", username: undefined, avatarUrl: undefined }),
        };
      }),
    );
    return {
      canEdit: manages,
      people: list.sort((a, b) => Number(b.isOwner) - Number(a.isOwner) || a.name.localeCompare(b.name)),
    };
  },
});

async function setCode(ctx: MutationCtx, row: Doc<"staff">) {
  const code = newCode();
  await ctx.db.patch(row._id, { setupCodeHash: await sha256(normalizeCode(code)), setupExpiresAt: Date.now() + CODE_TTL_MS });
  return code;
}

/** Discord user ids are 17 to 20 digits; usernames are 2 to 32 of a-z, 0-9, _ and . */
const DISCORD_ID = /^\d{17,20}$/;
const DISCORD_USERNAME = /^[a-z0-9_.]{2,32}$/;

/**
 * Add someone as staff by Discord username or id. If they've signed in to
 * the dashboard before, the row is theirs now; if not, it's an invite that
 * becomes theirs when they sign in with that Discord account. Returns their
 * setup code, shown once.
 */
export const add = staffManagerMutation({
  /** `role` is editor when left out. */
  args: { who: v.string(), email: v.string(), role: v.optional(vGivenRole) },
  handler: async (ctx, args): Promise<{ code: string }> => {
    const who = args.who.trim().replace(/^@/, "").toLowerCase();
    if (!DISCORD_ID.test(who) && !DISCORD_USERNAME.test(who)) {
      fail("INVALID", "Enter a Discord username or user ID.");
    }
    if (isOwner(who)) fail("INVALID", "That's Otto's owner, who already has access.");
    const user =
      (await ctx.db
        .query("users")
        .withIndex("by_discordId", (q) => q.eq("discordId", who))
        .unique()) ??
      (await ctx.db
        .query("users")
        .withIndex("by_username", (q) => q.eq("username", who))
        .first());
    if (user && isOwner(user.discordId)) fail("INVALID", "That's Otto's owner, who already has access.");

    const existing = user
      ? await ctx.db
          .query("staff")
          .withIndex("by_user", (q) => q.eq("userId", user._id))
          .unique()
      : null;
    const invited = await ctx.db
      .query("staff")
      .withIndex("by_invite", (q) => q.eq("invite", who))
      .first();
    if (existing) fail("DUPLICATE", "They're already staff.");
    if (invited) fail("DUPLICATE", "They're already invited.");

    const email = normalizeEmail(args.email);
    const taken = await ctx.db
      .query("staff")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    if (taken) fail("DUPLICATE", "Another staff member uses that email.");

    const role = args.role ?? DEFAULT_ROLE;
    const id = await ctx.db.insert("staff", {
      ...(user ? { userId: user._id, discordId: user.discordId } : { invite: who }),
      email,
      passwordSet: false,
      role,
      addedBy: ctx.me.discordId,
      addedAt: Date.now(),
    });
    const code = await setCode(ctx, (await ctx.db.get(id))!);
    await staffLog(ctx, ctx.me.discordId, "staff.add", `${user?.username ?? who} (${email}) as ${role}`);
    return { code };
  },
});

/** Someone else's staff row: never the owner's, and never your own. */
async function otherStaff(ctx: QueryCtx & { me: Doc<"users"> }, staffId: Id<"staff">, own: string) {
  const row = await ctx.db.get(staffId);
  if (!row || isOwner(row.discordId)) fail("NOT_FOUND", "Staff member not found.");
  if (row.userId === ctx.me._id) fail("FORBIDDEN", own);
  return row;
}

/** A new setup code, for a first setup or a forgotten password. Cancels the old one. */
export const newSetupCode = staffManagerMutation({
  args: { staffId: v.id("staff") },
  handler: async (ctx, { staffId }): Promise<{ code: string }> => {
    const row = await otherStaff(ctx, staffId, "Change your own password under Your sign-in instead.");
    const code = await setCode(ctx, row);
    await staffLog(ctx, ctx.me.discordId, "staff.code", `${await nameOf(ctx, row)} (${row.email})`);
    return { code };
  },
});

/** Make someone a viewer, an editor or an admin. Not your own role, and never the owner's. */
export const setRole = staffManagerMutation({
  args: { staffId: v.id("staff"), role: vGivenRole },
  handler: async (ctx, { staffId, role }) => {
    const row = await otherStaff(ctx, staffId, "You can't change your own role.");
    const before = roleOf(row);
    if (before === role) return;
    await ctx.db.patch(row._id, { role });
    await staffLog(ctx, ctx.me.discordId, "staff.role", `${await nameOf(ctx, row)}: ${before} → ${role}`);
  },
});

/** Take someone off staff. Their email and password stop working. */
export const remove = staffManagerMutation({
  args: { staffId: v.id("staff") },
  handler: async (ctx, { staffId }) => {
    const row = await otherStaff(ctx, staffId, "You can't remove yourself. Ask another admin or Otto's owner.");
    if (row.userId) {
      await ctx.runMutation(components.authUsername.public.deleteUsername, { userId: row.userId });
    }
    await ctx.db.delete(staffId);
    await staffLog(ctx, ctx.me.discordId, "staff.remove", `${await nameOf(ctx, row)} (${row.email})`);
  },
});

// ------------------------------------------------------------ limits

/** Every limit: its built-in default, the staff-set default, and per-server overrides. */
export const limits = staffQuery({
  args: {},
  handler: async (ctx) => {
    const overrides = await ctx.db.query("limitOverrides").take(2000);
    const guilds = new Map<string, { name: string; iconUrl?: string }>();
    for (const o of overrides) {
      if (o.guildId && !guilds.has(o.guildId)) {
        const guild = await getGuild(ctx, o.guildId);
        guilds.set(o.guildId, { name: guild?.name ?? o.guildId, iconUrl: guild?.iconUrl });
      }
    }
    return LIMIT_KEYS.map((key) => {
      const def = LIMITS[key];
      const mine = overrides.filter((o) => o.key === key);
      return {
        key,
        group: def.group,
        label: def.label,
        help: def.help,
        builtIn: def.default,
        unit: def.unit,
        min: def.min,
        max: def.max,
        perServer: def.perServer,
        value: mine.find((o) => !o.guildId)?.value ?? def.default,
        servers: mine
          .filter((o) => o.guildId)
          .map((o) => ({ guildId: o.guildId!, ...guilds.get(o.guildId!)!, value: o.value }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
  },
});

/** Servers to pick from when adding a per-server override. */
export const findServers = staffQuery({
  args: { search: v.string() },
  handler: async (ctx, { search }) => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    const guilds = await ctx.db.query("guilds").take(2000);
    return guilds
      .filter((g) => g.active && (g.name.toLowerCase().includes(term) || g.guildId === term))
      .slice(0, 20)
      .map((g) => ({ guildId: g.guildId, name: g.name, iconUrl: g.iconUrl }));
  },
});

/**
 * Change a limit for every server (no `guildId`) or one server. `value: null`
 * goes back: a server to the default, the default to Otto's built-in one.
 */
export const setLimit = editorMutation({
  args: { key: v.string(), guildId: v.optional(v.string()), value: v.union(v.number(), v.null()) },
  handler: async (ctx, { key, guildId, value }) => {
    if (!isLimitKey(key)) fail("INVALID", "Unknown limit.");
    const def = LIMITS[key];
    if (guildId && !def.perServer) fail("INVALID", "This limit is the same in every server.");
    if (guildId && !(await getGuild(ctx, guildId))) fail("NOT_FOUND", "Server not found.");
    if (value !== null && (!Number.isInteger(value) || value < def.min || value > def.max)) {
      fail("INVALID", `Pick a whole number from ${def.min} to ${def.max}.`);
    }
    const before = await limit(ctx, key, guildId);
    const existing = await ctx.db
      .query("limitOverrides")
      .withIndex("by_key_guild", (q) => q.eq("key", key).eq("guildId", guildId))
      .unique();
    if (value === null) {
      if (existing) await ctx.db.delete(existing._id);
    } else if (existing) {
      await ctx.db.patch(existing._id, { value, updatedBy: ctx.me.discordId, updatedAt: Date.now() });
    } else {
      await ctx.db.insert("limitOverrides", { key, guildId, value, updatedBy: ctx.me.discordId, updatedAt: Date.now() });
    }
    const after = await limit(ctx, key, guildId);
    const where = guildId ? ((await getGuild(ctx, guildId))?.name ?? guildId) : "every server";
    const change =
      before === after
        ? `${def.label} (${where}): set to ${after}`
        : `${def.label} (${where}): ${before} → ${after}${value === null ? " (back to default)" : ""}`;
    await staffLog(ctx, ctx.me.discordId, "limit.update", change);
    // A server's own audit log shows changes to its limits too.
    if (guildId) {
      const what = before === after ? `set to ${after}` : `${before} → ${after}`;
      await audit(ctx, guildId, { discordId: ctx.me.discordId, source: "dashboard" }, "limit.update", `${def.label}: ${what} (by Otto staff)`);
    }
  },
});

/** Everything changed in the staff area, newest first, a page at a time. */
export const auditLog = staffQuery({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const result = await ctx.db
      .query("staffAudit")
      .withIndex("by_at")
      .order("desc")
      .paginate({ ...paginationOpts, numItems: Math.min(paginationOpts.numItems, 100) });
    const actors = new Map(
      await Promise.all(
        [...new Set(result.page.map((r) => r.actorId))].map(async (id) => [id, await profileFor(ctx, id)] as const),
      ),
    );
    return {
      ...result,
      page: result.page.map((r) => ({
        id: r._id,
        action: r.action,
        details: r.details && !atLeast(ctx.role, SEES_EMAILS) ? hideEmails(r.details) : r.details,
        at: r.at,
        actor: actors.get(r.actorId)!,
      })),
    };
  },
});

// ------------------------------------------------------------ home

const DAY_MS = 86_400_000;
/** Per-server daily caps worth flagging on Home when a server reaches them. */
const DAILY_CAPS = [
  { key: "summariesPerDay", table: "summaryUsage", what: "AI summary" },
  { key: "aiSuggestionsPerDay", table: "aiHelperUsage", what: "AI suggestion" },
] as const;

/**
 * The staff Home page: what needs someone (feedback stuck on its way to
 * Linear, servers at a daily cap, staff who haven't set up sign-in), the last
 * 7 days in numbers, and the servers that added Otto most recently.
 */
export const home = staffQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();

    const waiting = await ctx.db
      .query("feedback")
      .withIndex("by_state", (q) => q.eq("state", "waiting"))
      .take(100);
    const linearReady = !!optionalEnv("LINEAR_API_KEY") && !!optionalEnv("LINEAR_TEAM_ID");
    const feedback =
      waiting.length === 0
        ? null
        : {
            count: waiting.length,
            oldestAt: Math.min(...waiting.map((f) => f.createdAt)),
            error: linearReady ? (waiting.find((f) => f.error)?.error ?? null) : "Linear isn't set up yet.",
            canRetry: linearReady,
          };

    // Servers that reached a daily cap in the last 24 hours.
    const atCap: { guildId: string; name: string; iconUrl?: string; what: string; limitKey: string; used: number; cap: number }[] = [];
    for (const cap of DAILY_CAPS) {
      const rows = await ctx.db
        .query(cap.table)
        .withIndex("by_at", (q) => q.gt("at", now - DAY_MS))
        .take(20_000);
      const perGuild = new Map<string, number>();
      for (const row of rows) perGuild.set(row.guildId, (perGuild.get(row.guildId) ?? 0) + 1);
      for (const [guildId, used] of perGuild) {
        const max = await limit(ctx, cap.key, guildId);
        if (used < max) continue;
        const guild = await getGuild(ctx, guildId);
        atCap.push({ guildId, name: guild?.name ?? guildId, iconUrl: guild?.iconUrl, what: cap.what, limitKey: cap.key, used, cap: max });
      }
    }

    const staffRows = await ctx.db.query("staff").take(200);
    const notSetUp = await Promise.all(
      staffRows
        .filter((row) => !row.passwordSet)
        .map(async (row) => ({
          staffId: row._id,
          name: row.discordId
            ? (await profileFor(ctx, row.discordId)).name
            : (row.invite ?? (atLeast(ctx.role, SEES_EMAILS) ? row.email : "Someone invited")),
          codeExpiresAt: row.setupCodeHash && row.setupExpiresAt ? row.setupExpiresAt : null,
        })),
    );

    // The last 7 UTC days, oldest first, like the Usage page.
    const days = Array.from({ length: 7 }, (_, i) => usageDay(now - (6 - i) * DAY_MS));
    const usage = await ctx.db
      .query("usageDaily")
      .withIndex("by_day_feature", (q) => q.gte("day", days[0]))
      .take(5000);
    const series = (match: (feature: string) => boolean) =>
      days.map((day) => usage.filter((u) => u.day === day && match(u.feature)).reduce((a, u) => a + u.count, 0));

    const guilds = (await ctx.db.query("guilds").take(10_000)).filter((g) => g.active);
    const newest = [...guilds].sort((a, b) => b._creationTime - a._creationTime);

    return {
      now,
      feedback,
      atCap,
      notSetUp,
      days,
      servers: { count: guilds.length, addedThisWeek: guilds.filter((g) => g._creationTime > now - 7 * DAY_MS).length },
      // Features are what Otto did; commands, apps and mentions are how people asked (see the Usage page).
      did: series((f) => !/^(command|app|mention):/.test(f)),
      summaries: series((f) => f === "summary" || f === "scheduled summary"),
      suggestions: series((f) => f === "ai suggestion"),
      newestServers: newest.slice(0, 5).map((g) => ({ guildId: g.guildId, name: g.name, iconUrl: g.iconUrl, addedAt: g._creationTime })),
    };
  },
});

/** Send feedback that's waiting for Linear now, instead of at the next hourly try. */
export const retryFeedback = editorMutation({
  args: {},
  handler: async (ctx) => {
    if (!optionalEnv("LINEAR_API_KEY") || !optionalEnv("LINEAR_TEAM_ID")) {
      fail("LINEAR", "Linear isn't set up. Set LINEAR_API_KEY and LINEAR_TEAM_ID on the deployment.");
    }
    await ctx.scheduler.runAfter(0, internal.feedback.sendWaiting, {});
  },
});

// ------------------------------------------------------------ usage

/** Per-feature counts for today, the last 7 days and the last 30, plus each day for 30 days. */
export const usage = staffQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const days = Array.from({ length: 30 }, (_, i) => usageDay(now - (29 - i) * 86_400_000));
    const rows = await ctx.db
      .query("usageDaily")
      .withIndex("by_day_feature", (q) => q.gte("day", days[0]))
      .take(5000);
    const byFeature = new Map<string, number[]>();
    for (const row of rows) {
      const i = days.indexOf(row.day);
      if (i < 0) continue;
      const series = byFeature.get(row.feature) ?? new Array<number>(30).fill(0);
      series[i] += row.count;
      byFeature.set(row.feature, series);
    }
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    return {
      days,
      features: [...byFeature.entries()]
        .map(([feature, daily]) => ({
          feature,
          today: daily[29],
          week: sum(daily.slice(23)),
          month: sum(daily),
          daily,
        }))
        .sort((a, b) => b.month - a.month || a.feature.localeCompare(b.feature)),
    };
  },
});

// ------------------------------------------------------------ AI models and spend

const AI_CHOICE_FEATURES = Object.keys(AI_CHOICE_DEFAULTS) as AiChoiceFeature[];
const MAX_BUDGET = 100_000;

/** The previous calendar month of a YYYY-MM month. */
function monthBefore(month: string) {
  const [year, m] = month.split("-").map(Number);
  return m === 1 ? `${year - 1}-12` : `${year}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * The model and effort for each feature staff can pick for, the monthly budget, and this month's spend.
 * Every staff member sees them; only the owner can change them (`canEdit`).
 */
export const aiSettingsView = staffQuery({
  args: {},
  handler: async (ctx) => {
    const settings = await aiSettings(ctx);
    const month = spendMonth();
    const { total } = await monthSpend(ctx, month);
    return {
      canEdit: ctx.role === "owner",
      /** Whether the deployment has an AI provider key. Every AI feature is off without one. */
      available: claudeConfigured(),
      models: AI_MODELS,
      efforts: AI_EFFORTS,
      features: AI_CHOICE_FEATURES.map((feature) => ({
        feature,
        label: AI_FEATURES[feature],
        ...(settings?.[feature] ?? AI_CHOICE_DEFAULTS[feature]),
        defaults: AI_CHOICE_DEFAULTS[feature],
      })),
      monthlyBudget: settings?.monthlyBudget ?? null,
      month,
      spent: total,
    };
  },
});

async function settingsRow(ctx: MutationCtx) {
  const row = await aiSettings(ctx);
  if (row) return row;
  return (await ctx.db.get(await ctx.db.insert("aiSettings", {})))!;
}

/** Pick the model and effort for feedback write-ups or AI answers. Owner only, since it changes spend. */
export const setAiChoice = ownerMutation({
  args: {
    feature: v.union(v.literal("feedbackWriteUp"), v.literal("aiAnswer")),
    model: vAiModel,
    effort: vAiEffort,
  },
  handler: async (ctx, { feature, model, effort }) => {
    const row = await settingsRow(ctx);
    const before = row[feature] ?? AI_CHOICE_DEFAULTS[feature];
    if (before.model === model && before.effort === effort) return;
    await ctx.db.patch(row._id, { [feature]: { model, effort } });
    await staffLog(
      ctx,
      ctx.me.discordId,
      "ai.model",
      `${AI_FEATURES[feature]}: ${before.model} (${before.effort}) → ${model} (${effort})`,
    );
  },
});

/**
 * Set the monthly AI budget in US dollars, or clear it (`null`) for no alert. A new
 * budget can alert again this month, if spend is already past 70% of it. Owner only.
 */
export const setAiBudget = ownerMutation({
  args: { monthlyBudget: v.union(v.number(), v.null()) },
  handler: async (ctx, { monthlyBudget }) => {
    if (monthlyBudget !== null && (!Number.isFinite(monthlyBudget) || monthlyBudget <= 0 || monthlyBudget > MAX_BUDGET)) {
      fail("INVALID", `Enter an amount above $0 and up to ${formatUsd(MAX_BUDGET)}, or leave it empty.`);
    }
    const budget = monthlyBudget === null ? undefined : Math.round(monthlyBudget * 100) / 100;
    const row = await settingsRow(ctx);
    if (row.monthlyBudget === budget) return;
    await ctx.db.patch(row._id, { monthlyBudget: budget, budgetAlertMonth: undefined });
    const show = (usd: number | undefined) => (usd === undefined ? "none" : formatUsd(usd));
    await staffLog(ctx, ctx.me.discordId, "ai.budget", `Monthly AI budget: ${show(row.monthlyBudget)} → ${show(budget)}`);
  },
});

/** This month's AI spend (America/Chicago calendar month) by feature and model, against the budget. */
export const aiSpend = staffQuery({
  args: {},
  handler: async (ctx) => {
    const settings = await aiSettings(ctx);
    const month = spendMonth();
    const { rows, total } = await monthSpend(ctx, month);
    const lastMonth = await monthSpend(ctx, monthBefore(month));
    return {
      month,
      total,
      lastMonthTotal: lastMonth.total,
      budget: settings?.monthlyBudget ?? null,
      alertShare: BUDGET_ALERT_SHARE,
      alerted: !!settings?.budgetAlertMonth && settings.budgetAlertMonth === month,
      rows: rows
        .map((r) => ({
          feature: r.feature,
          label: AI_FEATURES[r.feature],
          model: r.model,
          calls: r.calls,
          inputTokens: r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens,
          outputTokens: r.outputTokens,
          cost: r.cost,
        }))
        .sort((a, b) => b.cost - a.cost || a.label.localeCompare(b.label)),
    };
  },
});

// ------------------------------------------------------------ ratings

/**
 * How people rate Otto's AI replies (👍 useful, 👎 not useful), per feature,
 * prompt version and model: the last 30 days, this week against the week
 * before, and the latest replies someone found not useful.
 */
export const ratings = staffQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const days = Array.from({ length: 30 }, (_, i) => usageDay(now - (29 - i) * DAY_MS));
    const rows = await ctx.db
      .query("ratingDaily")
      .withIndex("by_day_feature_prompt", (q) => q.gte("day", days[0]))
      .take(5000);
    const groups = new Map<
      string,
      {
        feature: string;
        prompt: string;
        model: string;
        month: Tally;
        week: Tally;
        lastWeek: Tally;
        lastDay: string;
      }
    >();
    for (const row of rows) {
      const i = days.indexOf(row.day);
      if (i < 0) continue;
      const key = `${row.feature}\u0000${row.prompt}\u0000${row.model}`;
      const group = groups.get(key) ?? {
        feature: row.feature,
        prompt: row.prompt,
        model: row.model,
        month: emptyTally(),
        week: emptyTally(),
        lastWeek: emptyTally(),
        lastDay: row.day,
      };
      addTally(group.month, row);
      if (i >= 23) addTally(group.week, row);
      else if (i >= 16) addTally(group.lastWeek, row);
      if (row.day > group.lastDay) group.lastDay = row.day;
      groups.set(key, group);
    }

    const down = await ctx.db
      .query("ratedReplies")
      .withIndex("by_last_down", (q) => q.gt("lastDownAt", 0))
      .order("desc")
      .take(15);
    const guildNames = new Map<string, string>();
    for (const reply of down) {
      if (!guildNames.has(reply.guildId)) {
        guildNames.set(reply.guildId, (await getGuild(ctx, reply.guildId))?.name ?? "A server Otto left");
      }
    }

    return {
      groups: [...groups.values()].sort(
        (a, b) => a.feature.localeCompare(b.feature) || b.lastDay.localeCompare(a.lastDay),
      ),
      notUseful: down.map((reply) => ({
        id: reply._id,
        feature: reply.feature,
        prompt: reply.prompt,
        guildName: guildNames.get(reply.guildId)!,
        url: `https://discord.com/channels/${reply.guildId}/${reply.channelId}/${reply.messageId}`,
        postedAt: reply.postedAt,
        lastDownAt: reply.lastDownAt!,
        up: reply.up,
        down: reply.down,
      })),
    };
  },
});

/** How many weeks the ratings trend shows: 12 unless asked, and never more than 26. */
export const TREND_WEEKS = { standard: 12, max: 26 };
const TREND_TIMEZONE = "America/Chicago";

/** The Monday of each of the last `count` weeks in America/Chicago, oldest first, ending with this week. */
export function trendWeeks(now: number, count: number) {
  const thisWeek = Date.parse(`${bucketForDate("week", localDate(now, TREND_TIMEZONE), "monday")}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) =>
    new Date(thisWeek - (count - 1 - i) * 7 * DAY_MS).toISOString().slice(0, 10),
  );
}

/**
 * The ratings trend: votes per area (summaries, AI answers) for each of the
 * last weeks, Monday to Sunday, so a drop after a prompt or model change
 * shows. A reply's votes count toward the week it was posted, like the day
 * rows they come from. Those rows are UTC days, so a reply posted late on a
 * Sunday evening in Chicago can land in the next week.
 *
 * `changes` are the first day each new prompt version or model shows up in
 * an area, after the first one in range: the version already running when
 * the range starts isn't a change.
 */
export const ratingTrend = staffQuery({
  args: { weeks: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const count = Math.min(TREND_WEEKS.max, Math.max(1, Math.floor(args.weeks ?? TREND_WEEKS.standard)));
    const weeks = trendWeeks(Date.now(), count);
    const weekIndex = new Map(weeks.map((week, i) => [week, i]));
    const rows = await ctx.db
      .query("ratingDaily")
      .withIndex("by_day_feature_prompt", (q) => q.gte("day", weeks[0]))
      .take(5000);

    const tallies = new Map<RatingArea, Tally[]>();
    const versions = new Map<string, { area: RatingArea; prompt: string; model: string; day: string }>();
    for (const row of rows) {
      const date = parseDate(row.day);
      const i = date ? weekIndex.get(bucketForDate("week", date, "monday")) : undefined;
      if (i === undefined) continue;
      const area = FEATURE_AREAS[row.feature];
      const list = tallies.get(area) ?? weeks.map(emptyTally);
      addTally(list[i], row);
      tallies.set(area, list);
      const key = `${area}\u0000${row.prompt}\u0000${row.model}`;
      const seen = versions.get(key);
      if (!seen || row.day < seen.day) versions.set(key, { area, prompt: row.prompt, model: row.model, day: row.day });
    }

    const changes: { area: RatingArea; day: string; week: string; prompt: string; model: string; kind: "model" | "prompt" }[] = [];
    for (const { key } of RATING_AREAS) {
      const list = [...versions.values()].filter((version) => version.area === key).sort((a, b) => a.day.localeCompare(b.day));
      for (let i = 1; i < list.length; i++) {
        const next = list[i];
        if (next.day === list[0].day) continue;
        changes.push({
          area: key,
          day: next.day,
          week: bucketForDate("week", parseDate(next.day)!, "monday"),
          prompt: next.prompt,
          model: next.model,
          kind: next.model === list[i - 1].model ? "prompt" : "model",
        });
      }
    }

    return {
      weeks,
      areas: RATING_AREAS.filter(({ key }) => tallies.has(key)).map(({ key, label }) => ({
        key,
        label,
        weeks: tallies.get(key)!,
      })),
      changes: changes.sort((a, b) => a.day.localeCompare(b.day)),
    };
  },
});

/** How many days of votes the version table reads, and how many kept answers the review queue shows at once. */
const VERSION_DAYS = 90;
const QUEUE_SHOW = 50;

/**
 * Useful rate for each version of the AI answer prompt (its hash, the model
 * and the effort) over the last VERSION_DAYS. A version with fewer than
 * `minVotes` votes has `enough: false`: the page says it's too early instead
 * of showing a rate. Votes are counted per person, so one reply can add more
 * than one.
 */
export const answerVersions = staffQuery({
  args: {},
  handler: async (ctx) => {
    const first = usageDay(Date.now() - (VERSION_DAYS - 1) * DAY_MS);
    const rows = await ctx.db
      .query("ratingDaily")
      .withIndex("by_day_feature_prompt", (q) => q.gte("day", first))
      .take(5000);
    const versions = new Map<
      string,
      { prompt: string; model: string; effort: string | null; firstDay: string; lastDay: string } & Tally
    >();
    for (const row of rows) {
      if (row.feature !== "ai answer") continue;
      const key = `${row.prompt}\u0000${row.model}`;
      const version = versions.get(key) ?? {
        prompt: row.prompt,
        model: row.model,
        effort: row.effort ?? null,
        firstDay: row.day,
        lastDay: row.day,
        ...emptyTally(),
      };
      addTally(version, row);
      version.effort ??= row.effort ?? null;
      if (row.day < version.firstDay) version.firstDay = row.day;
      if (row.day > version.lastDay) version.lastDay = row.day;
      versions.set(key, version);
    }
    return {
      days: VERSION_DAYS,
      minVotes: MIN_VERSION_VOTES,
      versions: [...versions.values()]
        .map((version) => ({ ...version, enough: version.up + version.down >= MIN_VERSION_VOTES }))
        .sort((a, b) => b.lastDay.localeCompare(a.lastDay) || b.firstDay.localeCompare(a.firstDay)),
    };
  },
});

/**
 * The Not-useful AI answers Otto kept for review (see keptAnswers.ts): the
 * weekly review's themes with their answers, then the rest, the ones closest
 * to being deleted first. And how the ones already dealt with ended over the
 * last 30 days (counts only).
 */
export const notUsefulQueue = staffQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const guildNames = new Map<string, string>();
    const toItem = async (row: Doc<"keptAnswers">) => {
      if (!guildNames.has(row.guildId)) {
        guildNames.set(row.guildId, (await getGuild(ctx, row.guildId))?.name ?? "A server Otto left");
      }
      const reply = await ctx.db
        .query("ratedReplies")
        .withIndex("by_message", (q) => q.eq("messageId", row.messageId))
        .unique();
      return {
        id: row._id,
        guildName: guildNames.get(row.guildId)!,
        question: row.question,
        answer: row.answer,
        prompt: row.prompt,
        model: row.model,
        effort: row.effort ?? null,
        keptAt: row.keptAt,
        deleteAt: row.keptAt + KEPT_DAYS * DAY_MS,
        url: reply ? `https://discord.com/channels/${row.guildId}/${reply.channelId}/${row.messageId}` : null,
      };
    };
    const inTheme = (themeId: Id<"answerThemes"> | undefined, limit: number) =>
      ctx.db
        .query("keptAnswers")
        .withIndex("by_theme", (q) => q.eq("themeId", themeId))
        .order("asc")
        .take(limit);

    const themes = [];
    for (const { _id, title, problem, fix } of await ctx.db.query("answerThemes").take(MAX_THEMES)) {
      const items = [];
      for (const row of await inTheme(_id, REVIEW_MAX)) items.push(await toItem(row));
      themes.push({ id: _id, title, problem, fix, items });
    }
    const rows = await inTheme(undefined, QUEUE_SHOW + 1);
    const items = [];
    for (const row of rows.slice(0, QUEUE_SHOW)) items.push(await toItem(row));

    const outcomes = { fixPrompt: 0, savedReply: 0, ignore: 0, expired: 0 };
    const days = await ctx.db
      .query("keptAnswerOutcomes")
      .withIndex("by_day", (q) => q.gte("day", usageDay(now - 29 * DAY_MS)))
      .take(40);
    for (const day of days) {
      outcomes.fixPrompt += day.fixPrompt;
      outcomes.savedReply += day.savedReply;
      outcomes.ignore += day.ignore;
      outcomes.expired += day.expired;
    }
    return {
      themes,
      items,
      more: rows.length > QUEUE_SHOW,
      keptDays: KEPT_DAYS,
      outcomes,
      /** Whether a prompt fix can be filed: Linear is set up. */
      canFile: linearConfig() !== null,
    };
  },
});

/**
 * Close kept answers: delete their text now and count how each ended. Ones
 * already gone are skipped. Returns how many were closed.
 */
export async function closeKept(ctx: MutationCtx, actorId: string, ids: Id<"keptAnswers">[], outcome: ReviewOutcome) {
  let closed = 0;
  for (const id of ids) {
    const row = await ctx.db.get(id);
    if (!row) continue;
    await deleteKept(ctx, row);
    // What was decided, never the text or the server.
    await staffLog(ctx, actorId, "answer.review", outcome);
    closed++;
  }
  if (closed > 0) await countOutcome(ctx, outcome, closed);
  return closed;
}

/**
 * Staff reviewed one kept answer, or all of a theme's: a saved reply should
 * cover it, or there's nothing to do. One that needs a prompt fix is closed by
 * filing its Linear issue instead (issues.create).
 */
export const reviewKept = editorMutation({
  args: { ids: v.array(v.id("keptAnswers")), outcome: v.union(v.literal("savedReply"), v.literal("ignore")) },
  handler: async (ctx, { ids, outcome }) => ({ reviewed: await closeKept(ctx, ctx.me.discordId, ids, outcome) }),
});

type Tally = { replies: number; up: number; down: number };
const emptyTally = (): Tally => ({ replies: 0, up: 0, down: 0 });
function addTally(tally: Tally, row: Tally) {
  tally.replies += row.replies;
  tally.up += row.up;
  tally.down += row.down;
}

/** The bot reports each command, app and @Otto mention it handles. */
export const recordUse = botMutation({
  args: { feature: v.string() },
  handler: async (ctx, { feature }) => {
    if (!/^(command|app|mention):[\w\- /']{1,60}$/u.test(feature)) return;
    await countUse(ctx, feature);
  },
});
