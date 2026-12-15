import type { MutationCtx } from "../_generated/server";
import type { Actor } from "./functions";

export async function audit(
  ctx: MutationCtx,
  guildId: string,
  actor: Pick<Actor, "discordId" | "source">,
  action: string,
  details?: string,
) {
  await ctx.db.insert("auditLog", {
    guildId,
    actorId: actor.discordId,
    source: actor.source,
    action,
    details,
    at: Date.now(),
  });
}
