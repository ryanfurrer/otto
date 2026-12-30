"use client"

import * as React from "react"
import Link from "next/link"
import { useMutation } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { AiMagicIcon } from "@hugeicons/core-free-icons"

import { useGuild } from "@/components/app/guild-context"
import { TEXT_LINK } from "@/components/app/links"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Icon } from "@/components/ui/icon"
import { toast } from "@/components/ui/toast"
import { trackSettings } from "@/lib/analytics"
import { errorMessage } from "@/lib/errors"

/** What turning on AI features sends, said wherever someone can turn them on. */
export const AI_DATA_NOTE = "Otto sends only the messages each one needs, plus your saved replies, to Anthropic."

/** Overview's question for a server where nobody has turned AI features on or off yet. */
export function AiFeaturesPrompt() {
  const { guildId } = useGuild()
  const update = useMutation(api.guilds.updateSettings)
  const [saving, setSaving] = React.useState(false)

  const choose = async (aiFeatures: boolean) => {
    setSaving(true)
    try {
      await update({ guildId, aiFeatures })
      trackSettings("server", { aiFeatures })
      toast.add({
        title: aiFeatures ? "AI features are on" : "You can turn them on later in Settings",
        type: "success",
      })
    } catch (error) {
      toast.add({ title: "Couldn't save", description: errorMessage(error), type: "error" })
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Icon icon={AiMagicIcon} className="size-4" />
          Turn on AI features?
        </CardTitle>
        <CardDescription className="max-w-2xl text-pretty">
          Members can ask @Otto anything and catch up on channels with /summarize. {AI_DATA_NOTE}{" "}
          <Link href={`/g/${guildId}/settings#ai`} className={TEXT_LINK}>
            See what turns on
          </Link>
        </CardDescription>
      </CardHeader>
      <CardFooter className="grid grid-cols-2 gap-2 sm:flex sm:flex-row-reverse sm:justify-end">
        <Button variant="outline" disabled={saving} onClick={() => void choose(false)}>
          Not now
        </Button>
        <Button disabled={saving} onClick={() => void choose(true)}>
          Turn on
        </Button>
      </CardFooter>
    </Card>
  )
}
