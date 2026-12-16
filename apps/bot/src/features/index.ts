import type { Feature } from "../core/types";
import { feedback } from "./feedback";
import { general } from "./general";
import { help } from "./help";
import { serverSettings } from "./settings";
import { streamAlerts } from "./streams";
import { summaries } from "./summaries";
import { trackers } from "./trackers";

/**
 * Every feature the bot runs. To add one: create src/features/<name>/index.ts
 * exporting a Feature, and add it here. Commands register when the bot starts.
 */
// Order matters for "@Otto …" messages: the first feature whose pattern matches handles it.
// Feedback ("@Otto bug: …") goes before summaries, so a bug about summaries isn't read as "summarize".
export const features: Feature[] = [general, help, feedback, trackers, streamAlerts, summaries, serverSettings];
