import type { Feature } from "../core/types";
import { general } from "./general";
import { serverSettings } from "./settings";
import { streamAlerts } from "./streams";
import { trackers } from "./trackers";

/**
 * Every feature the bot runs. To add one: create src/features/<name>/index.ts
 * exporting a Feature, and add it here. Commands register when the bot starts.
 */
export const features: Feature[] = [general, trackers, streamAlerts, serverSettings];
