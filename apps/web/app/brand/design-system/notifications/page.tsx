"use client"

import { BrandSection, SpecimenLabel } from "../../parts"
import {
  BellButton,
  DmSettingsCard,
  NotificationListPage,
  NotificationPopover,
  NotificationPopoverEmpty,
  SAMPLE,
} from "./mockups"

/*
 * The notification center's parts (FB-73), drawn with made-up notifications so every state can be seen at once,
 * including kinds that haven't shipped (reminders, staff). The real ones are in components/app/notifications.tsx and
 * app/account/notifications; this page is the design they follow (docs/design/notifications.md). Linked from
 * the design system page.
 */
export default function NotificationsPreviewPage() {
  return (
    <div className="flex flex-col gap-10 pb-16">
      <title>Notifications (design)</title>
      <BrandSection
        id="bell"
        title="The bell"
        description="In the top bar, before the account menu, in every mode. The count is everything unread."
      >
        <div className="flex flex-wrap items-end gap-8">
          {[0, 3, 12].map((count) => (
            <div key={count} className="flex flex-col items-center gap-3">
              <BellButton unread={count} />
              <SpecimenLabel>{count === 0 ? "Nothing unread" : `${count} unread`}</SpecimenLabel>
            </div>
          ))}
        </div>
      </BrandSection>

      <BrandSection id="popover" title="The popover" description="The newest 6. Opening one marks it read.">
        <div className="flex flex-wrap items-start gap-8">
          <NotificationPopover notices={SAMPLE} />
          <NotificationPopoverEmpty />
        </div>
      </BrandSection>

      <BrandSection id="list" title="The list page" description="/account/notifications, a feed with Show more. Grouped by day, with Mark as read on each row.">
        <div className="max-w-3xl">
          <NotificationListPage />
        </div>
      </BrandSection>

      <BrandSection id="settings" title="DM settings" description="A Discord DMs card at the bottom of the notifications page. Off until you turn a switch on.">
        <div className="max-w-2xl">
          <DmSettingsCard closed />
        </div>
      </BrandSection>
    </div>
  )
}
