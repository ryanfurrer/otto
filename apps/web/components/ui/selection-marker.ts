/**
 * The box behind the picked tab or segment. It's the item's `::before`, under every label in the track, so
 * `useSlidingSelection` can slide it across. The track needs `isolate`.
 */
export const SELECTION_MARKER = [
  "relative before:absolute before:-inset-px before:-z-1 before:origin-top-left before:rounded-2xl before:border before:opacity-0 data-active:before:opacity-100 data-checked:before:opacity-100",
  // Light: raised, the page color with a border and a small shadow. Dark: the muted color in a pressed-in track.
  "before:border-border before:bg-background before:shadow-xs dark:before:border-transparent dark:before:bg-muted dark:before:shadow-none",
  // In a dialog, popover or sheet the track is the surface's color, close to muted, so the marker is lighter.
  "dark:in-data-[slot=alert-dialog-content]:before:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_10%)] dark:in-data-[slot=dialog-content]:before:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_10%)] dark:in-data-[slot=popover-content]:before:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_10%)] dark:in-data-[slot=sheet-content]:before:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_10%)]",
].join(" ")
