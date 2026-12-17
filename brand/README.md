# Otto brand assets

- `otto-discord-avatar.png`: 1024 × 1024, original dark background, upscaled from the selected concept.
- `otto-logo.png`: 640 × 640 transparent PNG for website use; dark face retained.
- `favicon.ico`: multi-size 16, 32, 48 and 64 pixel icon.
- `favicon-*.png`: transparent browser icons.
- `apple-touch-icon.png`: 180 × 180 icon with dark background.

These are raster exports from the approved middle concept, not vector artwork. The transparent version has the outer dark background removed.

## Website usage

Put the files in your public assets directory and reference them from the HTML head:

```html
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
```

For Next.js App Router, you can alternatively place `favicon.ico` and `apple-touch-icon.png` in `app/` (or `src/app/`) for automatic metadata. Put `otto-logo.png` in `public/` for use in your UI. Replace any conflicting existing icon metadata or files.

## Where they're used in this repo

The website picks its artwork in `apps/web/lib/site.ts` (`BRAND`): production builds use the
files at the root of `apps/web/public/`, and `next dev` uses the Otto Test Bot artwork in
`apps/web/public/dev/`, so a local tab is easy to tell apart from the live site.

- `apps/web/public/favicon.ico`, `icon.png` (the 64px PNG) and `apple-icon.png` (the Apple touch icon): browser icons, linked from `apps/web/app/layout.tsx`.
- `apps/web/public/otto-logo.png`: the logo in page headers and the landing page, and in the link-preview image (`apps/web/app/opengraph-image.tsx`).
- `otto-discord-avatar.png`: set by hand in the Discord Developer Portal (App Icon and Bot icon).
- `apps/web/public/brand/`: the downloads on the public Assets page (`/brand/assets`). The logo there is served from `apps/web/public/otto-logo.png`, so it isn't copied twice.

## Dev artwork (`dev/`)

The blue Otto Test Bot variant, used by the separate Discord app and Convex dev deployment for local work.

- `dev/favicon.ico`, `dev/favicon-64x64.png`, `dev/apple-touch-icon.png` and `dev/otto-dev-logo.png`: copied to `apps/web/public/dev/` as `favicon.ico`, `icon.png`, `apple-icon.png` and `otto-logo.png`.
- `dev/otto-dev-discord-avatar.png`: the Otto Test Bot's App Icon and bot avatar.
- `dev/otto-dev-discord-banner-680x240.png`: the Otto Test Bot's profile banner.
- `dev/otto-dev-discord-banner-with-logo.png` and `dev/otto-dev-background-1024x576.png`: spares, e.g. for the Otto Dev server's banner or invite background.
