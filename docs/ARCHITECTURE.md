# Architecture

## In one paragraph

REAA is one Next.js 14 app: the pages and the server routes live together. A signed-in person sends a question to `/api/chat`. The server takes one question off their quota, decides which data stores fit the question, collects matching records, and asks an AI model to write the answer. The answer is streamed back word by word. If the model wants numbers, it writes a database query and the server runs it. Chats are saved in the browser and in Supabase.

## System overview

```mermaid
flowchart LR
    U[Person in a browser] --> P[Next.js pages]
    P -->|question, PDF| C["/api/chat"]
    P -->|sign in, chats, PDF copy| S[(Supabase)]
    C --> R[Question router and search<br/>lib/rag/engine.ts]
    R -->|question to numbers| G[Google Gemini]
    R --> PC[(Pinecone<br/>law, projects, complaints, court cases)]
    R --> A[(Astra DB<br/>document links)]
    C -->|write the answer| F[Azure Foundry<br/>gpt-oss-120b]
    C -->|PDFs, or when Foundry fails| G
    C -->|statistics queries, quota| S
```

## Code map

| Path | What it does |
|---|---|
| `app/page.tsx` | Main chat page |
| `app/login/page.tsx` | Google sign-in page with a background video |
| `app/disclaimer/page.tsx` | Legal notice: where the data comes from and how old it is |
| `app/share/[id]/` | Read-only view of a shared chat, with "continue" |
| `app/actions/fork-consultation.ts` | Copies a shared chat into your own account |
| `app/auth/callback/route.ts` | Finishes the sign-in |
| `app/api/chat/route.ts` | The main route: quota, search, AI answer, prewritten answers |
| `app/api/quota/route.ts` | How many questions are left |
| `app/api/upload/route.ts` | Backup path for storing a PDF |
| `lib/rag/engine.ts` | Chooses the data stores and collects records |
| `lib/rag/lexicon.ts` | Kannada and Hindi legal words, and the "statistics" words |
| `lib/rag/prompts.ts` | Instructions for the AI model |
| `lib/azure-foundry.ts` | Talks to the Azure model, with retries |
| `lib/supabase-service.ts` | Runs the AI-written database queries and document lookups |
| `lib/quota-service.ts` | 5 questions per person |
| `hooks/useChatSession.ts` | Saves and loads chats (browser and Supabase) |
| `hooks/useStreamingChat.ts` | Sends questions and reads the streamed answer |
| `hooks/use-liquid-stream.ts` | Shows the streamed answer smoothly, letter by letter |
| `hooks/useSpeechToText.ts` | Dictation with the browser's speech recognition |
| `components/chat/EmptyState.tsx` | Start page of a new chat with suggested questions |
| `lib/utils.ts` | Small helpers: IDs, dates, suggestions taken from an answer |
| `temp_ingestion/`, `temp_astra_ingestion/`, `temp_supabase_ingestion/` | One-off scripts that loaded the data. Not part of the app |
| `middleware.ts` | Refreshes the sign-in and sends visitors to `/login` |
| `deploy/` | Dockerfile and a small redirect fix for hosting outside Vercel |

## Asking a question

```mermaid
sequenceDiagram
    actor P as Person
    participant W as Page
    participant C as /api/chat
    participant Q as Supabase
    participant V as Pinecone and Astra
    participant M as AI model
    P->>W: Types a question
    W->>C: Question and chat history
    C->>Q: Who is this? Take one question off the quota
    alt No questions left
        C-->>W: 429 "limit reached"
    end
    C->>C: Choose data stores from the words used
    C->>V: Find the closest records
    V-->>C: Records with sources
    C-->>W: Sources (shown at once)
    C->>M: Question, records, last 4 messages
    alt Model asks for numbers
        M-->>C: A database query
        C->>Q: Run it (SELECT or WITH only)
        Q-->>C: Rows
        C->>M: Question and rows
    end
    M-->>C: Answer
    C-->>W: Answer, piece by piece
    W->>Q: Save both messages
```

The server sends these events, in this order: `quota`, `status`, `routing`, `citations`, `token` (many), `done`. An `error` event can replace the rest.

## Choosing where to look

`analyzeQueryAndRoute` in `lib/rag/engine.ts` checks these rules from top to bottom and uses the first that fits.

```mermaid
flowchart TD
    Q[Question] --> A{Complaint number?<br/>CMP/...}
    A -->|yes| A1[Complaints and court cases,<br/>exact match]
    A -->|no| B{Project number?<br/>PRM/KA/RERA/...}
    B -->|yes| B1[Projects, links, complaints,<br/>court cases, exact match]
    B -->|no| C{Statistics words?<br/>total, count, how many...}
    C -->|yes| C1[SQL database plus one store]
    C -->|no| D{Kannada or Hindi<br/>legal words?}
    D -->|yes| D1[Stores matching those words]
    D -->|no| E{Known English words?}
    E -->|yes| E1[Every store that matches]
    E -->|no| F[Ask the AI model to choose]
    F -->|fails| G[Search everything]
```

After this, up to 4 of the 13 built-in legal notes in `engine.ts` are added, if they belong to a chosen store.

## Which AI model answers

```mermaid
flowchart TD
    S[Records collected] --> P{PDF attached?}
    P -->|yes| G[Gemini]
    P -->|no| L{LLM_PROVIDER = gemini?}
    L -->|yes| G
    L -->|no| F[Azure Foundry gpt-oss-120b]
    F -->|error or empty| G
    G -->|error| G2[Next Gemini model in the list]
    G2 -->|all fail| X[Prewritten answer from route.ts]
```

Search always needs Gemini, even when Azure writes the answer, because Gemini turns the question into numbers for the search (`gemini-embedding-001`, 3,072 values). If that call fails, the app continues with made-up numbers ([bug 3](BUGS.md#bug-3)).

The search returns the nearest 12 records from the law store, 8 lists of document links, and 5 records from each other store. There is no lowest score.

## Attaching PDFs

- Up to 2 files, 2 MB each, 3 MB together (`lib/upload-limits.ts`).
- The page stores a copy in the Supabase bucket `temp_documents`, then also sends the file itself to `/api/chat`.
- The server sends the PDF to Gemini, together with up to 4,000 characters of text taken from it.
- The PDF is used for that one question only.

## Sharing a chat

```mermaid
sequenceDiagram
    actor A as Owner
    actor B as Other person
    participant S as /share/[id]
    participant D as Supabase
    A->>A: Copies the link from the header
    B->>S: Opens the link
    S->>S: Not signed in? Go to /login first
    S->>D: Load the chat
    D-->>S: Chat and messages
    S-->>B: Read-only view
    B->>S: Continue this consultation
    S->>D: Copy the chat into B's account
    S-->>B: Opens /?id=new-chat
```

## Data

```mermaid
erDiagram
    USERS ||--o{ CONSULTATIONS : owns
    USERS ||--o| USER_QUERY_LIMITS : has
    CONSULTATIONS ||--o{ MESSAGES : contains
    KRERA_PROJECTS ||--o{ KRERA_COMPLAINTS : "registration_number"
    KRERA_PROJECTS ||--o{ KRERA_LITIGATIONS : "registration_number"
    CONSULTATIONS {
        text id PK
        uuid user_id FK
        text title
        jsonb active_namespaces
        timestamptz updated_at
    }
    MESSAGES {
        text id PK
        text consultation_id FK
        uuid user_id FK
        text role
        text content
        jsonb citations
        text status
    }
    USER_QUERY_LIMITS {
        uuid user_id PK
        int query_count
        timestamptz last_query_at
    }
    KRERA_PROJECTS {
        text registration_number PK
        text project_name
        text promoter_name
        text district
        numeric total_project_cost
        text status
    }
    KRERA_COMPLAINTS {
        text complaint_number PK
        text registration_number
        text status
    }
    KRERA_LITIGATIONS {
        int id PK
        text case_number
        text registration_number
        text status
    }
```

`USERS` is Supabase's own sign-in table. The `krera_*` tables are described in `lib/supabase-service.ts:344-377`. Their SQL is not in the repository. The AI is also told about a `project_documents` table. It is not a real table: those queries are answered from Astra DB instead.

| Store | Content |
|---|---|
| Pinecone `rera-legal` | Act, rules, circulars |
| Pinecone `rera-projects` | Registered projects |
| Pinecone `rera-complaints` | Complaints |
| Pinecone `rera-litigation` | Court cases |
| Astra `rera_links` | Links to project documents |
| Browser storage | A full copy of the person's chats |

## Routes

| Route | Purpose |
|---|---|
| `GET /` | Chat page. Visitors go to `/login` |
| `GET /login` | Sign-in page. Also the health check |
| `GET /auth/callback` | End of the sign-in |
| `GET /share/[id]` | Shared chat |
| `GET /disclaimer` | Legal notice |
| `POST /api/chat` | Ask a question (streamed answer) |
| `GET /api/quota` | Questions left |
| `POST /api/upload` | Store a PDF when the direct upload fails |
| `GET /api/share/[id]` | Shared chat as data. No page uses it |

## Hosting

```mermaid
flowchart LR
    D[Push to main] --> W[GitHub workflow<br/>builds the image]
    W --> R[(Company container registry)]
    R --> P[Deploy script<br/>in the platform repo]
    P --> A[Azure Container App reaa<br/>0.5 CPU, 1 GB, 0 to 2 copies]
```

The app sleeps when nobody uses it, so the first visit after a pause is slow. Changes in `docs/` do not start a build.

## Settings

| Name | Needed | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes, at build time | Sign-in from the browser |
| `SUPABASE_URL` | Yes | Server access to Supabase |
| `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY` | Yes | Quota, statistics, sharing |
| `GEMINI_API_KEY` | Yes | Search, PDFs, backup answers |
| `GEMINI_CHAT_MODEL`, `GEMINI_EMBEDDING_MODEL` | No | Defaults: `gemini-3.5-flash`, `gemini-embedding-001` |
| `AZURE_FOUNDRY_ENDPOINT`, `AZURE_FOUNDRY_API_KEY` | For Azure answers | Without them every answer comes from Gemini |
| `AZURE_FOUNDRY_MODEL`, `AZURE_REASONING_EFFORT` | No | Defaults: `gpt-oss-120b`, `medium` |
| `LLM_PROVIDER` | No | Set to `gemini` to skip Azure |
| `PINECONE_API_KEY`, `PINECONE_HOST`, `PINECONE_INDEX` | Yes | Record search |
| `ASTRA_DB_API_ENDPOINT`, `ASTRA_DB_APPLICATION_TOKEN`, `ASTRA_DB_COLLECTION` | For document links | Document search |

## Run it locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Then open http://localhost:3005. Add the Azure and `NEXT_PUBLIC_*` settings yourself: `.env.example` does not list them.
