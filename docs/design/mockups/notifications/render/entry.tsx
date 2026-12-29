import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { writeFileSync } from "node:fs"
import {
  BellButton, DmSettingsCard, NotificationListPage, NotificationPopover, NotificationPopoverEmpty,
  PageBackdrop, SAMPLE, STAFF_SAMPLE, ShellPicture,
} from "../../../app/brand/design-system/notifications/mockups"

const out = process.argv[2]
const scenes: Record<string, { member: boolean; node: React.ReactNode }> = {
  "popover-admin": {
    member: false,
    node: (
      <ShellPicture mode="manage" title="Overview" server="Pixel Club" unread={3}
        overlay={<NotificationPopover notices={SAMPLE} />}>
        <PageBackdrop intro="How Pixel Club is doing this week." />
      </ShellPicture>
    ),
  },
  "popover-staff": {
    member: true,
    node: (
      <ShellPicture mode="staff" title="Home" unread={2} overlay={<NotificationPopover notices={STAFF_SAMPLE} />}>
        <PageBackdrop intro="How Otto is doing across every server." />
      </ShellPicture>
    ),
  },
  list: {
    member: true,
    node: (
      <ShellPicture mode="account" title="Notifications" unread={3}>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6"><NotificationListPage /></div>
      </ShellPicture>
    ),
  },
  settings: {
    member: true,
    node: (
      <ShellPicture mode="account" title="Account settings" unread={3}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6"><DmSettingsCard closed /></div>
      </ShellPicture>
    ),
  },
  states: {
    member: true,
    node: (
      <div className="flex min-h-svh flex-col gap-10 bg-background p-6 text-foreground">
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">The bell</h2>
          <div className="flex flex-wrap items-end gap-8">
            {[0, 3, 12].map((n) => (
              <div key={n} className="flex flex-col items-center gap-3">
                <BellButton unread={n} />
                <span className="text-xs text-muted-foreground">{n === 0 ? "Nothing unread" : `${n} unread`}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Nothing yet</h2>
          <NotificationPopoverEmpty />
        </section>
      </div>
    ),
  },
}
const manifest: Record<string, boolean> = {}
for (const [name, s] of Object.entries(scenes)) {
  writeFileSync(`${out}/${name}.body.html`, renderToStaticMarkup(<>{s.node}</>))
  manifest[name] = s.member
}
writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest))
