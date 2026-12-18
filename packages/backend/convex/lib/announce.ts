/**
 * Announcements: a reaction or emoji use tracker can post a message in a
 * channel every time one counts. Shared by the bot, the dashboard and the sender.
 */

export const ANNOUNCE_TEMPLATE_MAX = 500;

/** "🔨 @Sam has received their 12th Bans from @Maya!" */
export const DEFAULT_ANNOUNCE_TEMPLATE = "{emoji} {target} has received their {count} {name} from {reactor}!";

/** Emoji use trackers: "💀 That's @Sam's 12th Skull!" */
export const DEFAULT_USE_TEMPLATE = "{emoji} That's {target}'s {count} {name}!";

/** The default announcement for a kind of tracker. */
export function defaultAnnounceTemplate(kind: string) {
  return kind === "emojiUse" ? DEFAULT_USE_TEMPLATE : DEFAULT_ANNOUNCE_TEMPLATE;
}

/** Posted when someone takes their reaction back: "@Maya has rescinded one 🔨 Bans from @Sam." */
export const DEFAULT_RESCIND_TEMPLATE = "{reactor} has rescinded one {emoji} {name} from {target}.";

/**
 * Posted for a pile-on, when the tracker counts pile-ons against the reactor:
 * "🚩 @B piled on and got a Flags (3rd)". Target and reactor are the same person.
 */
export const DEFAULT_PILE_ON_TEMPLATE = "{emoji} {target} piled on and got a {name} ({count})";

/**
 * Posted when someone takes back a pile-on: "🚩 @B took back a pile-on and lost
 * one Flags." Like the take-back message, it says "one" rather than a count.
 */
export const DEFAULT_PILE_ON_RESCIND_TEMPLATE = "{emoji} {target} took back a pile-on and lost one {name}.";

/**
 * Which announcement to post: a reaction counted, a pile-on counted, a
 * reaction was taken back, or a pile-on was taken back.
 */
export type AnnounceKind = "count" | "pileOn" | "rescind" | "pileOnRescind";

/** The template a tracker's announcement uses for this kind, with defaults for ones never set. */
export function announceTemplate(
  announce: { template: string; rescindTemplate?: string; pileOnTemplate?: string; pileOnRescindTemplate?: string },
  kind: AnnounceKind = "count",
): string {
  if (kind === "rescind") return announce.rescindTemplate ?? DEFAULT_RESCIND_TEMPLATE;
  if (kind === "pileOn") return announce.pileOnTemplate ?? DEFAULT_PILE_ON_TEMPLATE;
  if (kind === "pileOnRescind") return announce.pileOnRescindTemplate ?? DEFAULT_PILE_ON_RESCIND_TEMPLATE;
  return announce.template;
}

/** Placeholders a template can use, with what each turns into. */
export const ANNOUNCE_PLACEHOLDERS = [
  { key: "emoji", description: "the tracker's emoji" },
  { key: "name", description: "the tracker's name" },
  { key: "target", description: "who got the point" },
  { key: "reactor", description: "who reacted" },
  { key: "count", description: "their all-time count, like 1st, 2nd or 3rd" },
  { key: "link", description: "a link to the message" },
] as const;

export type AnnounceValues = Record<(typeof ANNOUNCE_PLACEHOLDERS)[number]["key"], string>;

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 1,002nd... */
export function ordinal(n: number): string {
  const lastTwo = n % 100;
  const suffix =
    lastTwo >= 11 && lastTwo <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n.toLocaleString("en-US")}${suffix}`;
}

/** Fills in `{placeholders}`. Unknown ones are left as typed. */
export function renderAnnouncement(template: string, values: AnnounceValues): string {
  return template
    .replace(/\{(\w+)\}/g, (match, key: string) =>
      key in values ? values[key as keyof AnnounceValues] : match,
    )
    .trim()
    .slice(0, 2000);
}

/** Checks and tidies a template from a form or command. Returns an error message, or the template. */
export function checkAnnounceTemplate(template: string): { ok: true; template: string } | { ok: false; error: string } {
  const trimmed = template.trim();
  if (!trimmed) return { ok: false, error: "The announcement message can't be empty." };
  if (trimmed.length > ANNOUNCE_TEMPLATE_MAX) {
    return { ok: false, error: `Keep the announcement message under ${ANNOUNCE_TEMPLATE_MAX} characters.` };
  }
  return { ok: true, template: trimmed };
}
