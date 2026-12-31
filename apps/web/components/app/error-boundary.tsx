"use client"

import * as React from "react"

import { reportError } from "@/lib/analytics"

/** Keeps a problem in one part of a page from taking the rest down: shows `fallback` in its place and reports it. */
export class ErrorBoundary extends React.Component<
  { context: string; fallback: React.ReactNode; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    reportError(this.props.context, error)
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
