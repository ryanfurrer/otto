import Image from "next/image"
import { cn } from "cn"

import { CopyValue } from "@/components/app/copy-button"
import { SITE } from "@/lib/site"

import { BrandSection, Rule, SpecimenLabel } from "./parts"
import { Swatch } from "./swatch"

/** The production artwork, whatever the environment, so the guide always shows the real logo. */
/** The real logo, even in `next dev` (where BRAND.logo is the test bot's). */
const LOGO = "/otto-logo.png"

const TRAITS = [
  { name: "Friendly", body: "Glad to be there. Celebrates people, never scolds them." },
  { name: "Plainspoken", body: "Short sentences and everyday words. Says what something does for you." },
  { name: "Helpful", body: "Answers the next question before it's asked, then gets out of the way." },
  { name: "Light-hearted", body: "Enjoys the inside jokes it counts, without making every reply a joke." },
]

/** Sampled from the logo artwork. For artwork, banners and promotion; the dashboard uses its own neutral scale. */
const MASCOT_COLORS = [
  { name: "Lavender", hex: "#F5E3F0", use: "The head, in light" },
  { name: "Mauve", hex: "#C7A5CB", use: "The head, in shade" },
  { name: "Plum", hex: "#1F1124", use: "The visor, and dark backgrounds" },
  { name: "Cream", hex: "#FBEEEB", use: "The eyes" },
  { name: "Spark", hex: "#FDA768", use: "The sparkle. Use sparingly, as the one warm accent" },
]

const LOGO_SIZES = [64, 32, 24, 16]

const DONTS = [
  { label: "Stretch or squash it", className: "scale-x-125 scale-y-90" },
  { label: "Recolor it", className: "hue-rotate-[150deg] saturate-150" },
  { label: "Tilt or rotate it", className: "-rotate-12" },
  { label: "Add effects", className: "drop-shadow-[0_6px_0_var(--color-primary)]" },
]

const WORDS: { say: string; not: string; why: string }[] = [
  { say: "New tracker", not: "New Tracker", why: "Sentence case everywhere, buttons and titles too." },
  { say: "server", not: "guild", why: "Discord calls them servers. Guild is a word for code." },
  { say: "🙌 Kudos", not: "Kudos", why: "A tracker's name always starts with its emoji." },
  {
    say: "Kudos (this week)",
    not: "Kudos · this week",
    why: "No dot separators. Use parentheses, muted text or a badge.",
  },
  { say: "Delete tracker", not: "Remove tracker", why: "Delete when it's gone for good, with its counts." },
  { say: "Remove live alert", not: "Delete live alert", why: "Remove when it comes off a list and can come back." },
  { say: "Couldn't save", not: "Error: save failed", why: "Say what didn't happen, then why, in plain words." },
]

export default function BrandGuide() {
  return (
    <>
      <title>{`Brand guide (${SITE.name})`}</title>

      <BrandSection id="otto" title={`Who ${SITE.name} is`}>
        <div className="grid items-center gap-8 sm:grid-cols-[auto_1fr]">
          <Image
            src={LOGO}
            alt={`${SITE.name}, the mascot`}
            width={160}
            height={160}
            priority
            className="size-32 sm:size-40"
          />
          <div className="flex flex-col gap-4">
            <p className="max-w-prose text-lg text-pretty">{SITE.tagline}</p>
            <p className="max-w-prose text-sm text-pretty text-muted-foreground">
              {SITE.name} is a small robot who lives in your server. It counts the reactions and phrases your community
              cares about, posts when your streamers go live, and keeps people caught up. It&apos;s part of the
              community, not a moderator watching over it.
            </p>
          </div>
        </div>
        <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          {TRAITS.map((trait) => (
            <div key={trait.name} className="flex flex-col gap-3">
              <dt className="trim-y text-sm font-medium">{trait.name}</dt>
              <dd className="trim-y text-sm text-pretty text-muted-foreground">{trait.body}</dd>
            </div>
          ))}
        </dl>
      </BrandSection>

      <BrandSection id="name" title="The name" description={`It's ${SITE.name}, with a capital O, in every sentence.`}>
        <ul className="flex flex-col gap-3">
          <Rule kind="do">
            Write <strong className="font-medium">{SITE.name}</strong>. In Discord, people mention it as{" "}
            <strong className="font-medium">@{SITE.name}</strong>.
          </Rule>
          <Rule kind="do">Call it &ldquo;it&rdquo;. {SITE.name} is a bot, and a friendly one.</Rule>
          <Rule kind="dont">Write OTTO, otto, Otto Bot or OttoBot.</Rule>
          <Rule kind="dont">Pretend to be a person. {SITE.name} says when an answer was written by AI.</Rule>
        </ul>
      </BrandSection>

      <BrandSection
        id="logo"
        title="Logo"
        description="The logo is the mascot. Use the artwork as it is, from the Assets page, on a plain background."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-3">
            <div className="flex aspect-[2/1] items-center justify-center rounded-2xl border bg-white">
              <Image src={LOGO} alt="" width={120} height={120} />
            </div>
            <SpecimenLabel>On light</SpecimenLabel>
          </div>
          <div className="flex flex-col gap-3">
            <div className="dark flex aspect-[2/1] items-center justify-center rounded-2xl border bg-background">
              <Image src={LOGO} alt="" width={120} height={120} />
            </div>
            <SpecimenLabel>On dark</SpecimenLabel>
          </div>
        </div>

        <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          <div className="flex flex-col gap-4">
            <h3 className="trim-y text-sm font-medium">Clear space</h3>
            <p className="trim-y text-sm text-pretty text-muted-foreground">
              Leave a quarter of the logo&apos;s width clear on every side. Nothing else goes in the dashed box.
            </p>
            <div className="flex h-44 items-center justify-center rounded-2xl bg-muted">
              <div className="rounded-sm border border-dashed border-muted-foreground/60 p-5">
                <Image src={LOGO} alt="" width={80} height={80} className="outline outline-muted-foreground/30" />
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-4">
            <h3 className="trim-y text-sm font-medium">Smallest size</h3>
            <p className="trim-y text-sm text-pretty text-muted-foreground">
              16px, for browser tabs. Beside the name in a header it&apos;s 28px.
            </p>
            <div className="flex h-44 items-end justify-center gap-8 rounded-2xl bg-muted pb-8">
              {LOGO_SIZES.map((size) => (
                <div key={size} className="flex flex-col items-center gap-3">
                  <Image src={LOGO} alt="" width={size} height={size} />
                  <span className="trim-y text-xs text-muted-foreground tabular-nums">{size}px</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <h3 className="trim-y text-sm font-medium">Please don&apos;t</h3>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {DONTS.map((dont) => (
              <div key={dont.label} className="flex flex-col gap-3">
                <div className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl bg-muted">
                  <Image src={LOGO} alt="" width={72} height={72} className={cn("opacity-80", dont.className)} />
                </div>
                <ul>
                  <Rule kind="dont">{dont.label}</Rule>
                </ul>
              </div>
            ))}
          </div>
        </div>
      </BrandSection>

      <BrandSection
        id="colors"
        title="Colors"
        description={`${SITE.name}'s own colors, from the artwork. Use them for art, banners and promotion. The dashboard uses a quiet neutral scale instead, so people's emoji and server art stand out (see the Design system). Click or tap a color to copy its hex.`}
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
          {MASCOT_COLORS.map((color) => (
            <div key={color.name} className="flex flex-col gap-3">
              <Swatch
                name={color.name}
                hex={color.hex}
                className="aspect-[4/3] inset-ring inset-ring-black/10 dark:inset-ring-white/10"
                style={{ backgroundColor: color.hex }}
              />
              <div className="flex items-baseline justify-between gap-2">
                <span className="trim-y text-sm font-medium">{color.name}</span>
                <span className="trim-y font-mono text-xs text-muted-foreground">{color.hex}</span>
              </div>
              <p className="trim-y text-xs text-pretty text-muted-foreground">{color.use}</p>
            </div>
          ))}
        </div>
      </BrandSection>

      <BrandSection
        id="type"
        title="Type"
        description="Geist for everything, Geist Mono for commands and numbers in code. Two weights do most of the work: regular and medium, with semibold for page titles."
      >
        <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
          <div className="flex flex-col gap-4">
            <p className="trim-y text-6xl font-semibold tracking-tight">Aa</p>
            <div className="flex flex-col gap-3">
              <CopyValue value="Geist" className="text-sm font-medium" />
              <p className="trim-y text-sm text-muted-foreground">Regular, Medium, Semibold</p>
            </div>
          </div>
          <div className="flex flex-col gap-4">
            <p className="trim-y font-mono text-6xl tracking-tight">/kudos</p>
            <div className="flex flex-col gap-3">
              <CopyValue value="Geist Mono" className="text-sm font-medium" />
              <p className="trim-y text-sm text-muted-foreground">Slash commands, keys and IDs</p>
            </div>
          </div>
        </div>
      </BrandSection>

      <BrandSection
        id="voice"
        title="Voice and words"
        description={`${SITE.name} writes like a helpful friend in the server: short, warm and specific. The same words mean the same thing everywhere, in Discord and on the web.`}
      >
        {/* Rows rather than a table, so on phones the reason drops under its pair instead of squeezing them. */}
        <div role="table" aria-label="Words to use" className="flex flex-col text-sm">
          <div role="row" className="grid grid-cols-2 gap-x-4 border-b pb-3 font-medium sm:grid-cols-[10rem_10rem_1fr]">
            <span role="columnheader" className="trim-y">
              Say
            </span>
            <span role="columnheader" className="trim-y">
              Not
            </span>
            <span role="columnheader" className="trim-y max-sm:sr-only">
              Why
            </span>
          </div>
          {WORDS.map((word) => (
            <div
              key={word.say}
              role="row"
              className="grid grid-cols-2 gap-x-4 gap-y-3 border-b py-4 last:border-b-0 sm:grid-cols-[10rem_10rem_1fr]"
            >
              <span role="cell" className="trim-y font-medium">
                {word.say}
              </span>
              <span role="cell" className="trim-y text-muted-foreground line-through decoration-muted-foreground/60">
                {word.not}
              </span>
              <span role="cell" className="trim-y text-pretty text-muted-foreground max-sm:col-span-2">
                {word.why}
              </span>
            </div>
          ))}
        </div>
      </BrandSection>
    </>
  )
}
