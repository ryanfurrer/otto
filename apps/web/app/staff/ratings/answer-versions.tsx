"use client"

import { useQuery } from "convex/react"
import { api } from "@repo/backend/convex/_generated/api"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

import { number, UsefulBar } from "./useful-bar"

const dayLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" })
/** "Dec 14" for a YYYY-MM-DD date, read as a calendar date. */
const since = (day: string) => dayLabel.format(new Date(`${day}T00:00:00Z`))

/**
 * How useful each version of the AI answer prompt is: its code, the model and
 * the effort. A version with too few votes shows no rate, only how far it
 * has to go, so a lucky first few don't read as a result.
 */
export function AnswerVersions() {
  const data = useQuery(api.staff.answerVersions)
  if (!data) return <Skeleton className="h-48" />

  const early = data.versions.some((version) => !version.enough)
  return (
    <Card>
      <CardHeader>
        <CardTitle>AI answer versions</CardTitle>
        <CardDescription className="text-pretty">
          How useful members found each version of the AI answer prompt over the last {data.days} days. A new prompt, model or
          effort is a new version. A version needs {data.minVotes} votes before a rate shows.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {data.versions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No AI answers have been rated in the last {data.days} days.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead className="hidden w-20 text-end sm:table-cell">Replies</TableHead>
                <TableHead className="w-36">Useful</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.versions.map((version) => {
                const votes = version.up + version.down
                return (
                  <TableRow key={`${version.prompt}/${version.model}`}>
                    <TableCell className="whitespace-normal">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-mono text-sm">{version.prompt}</span>
                        <span className="text-xs text-muted-foreground">
                          {version.model}, {version.effort ? `${version.effort} effort` : "effort not recorded"}
                        </span>
                        <span className="text-xs text-muted-foreground">Since {since(version.firstDay)}</span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-end tabular-nums sm:table-cell">
                      {number.format(version.replies)}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {version.enough ? (
                        <UsefulBar tally={version} />
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          Too few votes to say ({number.format(votes)} of {data.minVotes})
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
        {early && (
          <p className="text-xs text-muted-foreground text-pretty">
            Versions under {data.minVotes} votes show no rate yet. Votes are counted per person, so one reply can add more
            than one.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
