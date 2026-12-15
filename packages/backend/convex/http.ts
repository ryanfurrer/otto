import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { EVENTSUB_PATH, twitchConfigured, verifyEventSubSignature } from "./lib/twitch";

const http = httpRouter();

// Discord sign-in is served by the authDiscord component at /oauth/discord/*.

/** Twitch EventSub webhooks: stream.online / stream.offline. */
http.route({
  path: EVENTSUB_PATH,
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    if (!twitchConfigured()) return new Response("Not configured", { status: 503 });

    const messageId = request.headers.get("Twitch-Eventsub-Message-Id") ?? "";
    const timestamp = request.headers.get("Twitch-Eventsub-Message-Timestamp") ?? "";
    const signature = request.headers.get("Twitch-Eventsub-Message-Signature") ?? "";
    const type = request.headers.get("Twitch-Eventsub-Message-Type");
    const body = await request.text();

    if (!(await verifyEventSubSignature({ messageId, timestamp, body, signature }))) {
      return new Response("Bad signature", { status: 403 });
    }
    // Reject replays older than 10 minutes.
    if (Math.abs(Date.now() - Date.parse(timestamp)) > 10 * 60 * 1000) {
      return new Response("Stale", { status: 403 });
    }

    const payload = JSON.parse(body);

    if (type === "webhook_callback_verification") {
      return new Response(payload.challenge, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }

    if (type === "revocation") {
      console.warn("EventSub subscription revoked", payload.subscription);
      // The daily reconcile job re-creates anything that's still wanted.
      return new Response(null, { status: 204 });
    }

    if (type === "notification") {
      const subType: string = payload.subscription?.type;
      const event = payload.event ?? {};
      if (subType === "stream.online") {
        await ctx.scheduler.runAfter(0, internal.streams.announce, {
          externalId: event.broadcaster_user_id,
          streamId: event.id,
          login: event.broadcaster_user_login,
          displayName: event.broadcaster_user_name,
          attempt: 0,
        });
      } else if (subType === "stream.offline") {
        await ctx.runMutation(internal.streams.markOffline, {
          externalId: event.broadcaster_user_id,
        });
      }
    }
    return new Response(null, { status: 204 });
  }),
});

export default http;
