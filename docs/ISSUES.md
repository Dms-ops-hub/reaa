# Issues and risks

## Security

This repository is public and the app is live, so security findings are not listed here. They are kept separately by the maintainers.

## Data and correctness

| # | Issue | Where | Suggested change |
|---|---|---|---|
| DATA-1 | The database cannot be rebuilt from this repository. The `krera_*` tables, the query function, the storage bucket and its clean-up job have no SQL files here | `supabase/migrations/` | Export the current structure and commit it |
| DATA-2 | Match scores are partly invented. Exact matches get 0.99, and missing scores become 0.85 or 0.88. Built-in notes start at 0.5 | `lib/rag/engine.ts:787`, `809`, `903`, `928`, `1001` | Show "exact" or "similar" instead of a made-up number |
| DATA-3 | 13 legal notes, with rates and fees, are written into the code. At least two are wrong (see [bug 4](BUGS.md#bug-4)), and a legal change needs a new version of the app | `lib/rag/engine.ts:21-164` | Move them to the legal store, with a date and a source, and have a lawyer check them |
| DATA-4 | The date of the data ("August 2026") is typed into the disclaimer page, the header and the text under the input box. A new import does not change it. The answers do not mention it | `app/disclaimer/page.tsx:95-167`, `325`, `components/layout/Header.tsx:79`, `components/chat/ChatInput.tsx:568` | Store the import date in the database and show it with each answer |
| DATA-5 | The import scripts in the `temp_*` folders cannot be run a second time. Every court case is added again, and so is every complaint without a number, so counts double. Document lists that already exist are not updated, but the script counts them as inserted | `temp_supabase_ingestion/ingest_sql.ts:239-290`, `305-340`, `459-467`; `temp_astra_ingestion/ingest_astra_links.ts:403-411` | Give court cases a unique key, replace existing entries, and keep one documented import script |
| DATA-6 | If the quota cannot be read, the page shows 5 questions left. Asking then fails as "limit reached" | `lib/quota-service.ts:32-41`, `81-89` | Show "temporarily unavailable" in both cases |
| DATA-7 | The "limit reached (5/5)" text is fixed. Changing the limit in one place leaves the text wrong | `app/api/chat/route.ts:194`, `components/chat/ChatInput.tsx:355`, `409`, `556` | Use the number from the quota |
| DATA-8 | The search picks stores by English word lists. New topics need a code change | `lib/rag/engine.ts:171-376` | Let the model choose first, with the lists as a backup |

## Reliability and operations

| # | Issue | Effect | Suggested change |
|---|---|---|---|
| OPS-1 | No time limit on calls to Azure, Gemini, Pinecone or Astra. When Azure is busy, the app waits up to 3 x 30 seconds without telling the person | A hanging service leaves the person waiting | Set limits, for example 60 seconds for the model and 10 for search. Show "still working" |
| OPS-2 | The build does not run any test. `tests/` holds scripts that must be started by hand with live keys | Broken routing reaches users | Turn the routing checks into real tests. They need no keys |
| OPS-3 | `.env.example` lacks the Azure settings, `LLM_PROVIDER` and the two `NEXT_PUBLIC_*` values | A new setup silently uses Gemini, or sign-in fails | Add them |
| OPS-4 | The README describes Gemini as the main model. Since commit `ac42bf8` it is Azure | Wrong expectations about cost and privacy | Update it |
| OPS-5 | `deploy/redirect-host.cjs` changes Node's web server to repair one redirect | Surprising, and it must be kept in step with Node | Fix `app/auth/callback/route.ts` to use the forwarded host, then delete the file |
| OPS-6 | The health check is the login page | It says nothing about the databases or the AI | Add `/api/health` |
| OPS-7 | Search needs Google even though Azure writes the answers. If Google fails, the search returns unrelated records | See [bug 3](BUGS.md#bug-3) | See [bug 3](BUGS.md#bug-3) |
| OPS-8 | Generated database queries are printed to the log, twice | Noise, and questions can be read from the logs | Remove, or log only at debug level |
| OPS-9 | There is no error page (`app/error.tsx`) | One mistake in one part of the screen empties the whole page, as in [bug 1](BUGS.md#bug-1) | Add `app/error.tsx` with a "Reload" button |
| OPS-10 | Token use, waiting time and failed models are not recorded. The code to report the token use exists, but nothing uses it (`onUsage` in `lib/azure-foundry.ts:134`, `628`) | Nobody sees rising costs or how often the backup answers | Log one line per question with model, tokens, seconds and result |

## Privacy

- Questions go to Google (search) and Microsoft Azure (answers). PDFs go to Google and are also stored in Supabase. The disclaimer page does not mention it. The app should say so before the first upload.
- The README says that a database job deletes uploaded PDFs after one hour. That job is not in this repository, so check in Supabase that it exists and runs.
- The browser keeps a full copy of every chat. It stays there after signing out. Clear it at sign-out, at least on shared computers.
