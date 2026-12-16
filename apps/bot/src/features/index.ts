import type { Feature } from "../core/types";
import { feedback } from "./feedback";
import { general } from "./general";
import { serverSettings } from "./settings";
import { streamAlerts } from "./streams";
import { summaries } from "./summaries";
import { trackers } from "./trackers";

/**
 * Every feature the bot runs. To add one: create src/features/<name>/index.ts
 * exporting a Feature, and add it here. Commands register when the bot starts.
 */
export const features: Feature[] = [general, trackers, streamAlerts, summaries, serverSettings, feedback];
