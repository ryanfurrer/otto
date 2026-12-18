/**
 * The made-up people and pictures in the demo world. Nobody here is real: the names are
 * invented, and every picture is a small drawing inside the page, so a screenshot never
 * asks the network for one.
 */

const svg = (body: string, size = 128) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>`
  )}`

/** A round picture with an initial on a color, like a Discord default avatar. */
export function avatar(initial: string, hue: number) {
  return svg(
    `<rect width="128" height="128" fill="hsl(${hue} 55% 42%)"/>` +
      `<text x="64" y="84" font-family="Arial, sans-serif" font-size="60" font-weight="700" text-anchor="middle" fill="white">${initial}</text>`
  )
}

/** A server's icon: its initials on a color. */
export function serverIcon(initials: string, hue: number) {
  return svg(
    `<rect width="128" height="128" rx="28" fill="hsl(${hue} 50% 40%)"/>` +
      `<text x="64" y="82" font-family="Arial, sans-serif" font-size="52" font-weight="700" text-anchor="middle" fill="white">${initials}</text>`
  )
}

/** A custom server emoji: a colored blob with a mark. */
export function customEmojiImage(mark: string, hue: number) {
  return svg(
    `<circle cx="64" cy="64" r="60" fill="hsl(${hue} 70% 55%)"/>` +
      `<text x="64" y="86" font-family="Arial, sans-serif" font-size="64" text-anchor="middle" fill="white">${mark}</text>`
  )
}

export type Person = {
  id: string
  name: string
  username: string
  avatarUrl: string
  /** How active they are, as a share of the top person's count. */
  weight: number
}

const make = (n: number, name: string, username: string, hue: number, weight: number): Person => ({
  id: `10000000000000001${String(n).padStart(2, "0")}`,
  name,
  username,
  avatarUrl: avatar(name[0], hue),
  weight,
})

/** The viewer first, then everyone else, most active first. */
export const PEOPLE: Person[] = [
  { ...make(0, "Mira Vale", "miravale", 262, 0.55), id: "1000000000000000100" },
  make(1, "Juno Okafor", "junoplays", 24, 1),
  make(2, "Tobias Lindqvist", "tobiasl", 160, 0.93),
  make(3, "Priya Nair", "priyan", 330, 0.86),
  make(4, "Wren Castellanos", "wrenc", 200, 0.78),
  make(5, "Odalys Brandt", "odalys", 48, 0.7),
  make(6, "Kestrel Moon", "kestrelm", 285, 0.61),
  make(7, "Bram Holloway", "bramh", 110, 0.5),
  make(8, "Ines Ferreira", "inesf", 5, 0.42),
  make(9, "Sol Ahn", "solahn", 220, 0.33),
  make(10, "Marlowe Quill", "marlowe", 75, 0.25),
  make(11, "Dev Patel-Ross", "devpr", 180, 0.18),
]

export const VIEWER = PEOPLE[0]
