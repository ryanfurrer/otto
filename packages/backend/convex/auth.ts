import { setupConvexAuth } from "@convex-dev/auth/server";
import { setupDiscord } from "@convex-dev/auth/methods/discord/server";
import { components, internal } from "./_generated/api";
import { optionalEnv } from "./lib/env";

/** The dashboard's origin, which the sign-in flow returns to. */
const SITE_URL = optionalEnv("SITE_URL") ?? "http://localhost:3000";

const core = setupConvexAuth({ component: components.auth });

export const { signOut, refreshSession, isAuthenticated } = core;

export const { startSignInWithDiscord, completeSignInWithDiscord } =
  setupDiscord(core, {
    component: components.authDiscord,
    allowedRedirectOrigins: [new URL(SITE_URL).origin],
  }).attachUserCallbacks({
    createUser: internal.users.createDiscordUser,
    onSignIn: internal.users.syncDiscordProfile,
  });
