import { env } from "../_generated/server";

export type EnvName = keyof typeof env;

/** Read a deployment environment variable, failing loudly when it is unset. */
export function requireEnv(name: EnvName): string {
  const value = env[name];
  if (!value) {
    throw new Error(
      `Missing environment variable ${name}. Set it with \`npx convex env set ${name} <value>\`.`,
    );
  }
  return value;
}

export function optionalEnv(name: EnvName): string | undefined {
  return env[name] || undefined;
}
