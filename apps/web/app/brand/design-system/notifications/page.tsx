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
 * A design-only page for FB-73: the notification center's parts, drawn with made-up notifications. Not linked
 * from the brand tabs; the proposal (docs/design/notifications.md) links here.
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

      <BrandSection id="list" title="The list page" description="/account/notifications, a feed with Show more.">
        <div className="max-w-3xl">
          <NotificationListPage />
        </div>
      </BrandSection>

      <BrandSection id="settings" title="DM settings" description="A Notifications card on Account settings.">
        <div className="max-w-2xl">
          <DmSettingsCard closed />
        </div>
      </BrandSection>
    </div>
  )
}
