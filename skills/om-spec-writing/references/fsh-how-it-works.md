# How It Works diagrams (FSH fork)

A reader should see how the change runs before reading its parts. Prose spread over Data Model,
API Contracts and Edge Cases rarely shows which module calls which, in what order, and what
happens when a step fails.

**Required** when the change spans two or more modules, involves an external system, or adds a
background job, a retry, or an entity lifecycle. Otherwise leave the section out.

Mermaid, at most three diagrams, each only when it applies:

1. `flowchart` — the module map: which modules and external systems take part, and what crosses
   between them.
2. `sequenceDiagram` — the main path end to end, with failures in `alt` blocks (timeout,
   rejection, retries exhausted) and what the user sees then.
3. `stateDiagram-v2` — the lifecycle of an entity or a job: every state, and what moves it.

Label every arrow with the real command, event, job or endpoint name (`invoice.send`,
`invoice.sent`, `POST /api/invoices/:id/send`), never a paraphrase ("sends", "notifies"). A
reader should be able to search the code or the spec for each label.

When the flow runs through specs that are not merged yet, draw it through them and list each
disagreement between this spec and those under Open Questions.

```mermaid
sequenceDiagram
  participant UI
  participant Invoices
  participant Mailer as Mail provider
  UI->>Invoices: POST /api/invoices/:id/send
  Invoices->>Mailer: invoice.send (job)
  alt provider rejects or times out
    Mailer-->>Invoices: error
    Invoices->>Invoices: invoice.send retried 3x, then invoice.send_failed
    Invoices-->>UI: status "Not sent", Retry button
  else accepted
    Mailer-->>Invoices: 202
    Invoices-->>UI: invoice.sent, status "Sent"
  end
```
