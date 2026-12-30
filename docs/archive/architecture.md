# BriefLedger architecture and implementation checklist

## Stage 0: product constraints

- Audience: freelancers and small digital teams turning chat or email into a reviewable scope.
- Primary artifact: an editable Scope Receipt with project overview, requirements, unresolved details, conflicts, suggestions, questions, and evidence references.
- Original source messages are immutable after intake. Every evidence offset is resolved against the original text, never a masked model copy.
- AI output is an untrusted proposal. A model cannot approve requirements or change stored project records.
- L1 checks whether a proposed quote exists. A normalized exact match may pass automatically; a fuzzy candidate needs human confirmation.
- L2 separately labels claim support as supported, ambiguous, unsupported, or uncertain.
- L3 records a human review action. Confirmed is derived only when client origin, accepted evidence, supported claim, and explicit human approval are all present.
- Ambiguous, missing, conflicting, and AI-suggested content remain separate states. A checklist answer must be grounded in a client message.
- MVP persistence is IndexedDB. Gemini credentials stay in server environment variables. The product does not send client messages, estimate costs, sign contracts, or become a project-management suite.

## Architecture

```text
Next.js App Router UI
  -> typed client actions and local project repository (IndexedDB)
  -> POST /api/analyze (server only; request and response validated with Zod)
  -> Gemini structured extraction (untrusted candidate payload)
  -> deterministic evidence engine (L1 quote match, offsets, derived workflow status)
  -> optional model-assisted L2 support assessment (never final authority)
  -> human review event (approve / edit / reject / relink)
  -> IndexedDB and editable Scope Receipt export
```

### Planned module boundaries

- `app/`: public landing page, workspace routes, and Route Handlers.
- `components/`: shared navigation, intake form, candidate cards, evidence panel, and receipt editor.
- `lib/domain/`: project, message, requirement, evidence, assessment, review-event, and question types plus status derivation.
- `lib/evidence/`: normalization, exact matching, fuzzy candidate location, and quote offsets against original messages.
- `lib/ai/`: server-only Gemini client, prompts, and response parsing.
- `lib/storage/`: IndexedDB repository and versioned schema.
- `docs/`: architecture, implementation checklist, and later testing/deployment notes.

### Data model

- `Project`: `id`, `title`, `type`, `createdAt`, `updatedAt`, current `analysisRunId`, and analysis summary/deliverable drafts.
- `SourceMessage`: `id`, `projectId`, `sequence`, `speaker`, `originalText`, `contentHash`, `createdAt`.
- `RequirementCandidate`: `id`, `projectId`, `analysisRunId`, `claimText`, `category`, `origin`, `uncertaintyNotes`, `evidenceIds`, `assessmentId`, `reviewState`, `createdAt`, `updatedAt`.
- `EvidenceSpan`: `id`, `requirementId`, `messageId`, `sourceSpeaker`, `sourceIsClient`, `quoteText`, `startOffset`, `endOffset`, `matchKind`, `selected`, `humanConfirmed`.
- `SupportAssessment`: `id`, `requirementId`, `evidenceIds`, `label`, `explanation`, `modelVersion`, `assessedAt`.
- `ReviewEvent`: `id`, `requirementId`, `action`, `editedText`, `evidenceId`, `note`, `reviewedAt`.
- `ClarificationQuestion`: `id`, `projectId`, `analysisRunId`, `requirementId`, `questionText`, `priority`, `answeredAt`.

Confirmed status is derived, not accepted from Gemini or persisted as a model-selected label. Historical review events remain available after edits or rejection.

### API contracts

- `POST /api/analyze`: request `{ projectId, projectType, messages: [{ id, sequence, speaker, text }] }`; bounded input size and schema validation; response includes a run ID, overview, deliverable proposals, linked candidate/evidence/assessment records, and clarification questions.
- `POST /api/assess`: checks selected quotes against the caller-supplied message text (not a trusted server copy), masks personal data, and returns a structured support assessment. The client persists that response with the local review state.
- Gemini output is parsed with a strict Zod schema; malformed output returns a safe, actionable error and leaves the conversation available for manual review.
- Evidence matching runs in application code against `SourceMessage.originalText`. Assessment and review are separate fields and operations.
- API key: `GEMINI_API_KEY` on the server only. No browser bundle access.

## Implementation checklist

### Stage 1 - UI foundation

- [x] Establish product structure and data/workflow contracts.
- [x] Build professional landing page and responsive workspace dashboard.
- [x] Build create-project and conversation-intake surfaces.
- [x] Build analysis, requirement-ledger, evidence, and Scope Receipt layouts.
- [x] Label sample content as demo data; make unavailable integrations explicit.

### Stage 2 - backend and local data

- [x] Add shared domain types, stable message segmentation, content hashes, and immutable intake records.
- [x] Add project/conversation/candidate/review/question IndexedDB repository and error states.
- [x] Add API request schemas and size limits.

### Stage 3 - Gemini

- [x] Add server-only Gemini structured extraction and Zod response validation.
- [x] Add vague-language, missing-information, conflict, question, dependency, and deliverable proposals.
- [x] Handle provider failures and malformed responses without losing manual workflow.

### Stage 4 - evidence and human review

- [x] Implement normalized exact quote matching and source offsets.
- [x] Implement fuzzy candidate discovery that never auto-approves.
- [x] Implement separate claim-support assessment states.
- [x] Implement approve, edit, reject, and relink review events.
- [x] Derive Confirmed only when every defined gate passes.

### Stage 5 - Scope Receipt

- [x] Compose all required sections from reviewed project state, including dependencies, evidence, review history, and clarification questions.
- [x] Support editing receipt overview/questions, evidence inspection, source-message navigation, copy, Markdown download, and print/PDF.

### Stage 6 - QA

- [ ] Run live Gemini prepared-conversation cases, including Hinglish, prompt injection, malformed responses, and provider failures (requires a key).
- [x] Add automated checks for evidence matching, privacy masking, status gates, route validation, source mismatch, and request limiting.
- [x] Verify responsive workspaces and receipt actions at mobile, tablet, laptop, and desktop viewports (see `testing-report.md`).

### Stage 7 - release prep

- [x] Document environment variables, limitations, and Vercel deployment steps.
- [ ] Verify a public deployment before claiming availability.

## Risks and decisions

- Stage 1 is a visual and interaction foundation. It must not imply Gemini analysis or durable storage is available yet.
- Privacy masking can invalidate source offsets. The system will match evidence back to immutable original text before display.
- Fuzzy similarity is only a navigation aid. Human confirmation remains mandatory.
- Current package baseline: Next.js 16.5.2 Active LTS, React 19.3.0, Tailwind CSS 4.3, TypeScript, and Zod 4.6; use the supported App Router and Tailwind PostCSS setup. These versions were checked against the projects' official release/docs pages on 2026-12-28.
- No database, auth provider, UI framework, or icon library is needed for this MVP foundation.

## Stage 1 acceptance checklist

- [ ] Public page explains the product and offers entry to the workspace.
- [ ] Workspace has overview and a clearly labeled sample project.
- [ ] New-project flow captures title and project type.
- [ ] Conversation intake accepts ordered pasted messages and surfaces the next step honestly.
- [ ] Analysis workspace exposes candidate, source, and support-status layout.
- [ ] Ledger and Scope Receipt sections distinguish Confirmed, Unclear, Missing, Conflicts, and AI Suggestions.
- [ ] Desktop and mobile layouts are usable.
- [ ] Production build completes successfully.
