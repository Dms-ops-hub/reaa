# Optimizations

| # | Change | Benefit | Effort |
|---|---|---|---|
| 1 | Do not generate Gemini answers twice | About half the cost and wait on that path | Small |
| 2 | Stream the first Azure answer | Text appears seconds earlier | Medium |
| 3 | Send each PDF once | Faster questions with files, less storage | Small |
| 4 | Load chat titles first, messages when opened | Faster start for regular users | Medium |
| 5 | Shrink the login video | 5.6 MB less on the first visit | Small |
| 6 | Skip the wide search after an exact match | Shorter prompts, better focus | Small |
| 7 | Look up documents in one call | Faster document questions | Small |
| 8 | Remember common questions | Less cost for the suggested questions | Medium |
| 9 | Smaller image | Faster start after sleeping | Small |
| 10 | Send the language instructions once | Shorter prompts, most of all in Kannada and Hindi | Small |

## 1. Do not generate Gemini answers twice

`app/api/chat/route.ts:622` asks Gemini for a full answer to see whether it wants a database query. If it does not, that finished answer is thrown away and the same question is asked again as a stream (line 701). The person waits for both and both are paid for. Start with a streaming call that has the tool attached, and react if a tool call arrives.

## 2. Stream the first Azure answer

`app/api/chat/route.ts:440` waits for the whole answer. Lines 518-524 then cut it into pieces of 35 letters with a short pause, which only looks like streaming. A long answer therefore shows nothing until it is complete. Use the streaming call with tools from the start.

## 3. Send each PDF once

The page uploads the PDF to storage and then sends the same file to `/api/chat` (`hooks/useStreamingChat.ts:141-204` and `286-288`). When files are present the server never uses the stored copy (`route.ts:274`, `316`). If the upload fails, the question is not sent at all, although the upload was not needed. Remove the upload step.

## 4. Load chat titles first

`hooks/useChatSession.ts:94-98` loads every message and source of every chat at each start, and writes all of it to browser storage as one text. Browsers allow about 5 MB. After that, saving fails without a message. Load the list of titles first and fetch messages when a chat is opened.

## 5. Shrink the login video

The background video is 5.6 MB. Compress it to about 1 MB, add a still picture for slow connections, and use `preload="metadata"`. The rule in `middleware.ts:17` skips pictures but not `.mp4`, so each request for the video also checks the sign-in. Add `mp4` to the list.

## 6. Skip the wide search after an exact match

For a question with a project number, `engine.ts` first finds the exact record and then always runs the general search too (line 827). That adds up to 23 unrelated records to the prompt. Run it only when the exact search finds nothing.

## 7. Look up documents in one call

`lib/supabase-service.ts:137-152` asks Astra once per registration number, one after another. A developer with 30 projects means 30 calls. Ask for all numbers together with `$in`.

## 8. Remember common questions

The start page offers fixed questions, and every answer suggests more. Store the question numbers (embedding) and the search result for a day. The model call can stay live.

## 9. Smaller image

Set `output: 'standalone'` in `next.config.mjs`. Next.js then copies only the files it needs instead of all of `node_modules`. Because the app sleeps when unused, a smaller image shortens the first visit.

## 10. Send the language instructions once

Each call to the model carries the language instructions twice: at the end of the system prompt and again after the question (`app/api/chat/route.ts:398` and `414` or `580`). For Kannada and Hindi that is 2 x 4,300 letters, and these scripts need more tokens per letter than English. Many rules are also repeated between the system prompt (9,700 letters) and the text around the question (2,600 letters). Keep each rule in one place.
