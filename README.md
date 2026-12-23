# Mindspace

A private workspace for what you read, think and question: a library, a commonplace book, a knowledge graph, and tools for examining how your views develop.

Built with Next.js, Tailwind CSS, Supabase (Postgres with pgvector, Auth, Storage), Recharts, a force-directed graph and the Claude API.

## Set up

You need [Node.js](https://nodejs.org) 22 or later and a free [Supabase](https://supabase.com) account.

1. **Get the code and install it.** In the project folder:

   ```bash
   npm install
   ```

2. **Create the database.** Make a project at supabase.com. Open **SQL Editor**, paste all of [`supabase/migrations/20261223000000_mindspace.sql`](supabase/migrations/20261223000000_mindspace.sql) and press **Run**. This creates the tables, the access rules and a private file bucket.

3. **Connect the app.** Copy `.env.example` to `.env.local`. Fill in the project URL and publishable key from **Project Settings → API Keys**.

4. **Turn on AI (optional).** Create a key at [platform.claude.com](https://platform.claude.com/settings/keys) and set `ANTHROPIC_API_KEY`. Use is billed to that account. On your own computer you can sign in with `ant auth login` instead ([CLI quickstart](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)).

5. **Start it**, then open http://localhost:3000 and create your account.

   ```bash
   npm run build && npm start
   ```

If you want password-reset and confirmation emails to work, add your address followed by `/auth/callback` under **Authentication → URL Configuration → Redirect URLs** in Supabase, for example `http://localhost:3000/auth/callback`.

### Import a folder of books

Choose **+ Source → Upload files or a folder** and drop the folder in. Subfolders are included. PDF, EPUB, Word, text, Markdown and HTML files are read; everything else is skipped. Importing the same folder again skips files already in your library.

Supabase's free plan limits each file to 50 MB and total storage to 1 GB. A larger file still gets an entry, without the file. Scanned books need OCR before they can be searched.

## How it treats AI

- **Recorded and inferred are kept apart.** A solid line or border means it comes from your records or you confirmed it. A dashed one means AI suggested it. A suggestion stays marked until you accept it, and the graph remembers where it came from.
- **Quotations are checked by the program, not by the model.** Every quotation AI offers is compared with the source text. If the words are not there, it is removed. Observations left with no evidence are discarded.
- **Strength is capped by evidence.** A finding that rests on one quotation is shown as weak, whatever the model says.
- **No assumed influence.** The app records that a work changed your mind only when you press "This influenced me".
- **Recommended works are looked up** in Open Library and Crossref, and the result is shown beside each title.
- **Nothing is sent to Anthropic in the background.** Text leaves your database only when you press an AI button, ask a question, or import with the title-page option ticked.

The default model, Claude Opus 5.6, requires Anthropic's 30-day data retention. If a safety check declines a request, the API retries it on another Claude model. Set `ANTHROPIC_MODEL` to use a different one.

Search by meaning uses a multilingual model that runs inside the app, so your text is not sent anywhere for it. It is downloaded from Hugging Face (about 120 MB) the first time it is needed. Until then, search matches words only.

## Privacy

Each table has row-level security, so the database returns a row only to the account that owns it. Files are in a private bucket and open through links that expire after ten minutes. The app does not use Supabase's service-role key.

If you put the app on a public address, set `ALLOWED_EMAILS`, or turn off new sign-ups in Supabase after creating your account. Otherwise strangers could register and use your AI budget.

**Settings → Export** gives you Markdown files that open in Obsidian, or everything as JSON.

## Hosting

Any host that runs a Node server works. The built-in search model needs roughly 1 GB of memory. Serverless hosts such as Vercel limit the size of a function, and that model is likely to exceed the limit; set `EMBEDDING_PROVIDER=openai` there. Hosting on Vercel has not been tested. Long AI tasks need a request limit of about five minutes.

## Development

Run everything on your own machine with Docker installed:

```bash
npx supabase start
```

Put the printed URL and publishable key in `.env.local`, then:

```bash
npm run dev
```

| Path | Contents |
| --- | --- |
| `app/` | Pages and API routes |
| `components/` | Interface |
| `lib/ai/tasks.ts` | Each AI task: its instructions, answer format and evidence checks |
| `lib/ai/refs.ts` | The quotation check |
| `lib/ai/chat.ts` | Assistant and document conversations |
| `lib/extract.ts` | PDF, EPUB, Word and web page reading |
| `lib/graph.ts` | Graph building, indirect links and routes |
| `supabase/migrations/` | Schema, access rules and hybrid search |

### Tests

```bash
npm test
```

The browser test covers the main journeys against a real local Supabase. It uses a stand-in for the Anthropic API that also returns invented quotations, to prove they are rejected. Start `node tests/mock-anthropic.mjs`, then the built app on port 3100 with `ANTHROPIC_BASE_URL=http://127.0.0.1:4010` and `ANTHROPIC_API_KEY=test`, then run `node tests/e2e.mjs` (needs Playwright).
