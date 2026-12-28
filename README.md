# Student Space

Student Space is a student and instructor portal for coursework, classroom collaboration, and assessments. It combines course guides, assignment and lab resources, profile tools, and a shared classroom workspace. Supabase provides authenticated data access and PostgreSQL-backed workflows. Vite runs the local app and API middleware, while Vercel serves the production frontend and serverless endpoints.

## What the portal includes

### Student workspace

- **Course tracks** for Frontend Development and LLM Applications, with assessment briefs, lab guidance, rubrics, and submission resources.
- **Cover Page Builder** with editable A4 previews and PDF export or attachment.
- **Profile settings** for roll number, avatar appearance, and password changes.
- **Student chat** with grouped messages, reactions, typing indicators, read receipts, file sharing, instructor pins and deletion controls.
- **Live Clipboard** for shared class links, code, notes, and prompts.
- **Class polls** with one vote per student and results after the poll closes.
- **Presentations** with instructor-managed events and anonymous peer ratings.
- **Quizzes** with randomized question order, saved answers, violation event history, instructor monitoring, per-student lock and time controls, quiz-wide ending, and marks export.
- **Study Assistant** for course-related questions, served through the Groq-backed server API.

### Instructor tools

Instructors are identified by the database role stored for their student account. The instructor dashboard provides roster and assessment controls. Quiz instructors can create and publish quizzes, review attempts and violation timelines, adjust time or reopen attempts, lock and unlock attempts, end a quiz for everyone, export marks, and delete quizzes.

## Technology

- React 19 and Vite 6
- Supabase PostgreSQL, session-checked RPCs, Row Level Security, and Realtime Broadcast
- Vercel serverless handlers for login and the Study Assistant
- Groq SDK for assistant responses
- CSS, GSAP, Motion and Framer Motion for interface and animations
- html2canvas, jsPDF, and pdf-lib for PDF generation
- Playwright Core and PGlite for browser and database tests

## Requirements

- Node.js 20 or newer and npm
- A Supabase project for authenticated features
- Google Chrome for the browser test script. Microsoft Edge can be selected with `QUIZ_BROWSER=msedge`.
- A Groq API key for Study Assistant replies

## Local setup

1. Install the project dependencies.

   ```bash
   npm install
   ```

2. Create `.env.local` in the project root. This file is ignored by Git.

   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
   SUPABASE_SECRET_KEY=YOUR_SERVER_SIDE_SECRET_KEY
   GROQ_API_KEY=YOUR_GROQ_API_KEY
   ```

   The public Supabase URL and anon or publishable key are used by the browser for session-checked RPC requests. `SUPABASE_SECRET_KEY` is used by the server login handler and must never be given a `VITE_` prefix. Older Supabase service-role JWT keys are also accepted through `SUPABASE_SERVICE_ROLE_KEY`.

3. Prepare the Supabase database as described under [Database setup](#database-setup).

4. Start the local app.

   ```bash
   npm run dev
   ```

   Open the URL printed by Vite. The configured Vite port is `3000`. Local middleware exposes `POST /api/login` and `POST /api/chat` using the same handlers as Vercel.

## Environment variables

| Variable | Required for | Browser visible | Description |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` | Authenticated portal features | Yes | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Authenticated portal features | Yes | Supabase anon or publishable key |
| `SUPABASE_SECRET_KEY` | Login API | No | Server credential for the restricted login RPC |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional legacy login configuration | No | Alternative accepted by the login handler when the secret key is unset |
| `GROQ_API_KEY` | Study Assistant | No | Server-side Groq credential |

Do not put secret keys in variables prefixed with `VITE_`. Set values in Vercel's project environment for deployed environments and redeploy after changing them.

## Database setup

Use a separate Supabase staging project before changing production. Apply SQL scripts in the Supabase SQL editor using a database owner account.

### Fresh database

1. Apply `supabase-schema.sql`.
2. Apply `supabase-login.sql`.
3. Apply `supabase-quiz.sql`.
   Then apply `supabase-student-chat.sql` for Student Chat, including upgrades. The room shares the existing student session and quiz restrictions. Previously shared files remain available for download. Private file data is fetched separately and removed with the message.
4. Create student accounts and credentials using the project's provisioning process.
5. Add the instructor account to `private.class_link_instructor`.
6. If scheduled quiz expiry is required, enable Supabase Cron and verify the `space-quiz-expiry` job exists.

The schema script contains core portal tables and RPCs, including assignments, polls, and presentations. The login and quiz scripts add their corresponding session and assessment workflows.

### Existing database

Back up the database first. Apply `supabase-login.sql` and `supabase-quiz.sql` after the base schema. Reapply them after an older base schema if that script replaces login, quiz, chat, or clipboard functions. Review migration output and test the release against staging before applying it to production.

Quiz event rows are retained for six months by the scheduled cleanup job. Active quiz attempts allow a bounded 60-second answer-save grace period after their deadline. Configure and test the cron job if abandoned attempts must be finalized without a student or instructor opening the quiz again.

## Main routes

Routes are selected through the URL hash.

| Hash | Page |
| --- | --- |
| `#` | Student workspace |
| `#quizzes` | Student quiz list or instructor quiz manager |
| `#instructor` | Instructor dashboard |
| `#profile` | Student profile |
| `#student-chat` | Student chat |
| `#polls` | Class polls |
| `#presentations` | Presentation events and ratings |
| `#cover-page-builder` | Cover Page Builder |
| `#html-css-assessment-select` | Frontend Development assessments |
| `#genai-assessment-select` | LLM Applications assessments |
| `#github-guide` | GitHub guide |
| `#pdf-guide` | Screenshot and PDF guide |

## Commands

```bash
npm run dev             # Run Vite development server and local API middleware
npm run build           # Build production assets into dist/
npm run preview         # Preview the built app with local API middleware
npm test                # Run Node tests, SQL/PGlite workflows, and concurrency checks
npm run test:quiz-browser # Run the Chrome quiz browser workflow
node tests/student-chat-browser.mjs # Test two chat sessions against local Postgres
node tests/assignments-browser.mjs # Run assignment browser workflow
node tests/quiz-local-load.mjs     # Run a local 50-student quiz load exercise
```

The browser tests use PGlite fixtures and synthetic local student sessions. They are functional local checks, not measurements of hosted Supabase or Vercel capacity. `npm run test:quiz-browser` expects an installed Chrome browser. Run `npm run build` before it so it checks the generated application bundle.

For a staging quiz load test using k6, follow `QUIZZES.md`. It requires disposable, valid staging sessions and creates real attempts in the staging database. Do not use production student sessions for load testing.

## Deploy to Vercel

The repository's `vercel.json` configures Vite with `npm run build` and `dist` as the output directory. Add the Supabase URL, public key, server-side secret, and Groq API key to the appropriate Vercel environments. Apply required database migrations separately, then deploy and verify login, role-gated instructor screens, and authenticated RPC access.

## Project layout

```text
api/                  Vercel handlers for login and Study Assistant chat
server/               Shared login, chat, provider, and study context handlers
src/App.jsx           App routes, session lifecycle, and workspace view selection
src/components/       Student, instructor, quiz, poll, chat, and builder interfaces
src/lib/              Supabase, quiz, assignment, and PDF helpers
public/               Static assets and quiz CSV template
supabase-schema.sql   Base database schema and core RPCs
supabase-login.sql    Student credential and session SQL functions
supabase-quiz.sql     Quiz tables, policies, lifecycle, and instructor RPCs
tests/                Node, PGlite, browser, CSV, and load checks
QUIZZES.md            Quiz setup, administration, migration, and staging load notes
```

## Security notes

- Password checks happen in the server login endpoint. Never expose the server key or Groq credential to the browser.
- Portal data access is intended to go through session-validated database RPCs. Keep private tables protected by RLS and execute grants.
- Quiz browser checks are advisory signals. Fullscreen, focus, shortcut, and connectivity events do not prove intent. Follow the instructor review and exam supervision process described in `QUIZZES.md`.
- Use staging and disposable accounts to test migrations, database changes, and load behavior.

