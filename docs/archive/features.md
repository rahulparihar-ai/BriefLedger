# Feature guide

## Projects and source conversations

Create or edit a Website, E-commerce, or Mobile app project. Paste a conversation with messages separated by blank lines; optional speaker prefixes such as `Client:` are retained. Saved messages get stable IDs, sequence numbers, and SHA-256 fingerprints. Existing source messages are read-only. Add later messages to append to the thread.

Project data is stored in IndexedDB for this browser profile and origin.

## Analysis and evidence

Requesting analysis sends the saved conversation to the server API. Email and phone-like values are masked before Gemini. Gemini returns schema-checked proposals; application code matches its quotes against original messages. Exact evidence is selected. A probable match stays unselected until a person relinks it.

Candidate status separates missing information, unclear statements, conflicts, AI suggestions, and supported client requirements. Support assessment and human approval are separate gates. A suggestion never becomes confirmed through model output alone.

## Human review

Requirement cards show status, evidence, and assessment. Reviewers can edit a claim, add a note, reject a candidate, or relink evidence. Claim edits and evidence changes invalidate the previous support assessment and require reassessment. Review actions are recorded with timestamps; rejected candidates appear outside active receipt scope.

## Clarification questions and Scope Receipt

The Scope Receipt includes project information, an editable overview, status sections, dependencies, AI suggestions, evidence quotes with source-message links, assessment and review history, deliverable ideas, clarification questions, and rejected items. Editing the overview and questions saves in a single IndexedDB transaction. Reopen the project to retrieve the saved values.

Use **Copy Markdown**, **Copy questions**, or **Download Markdown** to share text. **Print / Save as PDF** opens the browser print dialog; choose Save as PDF there. Print styles hide workspace navigation and format the receipt as a document. No receipt or question is sent to a client automatically.

## What the app does not provide

The MVP does not include accounts, cloud project sync, collaborative editing, project deletion, a built-in PDF file generator, or automatic client messaging. See [known limitations](known-limitations.md).
