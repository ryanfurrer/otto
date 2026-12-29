import { describe, expect, it } from "vitest"

import { editedForm, type DraftEdits } from "./draft-edits"

type Draft = { name: string }
type Form = { name: string; edited?: boolean }
const fromDraft = (draft: Draft): Form => ({ name: draft.name })

describe("editedForm", () => {
  it("shows Otto's draft before any edits", () => {
    expect(editedForm(null, { name: "Kudos" }, fromDraft)).toEqual({ name: "Kudos" })
  })

  it("keeps edits while the draft is the same, even as a new object", () => {
    const edits: DraftEdits<Form> = { source: JSON.stringify({ name: "Kudos" }), form: { name: "Thanks", edited: true } }
    expect(editedForm(edits, { name: "Kudos" }, fromDraft)).toEqual({ name: "Thanks", edited: true })
  })

  it("starts over when Otto sends a new draft", () => {
    const edits: DraftEdits<Form> = { source: JSON.stringify({ name: "Kudos" }), form: { name: "Thanks", edited: true } }
    expect(editedForm(edits, { name: "Props" }, fromDraft)).toEqual({ name: "Props" })
  })
})
