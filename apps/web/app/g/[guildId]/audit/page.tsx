"use client"

import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"
import { HugeiconsIcon } from "@hugeicons/react"
import { Clock01Icon } from "@hugeicons/core-free-icons"

import { UserAvatar } from "@/components/app/guild-avatar"
import { useGuild } from "@/components/app/guild-context"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

const ACTION_LABELS: Record<string, string> = {
  "settings.update": "Changed settings",
  "tracker.create": "Created tracker",
  "tracker.update": "Edited tracker",
  "tracker.delete": "Deleted tracker",
  "stream.add": "Added live alert",
  "stream.update": "Edited live alert",
  "stream.remove": "Removed live alert",
}

const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

export default function AuditPage() {
  const { guildId } = useGuild()
  const rows = useQuery(api.guilds.auditLog, { guildId })

  if (rows === undefined) return <Skeleton className="h-64 max-w-4xl" />
  if (rows.length === 0) {
    return (
      <Empty className="max-w-4xl border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HugeiconsIcon icon={Clock01Icon} />
          </EmptyMedia>
          <EmptyTitle>Nothing yet</EmptyTitle>
          <EmptyDescription>Changes made from Discord or this dashboard show up here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <Card className="max-w-4xl">
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>What</TableHead>
              <TableHead>From</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row._id}>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {formatter.format(row.at)}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <UserAvatar name={row.actorName ?? "?"} avatarUrl={row.actorAvatarUrl} className="size-6" />
                    <span className="truncate">{row.actorName ?? row.actorId}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col">
                    <span>{ACTION_LABELS[row.action] ?? row.action}</span>
                    {row.details && <span className="text-muted-foreground">{row.details}</span>}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{row.source === "discord" ? "Discord" : "Dashboard"}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
