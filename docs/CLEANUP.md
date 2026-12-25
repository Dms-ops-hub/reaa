# Clean-up

Checked by searching the whole repository for each name.

## Files that can go

| Path | Why |
|---|---|
| `components/ui/BuildingWireframe.tsx` (451 lines) | Nothing imports it |
| `components/ui/IsometricCity.tsx` (164 lines) | Nothing imports it |
| `app/api/share/[id]/route.ts` (79 lines) | Nothing calls it. The share page loads the chat itself |
| `temp_ingestion/` | First version of the link import, replaced by `temp_astra_ingestion/` |
| `temp_diagnostics/diagnose_retrieval.py` | One-time check |
| `visualize_audit_results.py`, `audit_charts/` (1.5 MB), `reaa-audit-report.md`, `reaa-version-history.html` | Reports, not part of the app |
| `REAA_Pitch_Deck.pptx`, `REAA_Pitch_Deck_V2.pptx` | Presentations. Keep them on a shared drive |
| `scripts/test_gemini.ts` | One-time check |
| `scripts/apply-migration.js` | Does not apply anything. It prints instructions |

## Files to rename

`temp_astra_ingestion/` and `temp_supabase_ingestion/` are still needed to load data, and the README points to them. Move them to `scripts/ingest/`.

## Unused code

- Three fields of the legal word list are never read: `misinterpretationForbidden`, `context` and `statutoryReference` (`lib/rag/lexicon.ts:14-23` and every entry below). The same warnings are written out again in the language instructions from line 520 on.
- Unused imports and variables, found with the TypeScript compiler: `FileCheck` (`app/disclaimer/page.tsx:15`), `MAX_FILE_SIZE_BYTES` and `MAX_TOTAL_UPLOAD_BYTES` (`components/chat/ChatInput.tsx:10-11`), `badgeStyle` (`components/chat/CitationPill.tsx:16`, `components/ui/CitationModal.tsx:17`), `getNamespaceBadgeClasses` and `hasCitations` (`components/chat/MessageItem.tsx:22`, `213`), `UserIcon` (`components/layout/Sidebar.tsx:16`), `StreamStatus` (`hooks/useStreamingChat.ts:4`), `ReraNamespace` (`lib/rag/prompts.ts:1`).
- One keyword is broken: `'ಗೋದ್flag'` in `lib/rag/lexicon.ts:324` mixes Kannada letters with the word "flag" and can never match.

## Packages

`csv-parser` is only used by an import script. Move it to `devDependencies` so it is not part of the live image.

## Repeated code

| What | Where | Better |
|---|---|---|
| About 300 lines of prewritten legal answers in three languages inside the chat route | `app/api/chat/route.ts:796-1089` | Remove them (see [bug 2](BUGS.md#bug-2)) or move them to a data file |
| Handling of search results, once for exact matches and once for similar ones | `lib/rag/engine.ts:750-824` and `865-952` | One function |
| The AI routing code for Azure and for Gemini | `lib/rag/engine.ts:547-613` | One function that takes the model |
| PDF checks | `app/api/chat/route.ts:148-185`, `app/api/upload/route.ts:30-63`, `lib/upload-limits.ts` | Use `validatePdfSelection` everywhere |
| Turning a database message into a chat message | `app/share/[id]/page.tsx`, `app/api/share/[id]/route.ts`, `hooks/useChatSession.ts` | One helper. It also tries fields such as `text`, `response` and `parts` that the table does not have |
| Creating a Supabase admin client | 4 places | Use `getSupabaseClient()` |
| Rule "height means airport" | `app/api/chat/route.ts:235`, `lib/supabase-service.ts:66`, `251`, and the tool text | One place |

## Structure

- `app/api/chat/route.ts` has 1,090 lines and one function of about 700. Split it into input checks, search, Azure answer and Gemini answer.
- `lib/rag/engine.ts` mixes word lists, legal notes, routing and search. Move the lists and notes to their own files.
- The instructions for the AI contradict each other: the system prompt forbids answers from memory, and the text for an empty search asks for one (`lib/rag/prompts.ts:26`, `103`).
- Many values have the type `any`, so TypeScript cannot catch mistakes in search results or tool calls.
- `lib/azure-foundry.ts` converts Gemini tool descriptions into the other format. Define the tool once in a neutral form.
