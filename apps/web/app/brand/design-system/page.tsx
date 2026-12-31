"use client"

import * as React from "react"
import {
  Add01Icon,
  Alert02Icon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
  Link04Icon,
  PencilEdit01Icon,
  TallyFiveIcon,
  TextBoldIcon,
  TextItalicIcon,
  TextUnderlineIcon,
} from "@hugeicons/core-free-icons"
import Link from "next/link"
import { cn } from "cn"

import { CopyValue } from "@/components/app/copy-button"
import { TEXT_LINK } from "@/components/app/links"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ChoiceCards } from "@/components/ui/choice-cards"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { SITE } from "@/lib/site"

import { BrandSection, SpecimenLabel } from "../parts"
import { Swatch } from "../swatch"
import { ListRowActions, ROW, TITLE } from "@/components/app/list-row"

/* Colors */

type Token = { name: string; variable: string; text?: string }

const TOKEN_GROUPS: { title: string; tokens: Token[] }[] = [
  {
    title: "Surfaces",
    tokens: [
      { name: "Background", variable: "--background", text: "--foreground" },
      { name: "Card", variable: "--card", text: "--card-foreground" },
      { name: "Muted", variable: "--muted", text: "--muted-foreground" },
      { name: "Secondary", variable: "--secondary", text: "--secondary-foreground" },
      { name: "Accent", variable: "--accent", text: "--accent-foreground" },
      { name: "Sidebar", variable: "--sidebar", text: "--sidebar-foreground" },
    ],
  },
  {
    title: "Text and lines",
    tokens: [
      { name: "Foreground", variable: "--foreground" },
      { name: "Muted foreground", variable: "--muted-foreground" },
      { name: "Border", variable: "--border" },
      { name: "Input", variable: "--input" },
      { name: "Ring", variable: "--ring" },
      { name: "Primary", variable: "--primary", text: "--primary-foreground" },
    ],
  },
  {
    title: "Status",
    tokens: [
      { name: "Success", variable: "--success" },
      { name: "Warning", variable: "--warning" },
      { name: "Destructive", variable: "--destructive" },
      { name: "Info", variable: "--info" },
    ],
  },
  {
    title: "Charts",
    tokens: [1, 2, 3, 4, 5].map((n) => ({ name: `Chart ${n}`, variable: `--chart-${n}` })),
  },
]

/**
 * The value a CSS variable has where `element` sits, kept up to date when the theme changes. Read from the
 * page rather than copied here, so the swatches can't drift from globals.css.
 */
function useTokenValues(element: React.RefObject<HTMLElement | null>, variables: string[]) {
  const [values, setValues] = React.useState<Record<string, TokenValue>>({})
  const key = variables.join(",")

  React.useEffect(() => {
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
    const read = () => {
      if (!element.current || !context) return
      const style = getComputedStyle(element.current)
      setValues(Object.fromEntries(key.split(",").map((v) => [v, toHex(context, style.getPropertyValue(v).trim())])))
    }
    read()
    // The theme switches by changing the <html> class; the palette by the data-mode attribute nearby.
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] })
    if (element.current) observer.observe(element.current, { attributes: true, attributeFilter: ["data-mode"] })
    return () => observer.disconnect()
  }, [element, key])

  return values
}

type TokenValue = {
  /** For reading, like "#FFFFFF at 10%". */
  label: string
  /** For pasting into CSS: the same color as hex, with the opacity as two more digits ("#FFFFFF1A"). */
  hex: string
}

/**
 * The color as hex, with its opacity when it's see-through (borders are white or black at 10%). The browser
 * hands colors back in whatever space the stylesheet was built to, so this paints a pixel and reads it.
 */
function toHex(context: CanvasRenderingContext2D, color: string): TokenValue {
  if (!color) return { label: "", hex: "" }
  // Paint it solid and note the opacity separately: a see-through pixel reads back slightly off.
  const alpha = /\s*\/\s*([\d.]+)(%?)\s*\)$/.exec(color)
  const opacity = alpha ? Number(alpha[1]) / (alpha[2] ? 100 : 1) : 1
  context.clearRect(0, 0, 1, 1)
  context.fillStyle = alpha ? color.slice(0, alpha.index) + ")" : color
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  const hex = `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`.toUpperCase()
  if (opacity === 1) return { label: hex, hex }
  const alphaHex = Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase()
  return { label: `${hex} at ${Math.round(opacity * 100)}%`, hex: `${hex}${alphaHex}` }
}

const PALETTES = [
  { value: "admin", label: "Admin" },
  { value: "member", label: "Server Hub" },
] as const

function Colors() {
  const [palette, setPalette] = React.useState<(typeof PALETTES)[number]["value"]>("admin")
  const scope = React.useRef<HTMLDivElement>(null)
  const values = useTokenValues(
    scope,
    TOKEN_GROUPS.flatMap((group) => group.tokens.map((token) => token.variable))
  )

  return (
    <BrandSection
      id="colors"
      title="Colors"
      description="Read live from the stylesheet, so they're always current. The admin area is tinted mauve and the member area (Server Hubs) is neutral. Switch the theme to see dark mode. Click or tap a color to copy its hex, or a token to copy it as var(--name)."
    >
      <SegmentedControl value={palette} onValueChange={setPalette} options={PALETTES} aria-label="Palette" />
      <div
        ref={scope}
        data-mode={palette === "member" ? "member" : undefined}
        className="flex flex-col gap-8 rounded-3xl border bg-background p-4 text-foreground sm:p-6"
      >
        {TOKEN_GROUPS.map((group) => (
          <div key={group.title} className="flex flex-col gap-4">
            <SpecimenLabel>{group.title}</SpecimenLabel>
            <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-6">
              {group.tokens.map((token) => (
                <div key={token.variable} className="flex min-w-0 flex-col gap-3">
                  <Swatch
                    name={token.name}
                    hex={values[token.variable]?.hex ?? ""}
                    className="aspect-[3/2] inset-ring inset-ring-foreground/10"
                    style={{
                      backgroundColor: `var(${token.variable})`,
                      color: token.text ? `var(${token.text})` : undefined,
                    }}
                  >
                    {token.text && <span className="trim-y text-sm font-medium">Aa</span>}
                  </Swatch>
                  <div className="flex flex-col items-start gap-2">
                    <span className="w-full trim-y truncate text-sm font-medium">{token.name}</span>
                    <span className="w-full trim-y truncate font-mono text-xs text-muted-foreground">
                      {values[token.variable]?.label || "\u00a0"}
                    </span>
                    <CopyValue
                      value={token.variable}
                      copy={`var(${token.variable})`}
                      className="font-mono text-xs text-muted-foreground"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </BrandSection>
  )
}

/* Type */

const TYPE_SCALE = [
  { label: "Landing headline", className: "text-4xl font-semibold tracking-tight", sample: "Celebrate your community" },
  { label: "Page title (brand pages)", className: "text-3xl font-semibold tracking-tight", sample: "Otto brand" },
  { label: "Section", className: "text-lg font-semibold", sample: "Live alerts" },
  { label: "Card title", className: "text-base font-medium", sample: "Scheduled summaries" },
  { label: "Body and labels", className: "text-sm", sample: "Otto posts the moment they go live." },
  { label: "Descriptions", className: "text-sm text-muted-foreground", sample: "Only server admins can see this." },
  { label: "Small print and badges", className: "text-xs font-medium", sample: "Updated 2 minutes ago" },
  { label: "Commands", className: "font-mono text-sm", sample: "/streams add" },
]

function Type() {
  return (
    <BrandSection
      id="type"
      title="Type"
      description="Geist, in a short scale. Most of the dashboard is 14px (text-sm); the shell's top bar holds each page's title."
    >
      <div className="flex flex-col">
        {TYPE_SCALE.map((row) => (
          <div
            key={row.label}
            className="grid items-baseline gap-3 border-b py-5 first:pt-0 last:border-b-0 sm:grid-cols-[14rem_1fr] sm:gap-6"
          >
            <div className="flex flex-col gap-2">
              <SpecimenLabel>{row.label}</SpecimenLabel>
              <CopyValue value={row.className} className="font-mono text-xs text-muted-foreground/80" />
            </div>
            <p className={cn("trim-y min-w-0 text-pretty", row.className)}>{row.sample}</p>
          </div>
        ))}
      </div>
    </BrandSection>
  )
}

/* Buttons */

const BUTTON_VARIANTS = ["default", "secondary", "outline", "ghost", "destructive", "link"] as const
const BUTTON_STATES = ["Normal", "Disabled", "Busy"] as const
const BUTTON_SIZES = ["xs", "sm", "default", "lg"] as const

const VARIANT_LABEL: Record<(typeof BUTTON_VARIANTS)[number], string> = {
  default: "Primary",
  secondary: "Secondary",
  outline: "Outline",
  ghost: "Ghost",
  destructive: "Destructive",
  link: "Link",
}

function Buttons() {
  return (
    <BrandSection
      id="buttons"
      title="Buttons"
      description="Every variant in every state. Disabled buttons fade to the muted colors so they can't be mistaken for another variant. Busy buttons are disabled too, but keep their colors and show a spinner, because they're working rather than unavailable."
    >
      <div className="flex flex-col">
        <div className="grid grid-cols-[7rem_repeat(3,minmax(0,1fr))] gap-4 border-b pb-3 max-sm:hidden">
          <span />
          {BUTTON_STATES.map((state) => (
            <SpecimenLabel key={state}>{state}</SpecimenLabel>
          ))}
        </div>
        {BUTTON_VARIANTS.map((variant) => (
          <div
            key={variant}
            className="grid grid-cols-3 items-center gap-x-4 gap-y-4 border-b py-4 last:border-b-0 sm:grid-cols-[7rem_repeat(3,minmax(0,1fr))]"
          >
            <span className="trim-y text-sm font-medium max-sm:col-span-3">{VARIANT_LABEL[variant]}</span>
            {BUTTON_STATES.map((state) => (
              <div key={state} className="flex flex-col items-start gap-3">
                <SpecimenLabel className="sm:hidden">{state}</SpecimenLabel>
                <Button variant={variant} disabled={state !== "Normal"}>
                  {state === "Busy" ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Icon icon={Add01Icon} data-icon="inline-start" />
                  )}
                  {state === "Busy" ? "Saving" : "New"}
                </Button>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-4">
        <SpecimenLabel>Sizes</SpecimenLabel>
        <div className="flex flex-wrap items-center gap-3">
          {BUTTON_SIZES.map((size) => (
            <Button key={size} size={size} variant="outline">
              {size === "default" ? "Default" : size === "xs" ? "Extra small" : size === "sm" ? "Small" : "Large"}
            </Button>
          ))}
          <Button size="icon-sm" variant="outline" aria-label="Edit">
            <Icon icon={PencilEdit01Icon} />
          </Button>
          <Button size="icon" variant="outline" aria-label="Edit">
            <Icon icon={PencilEdit01Icon} />
          </Button>
        </div>
      </div>
    </BrandSection>
  )
}

/* Badges */

const BADGES = [
  { variant: "default", label: "Default", example: "🙌 Kudos" },
  { variant: "secondary", label: "Secondary", example: "/kudos" },
  { variant: "outline", label: "Outline", example: "Off" },
  { variant: "success", label: "Success", example: "Sent" },
  { variant: "warning", label: "Warning", example: "Paused" },
  { variant: "destructive", label: "Destructive", example: "Live" },
  { variant: "info", label: "Info", example: "Invited" },
] as const

function Badges() {
  return (
    <BrandSection
      id="badges"
      title="Badges"
      description="A word or two about the thing beside it. A status badge always says the status in words, so color is never the only signal."
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4 lg:grid-cols-7">
        {BADGES.map((badge) => (
          <div key={badge.variant} className="flex flex-col items-start gap-3">
            <Badge variant={badge.variant}>{badge.example}</Badge>
            <SpecimenLabel>{badge.label}</SpecimenLabel>
          </div>
        ))}
      </div>
    </BrandSection>
  )
}

/* Controls */

const STATES = ["Off", "On", "Disabled, off", "Disabled, on"] as const
type State = (typeof STATES)[number]

const PERIODS = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
] as const

const SELECT_ITEMS = [
  { value: "chicago", label: "America/Chicago" },
  { value: "london", label: "Europe/London" },
]

function Segmented({ on, disabled }: { on: boolean; disabled: boolean }) {
  const [value, setValue] = React.useState<(typeof PERIODS)[number]["value"]>(on ? "week" : "day")
  return (
    <SegmentedControl
      value={value}
      onValueChange={setValue}
      options={PERIODS}
      disabled={disabled}
      aria-label="Period"
    />
  )
}

/** One control drawn in each state. "On" means checked, picked or filled in, whichever fits the control. */
const CONTROLS: {
  name: string
  states?: readonly [string, string, string, string]
  render: (on: boolean, disabled: boolean) => React.ReactNode
}[] = [
  {
    name: "Switch",
    render: (on, disabled) => <Switch defaultChecked={on} disabled={disabled} aria-label="Example switch" />,
  },
  {
    name: "Checkbox",
    render: (on, disabled) => (
      <label className="flex items-center gap-2 text-sm has-disabled:text-muted-foreground">
        <Checkbox defaultChecked={on} disabled={disabled} />
        Announce it
      </label>
    ),
  },
  {
    name: "Radio",
    render: (on, disabled) => (
      <RadioGroup defaultValue={on ? "a" : undefined} disabled={disabled} aria-label="Example radio">
        <label className="flex items-center gap-2 text-sm has-disabled:text-muted-foreground">
          <RadioGroupItem value="a" />
          Everyone
        </label>
      </RadioGroup>
    ),
  },
  {
    name: "Segmented control",
    states: ["First picked", "Another picked", "Disabled", "Disabled, another"],
    render: (on, disabled) => <Segmented on={on} disabled={disabled} />,
  },
  {
    name: "Tabs",
    states: ["First picked", "Another picked", "Disabled", "Disabled, another"],
    render: (on, disabled) => (
      <Tabs defaultValue={on ? "week" : "day"}>
        <TabsList aria-label="Example tabs">
          <TabsTrigger value="day" disabled={disabled}>
            Day
          </TabsTrigger>
          <TabsTrigger value="week" disabled={disabled}>
            Week
          </TabsTrigger>
        </TabsList>
      </Tabs>
    ),
  },
  {
    name: "Toggle group",
    states: ["None pressed", "Some pressed", "Disabled", "Disabled, pressed"],
    render: (on, disabled) => (
      <ToggleGroup variant="outline" spacing={0} defaultValue={on ? ["bold"] : []} disabled={disabled} multiple>
        <ToggleGroupItem value="bold" aria-label="Bold">
          <Icon icon={TextBoldIcon} />
        </ToggleGroupItem>
        <ToggleGroupItem value="italic" aria-label="Italic">
          <Icon icon={TextItalicIcon} />
        </ToggleGroupItem>
        <ToggleGroupItem value="underline" aria-label="Underline">
          <Icon icon={TextUnderlineIcon} />
        </ToggleGroupItem>
      </ToggleGroup>
    ),
  },
  {
    name: "Input",
    states: ["Empty", "Filled in", "Disabled, empty", "Disabled, filled in"],
    render: (on, disabled) => (
      <Input
        defaultValue={on ? "Kudos" : undefined}
        placeholder="Tracker name"
        disabled={disabled}
        aria-label="Example input"
      />
    ),
  },
  {
    name: "Select",
    states: ["Nothing picked", "Picked", "Disabled, empty", "Disabled, picked"],
    render: (on, disabled) => (
      <Select items={SELECT_ITEMS} defaultValue={on ? "chicago" : null} disabled={disabled}>
        <SelectTrigger className="w-full" aria-label="Timezone">
          <SelectValue placeholder="Timezone" />
        </SelectTrigger>
        <SelectContent>
          {SELECT_ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ),
  },
  {
    name: "Textarea",
    states: ["Empty", "Filled in", "Disabled, empty", "Disabled, filled in"],
    render: (on, disabled) => (
      <Textarea
        defaultValue={on ? "Thanks for the help!" : undefined}
        placeholder="Message"
        disabled={disabled}
        rows={2}
        aria-label="Example textarea"
      />
    ),
  },
]

function stateArgs(state: State) {
  return { on: state === "On" || state === "Disabled, on", disabled: state.startsWith("Disabled") }
}

function ChoiceCardsSpecimen({ disabled }: { disabled: boolean }) {
  const [value, setValue] = React.useState<"all" | "only">("all")
  return (
    <ChoiceCards
      value={value}
      onValueChange={setValue}
      disabled={disabled}
      options={[
        { value: "all", label: "Every channel", description: "Count reactions wherever they happen." },
        { value: "only", label: "Only these channels", description: "Pick the channels to count in." },
      ]}
    />
  )
}

function Controls() {
  return (
    <BrandSection
      id="controls"
      title="Controls"
      description="Each control off and on, then disabled. Disabled controls keep their shape and fade to the muted colors, like the buttons, so you can still read what they're set to."
    >
      <div className="flex flex-col">
        <div className="grid grid-cols-[9rem_repeat(4,minmax(0,1fr))] gap-4 border-b pb-3 max-lg:hidden">
          <span />
          {STATES.map((state) => (
            <SpecimenLabel key={state}>{state}</SpecimenLabel>
          ))}
        </div>
        {CONTROLS.map((control) => (
          <div
            key={control.name}
            className="grid grid-cols-2 items-center gap-x-4 gap-y-4 border-b py-5 last:border-b-0 lg:grid-cols-[9rem_repeat(4,minmax(0,1fr))]"
          >
            <span className="trim-y text-sm font-medium max-lg:col-span-2">{control.name}</span>
            {STATES.map((state, index) => {
              const { on, disabled } = stateArgs(state)
              return (
                <div key={state} className="flex min-w-0 flex-col items-start gap-3">
                  <SpecimenLabel className="lg:hidden">{control.states?.[index] ?? state}</SpecimenLabel>
                  <div className="w-full min-w-0">{control.render(on, disabled)}</div>
                </div>
              )
            })}
          </div>
        ))}
      </div>

      <div className="grid gap-x-6 gap-y-6 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <SpecimenLabel>Choice cards</SpecimenLabel>
          <ChoiceCardsSpecimen disabled={false} />
        </div>
        <div className="flex flex-col gap-4">
          <SpecimenLabel>Choice cards, disabled</SpecimenLabel>
          <ChoiceCardsSpecimen disabled />
        </div>
      </div>

      <div className="grid gap-x-6 gap-y-6 md:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="ds-name">Name</FieldLabel>
          <Input id="ds-name" defaultValue="Kudos" />
          <FieldDescription>Shown on the leaderboard and in Discord.</FieldDescription>
        </Field>
        <Field data-invalid>
          <FieldLabel htmlFor="ds-command">Command</FieldLabel>
          <Input id="ds-command" defaultValue="kudos!" aria-invalid />
          <FieldError>Use lowercase letters, numbers and dashes.</FieldError>
        </Field>
      </div>
    </BrandSection>
  )
}

/* Feedback */

function Alerts() {
  return (
    <BrandSection
      id="alerts"
      title="Alerts"
      description="A sentence the page needs you to read. Info explains, success confirms, warning asks you to fix something before it causes trouble, and destructive says something already went wrong."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Alert>
          <AlertTitle>Default</AlertTitle>
          <AlertDescription>For notes that don&apos;t need a color.</AlertDescription>
        </Alert>
        <Alert variant="info">
          <Icon icon={InformationCircleIcon} />
          <AlertTitle>Always managers</AlertTitle>
          <AlertDescription>The server owner and anyone with Manage Server.</AlertDescription>
        </Alert>
        <Alert variant="success">
          <Icon icon={CheckmarkCircle02Icon} />
          <AlertTitle>Backfill finished</AlertTitle>
          <AlertDescription>Counted 1,204 reactions from the last 90 days.</AlertDescription>
        </Alert>
        <Alert variant="warning">
          <Icon icon={Alert02Icon} />
          <AlertTitle>Otto can&apos;t post in #general</AlertTitle>
          <AlertDescription>
            Open #general&apos;s settings, go to Permissions, and allow Otto&apos;s role to Send Messages. Or pick
            another channel.
          </AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <Icon icon={Alert02Icon} />
          <AlertTitle>Couldn&apos;t save</AlertTitle>
          <AlertDescription>The server didn&apos;t answer. Try again in a moment.</AlertDescription>
        </Alert>
      </div>
    </BrandSection>
  )
}

/* Lists */

function ListRow({ name, emoji, description, on }: { name: string; emoji: string; description: string; on: boolean }) {
  const [enabled, setEnabled] = React.useState(on)
  return (
    <Item variant="outline" className={ROW}>
      <ItemMedia>
        <span className="text-xl leading-none">{emoji}</span>
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className={TITLE}>
          {name}
          {!enabled && <Badge variant="outline">Off</Badge>}
        </ItemTitle>
        <ItemDescription>{description}</ItemDescription>
      </ItemContent>
      <ListRowActions
        name={name}
        buttons={[{ label: "Edit", icon: PencilEdit01Icon, onSelect: () => {} }]}
        more={[{ label: "Copy leaderboard link", icon: Link04Icon, onSelect: () => {} }]}
      >
        <Switch checked={enabled} onCheckedChange={setEnabled} aria-label={`${name} enabled`} />
      </ListRowActions>
    </Item>
  )
}

function Lists() {
  return (
    <BrandSection
      id="lists"
      title="Lists"
      description="A list page's rows, and what it shows when there's nothing yet. Turned-off items keep their place and say Off."
    >
      <p className="max-w-prose text-sm text-pretty text-muted-foreground">
        A row ends with its switch, an icon button for each main action, then ⋯ for the rest. They stay on the
        row&apos;s first line at every size. See every list and its states in{" "}
        <Link href="/brand/design-system/list-rows" className={TEXT_LINK}>
          List rows
        </Link>
        . The bell, its popover and the notifications list are in{" "}
        <Link href="/brand/design-system/notifications" className={TEXT_LINK}>
          Notifications
        </Link>
        .
      </p>
      <ItemGroup>
        <ListRow name="Kudos" emoji="🙌" description="Anyone can react" on />
        <ListRow name="Bans" emoji="🔨" description="Server admins only" on={false} />
      </ItemGroup>
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={TallyFiveIcon} />
          </EmptyMedia>
          <EmptyTitle>No trackers yet</EmptyTitle>
          <EmptyDescription>Make one for thank-yous, great memes or your server&apos;s inside jokes.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button>
            <Icon icon={Add01Icon} data-icon="inline-start" />
            New tracker
          </Button>
        </EmptyContent>
      </Empty>
    </BrandSection>
  )
}

export default function DesignSystem() {
  return (
    <>
      <title>{`Design system (${SITE.name})`}</title>
      <Colors />
      <Type />
      <Buttons />
      <Badges />
      <Controls />
      <Alerts />
      <Lists />
    </>
  )
}
