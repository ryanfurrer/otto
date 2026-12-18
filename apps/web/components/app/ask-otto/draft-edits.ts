import * as React from "react"

/** Edits to one draft from Otto, tagged with that draft, so a new draft starts them over. */
export type DraftEdits<Form> = { source: string; form: Form } | null

/** The form to show: the edits if they're to this draft, otherwise the draft as Otto sent it. */
export function editedForm<Draft, Form>(
  edits: DraftEdits<Form>,
  draft: Draft,
  fromDraft: (draft: Draft) => Form
): Form {
  return edits?.source === JSON.stringify(draft) ? edits.form : fromDraft(draft)
}

/**
 * A draft's form as the person has edited it. Call it in the page, above the
 * wide and narrow layouts: they mount the draft card in different places, so
 * state kept in the card would reset when the window crosses between them.
 */
export function useDraftEdits<Draft, Form>(draft: Draft | undefined, fromDraft: (draft: Draft) => Form) {
  const [edits, setEdits] = React.useState<DraftEdits<Form>>(null)
  const source = draft === undefined ? "" : JSON.stringify(draft)
  const form = draft === undefined ? undefined : editedForm(edits, draft, fromDraft)
  const setForm = React.useCallback((next: Form) => setEdits({ source, form: next }), [source])
  return [form, setForm] as const
}
