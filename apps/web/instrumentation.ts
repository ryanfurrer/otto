// Next calls this for errors thrown while it renders a page or runs a route on the server.
import type { Instrumentation } from "next"

import { reportServerError } from "@/lib/report-server-error"

export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  await reportServerError(`${context.routeType} ${context.routePath}`, error)
}
