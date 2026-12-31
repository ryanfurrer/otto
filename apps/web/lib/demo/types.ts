import type { FunctionReference, FunctionReturnType, FunctionArgs } from "convex/server"
import type { api } from "@repo/backend/convex/_generated/api"

type AnyRef = FunctionReference<"query" | "mutation" | "action">

/** What a backend function returns. The fixtures are typed with this, so a shape change fails typecheck. */
export type Ret<F extends AnyRef> = FunctionReturnType<F>
export type Args<F extends AnyRef> = FunctionArgs<F>

export type Tracker = Ret<typeof api.trackers.list>[number]
export type Matchup = Ret<typeof api.matchups.list>[number]
export type Settings = Ret<typeof api.guilds.getSettings>
export type Limits = Ret<typeof api.guilds.listLimits>
export type Streams = Ret<typeof api.streams.list>
export type SummaryList = Ret<typeof api.autoSummaries.list>
export type Replies = Ret<typeof api.replies.list>
export type AuditEntry = Ret<typeof api.guilds.auditLog>["page"][number]
export type PostFailure = Ret<typeof api.postFailures.list>[number]
export type Notice = Ret<typeof api.notifications.recent>[number]
export type NoticePrefs = NonNullable<Ret<typeof api.notifications.preferences>>
export type Resources = Ret<typeof api.access.guildResources>
export type SavedMessage = Ret<typeof api.saved.list>["page"][number]
export type StaffStatus = NonNullable<Ret<typeof api.staff.status>>
export type MemberSettings = NonNullable<Ret<typeof api.member.settings>>
export type Backfill = Ret<typeof api.backfill.latest>[number]
export type PermissionNotice = Ret<typeof api.guilds.permissionNotices>[number]
