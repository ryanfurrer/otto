import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"

import "./globals.css"
import { Providers } from "@/components/providers"
import { BRAND, SITE } from "@/lib/site"
import { cn } from "@/lib/utils"

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" })

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export const metadata: Metadata = {
  // No title here: every page sets its own with React's <title>, since most of
  // them depend on data (like the server's name) that only loads in the browser.
  description: SITE.tagline,
  metadataBase: new URL(SITE.url),
  // Link previews (Discord, X, iMessage...). The image is app/opengraph-image.tsx.
  openGraph: {
    type: "website",
    siteName: SITE.name,
    title: SITE.title,
    description: SITE.tagline,
  },
  twitter: { card: "summary_large_image" },
  // Set here rather than with app/icon.png etc., so `next dev` can swap in the dev artwork.
  icons: {
    icon: [
      { url: BRAND.favicon, sizes: "any" },
      { url: BRAND.icon, type: "image/png", sizes: "64x64" },
    ],
    apple: [{ url: BRAND.appleIcon, sizes: "180x180" }],
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn("antialiased", fontMono.variable, "font-sans", geist.variable)}
    >
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
