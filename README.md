# Student Space

**Student Space** is a full-stack classroom & coursework portal built for NIAT (Geeta University) students and instructors. It puts coursework tracks, an A4 Cover Page & PDF builder, a real-time Live Clipboard, Student Chat, Class Polls, Live Presentations with peer/instructor ratings, student profile customization, an Instructor Dashboard, and an AI Study Assistant behind authenticated student sessions powered by Supabase Postgres RPCs and Vercel serverless/Vite middleware APIs.

---

## Key Features

### 1. Authentication & Session Security
- **Student sign-in** uses [LoginPage.jsx](src/components/LoginPage.jsx) for form feedback and [POST /api/login](server/login.js) for credential verification. Only the server can invoke the password RPC. The browser stores the returned session in local storage and uses it for session-checked Supabase calls.
- **Session Lifecycle ([App.jsx](src/App.jsx), [supabase.js](src/lib/supabase.js)):** Passwords are verified against `private.student_credentials` via `pgcrypto` (`login_student`), issuing SHA-256-hashed opaque session tokens stored in `private.student_sessions` with a **30-minute idle expiration** (`SESSION_IDLE_MS`) automatically extended by `record_student_activity`.
- **Fail-Closed Database Access:** Direct `anon`/`authenticated` PostgREST access on `public.students`, `public.class_links`, and all `private.*` tables is revoked and denied by RLS (`USING (false)`). All reads and writes go through session-validated `SECURITY DEFINER` RPCs (`private.require_valid_student_session`).

### 2. Student Workspace & Course Tracks
- **Landing Workspace ([LandingPage.jsx](src/components/LandingPage.jsx)):** Personalized greeting, quick actions (`Cover Page Builder`, `Student chat`, `Class polls`, `Presentations`), and course track tiles (**Frontend Development** and **LLM Applications**).
- **Assessment & Lab Briefs ([TrackAssessmentPage.jsx](src/components/TrackAssessmentPage.jsx), [WebLabReport.jsx](src/components/WebLabReport.jsx), [GenAiLabReport.jsx](src/components/GenAiLabReport.jsx), [GitHubGuide.jsx](src/components/GitHubGuide.jsx), [ScreenshotGuide.jsx](src/components/ScreenshotGuide.jsx)):** Structured assessment/lab tracks, practical requirements, rubrics, GitHub submission guides, and full-page screenshot PDF instructions.
- **Light & Dark Theme:** Persisted theme switcher (`niat_react_theme`) across all workspace, chat, poll, and builder views.

### 3. Classroom Collaboration Tools
- **Live Clipboard ([OnlineClipboardModal.jsx](src/components/OnlineClipboardModal.jsx)):** Shared repository for class links, starter code, prompts, and form URLs (`public.class_links`). Reads/writes authenticate via session RPCs (`get_class_links`, `create_class_link`, `create_class_links_bulk`, `update_class_link`, `delete_class_link`, `clear_class_links`) and sync across open tabs via lightweight Supabase Realtime invalidation pings on `niat_class_links_sync` (carrying no raw link payloads).
- **Student Chat ([StudentChat.jsx](src/components/StudentChat.jsx)):** Shared classroom chat backed by `private.student_chat_messages` (`read_student_chat`, `post_student_chat`, `pin_student_chat`, `delete_student_chat`). Displays each sender's DiceBear Notionists avatar, restricts message pinning/unpinning to the designated instructor/admin (`private.can_manage_links`), and supports **Delete for everyone** restricted strictly to the message author or the admin.
- **Class Polls ([PollsPage.jsx](src/components/PollsPage.jsx)):** Timed single-choice classroom polls (`read_class_polls`, `create_class_poll`, `vote_class_poll`) with server-clock countdowns (`server_time`), one-vote-per-student enforcement, and automatic result tallying.
- **Live Presentations & Ratings ([PresentationsPage.jsx](src/components/PresentationsPage.jsx), [usePresentations.js](src/lib/usePresentations.js)):** Draft, launch, and close student presentation events (`read_presentations`, `manage_presentation`). Audience students submit anonymous 1–5 ratings (`rate_presentation`), while instructors get a live full-screen rating bar distribution graph and CSV results export (`presentation-results.csv`).

### 4. Cover Page Builder & PDF Export
- **Cover Page & Lab Report Cover Builders ([CoverPageBuilder.jsx](src/components/CoverPageBuilder.jsx), [LabCoverPageBuilder.jsx](src/components/LabCoverPageBuilder.jsx), [labCoverPdf.js](src/lib/labCoverPdf.js)):** Interactive A4 cover generator with custom colors, university/department logo upload (`geeta-university-logo.png` default), live preview, print support, and high-resolution client-side PDF export/merging using `html2canvas`, `jspdf`, and `pdf-lib`.

### 5. AI Study Assistant
- **Floating Study Chat ([StudyChat.jsx](src/components/StudyChat.jsx), [server/handler.js](server/handler.js), [server/study.js](server/study.js), [api/chat.js](api/chat.js)):** Uses Groq (`groq-sdk`, model `openai/gpt-oss-safeguard-20b`) with portal course context (`PRACTICALS`, `EXPERIMENTS`), scope-guarding, per-student rate limiting via `reserve_study_question`, and token verification against Supabase before invoking Groq.

### 6. Student Profile, Avatars & Instructor Dashboard
- **Profile & Avatars ([ProfilePage.jsx](src/components/ProfilePage.jsx), [StudentAvatar.jsx](src/components/StudentAvatar.jsx)):** Students can update their roll number (`save_student_profile`), shuffle their `@dicebear/notionists` avatar, pick from 5 pastel backgrounds, and change their password (`change_student_password`, invalidating other active sessions).
- **Instructor Dashboard ([InstructorDashboard.jsx](src/components/InstructorDashboard.jsx)):** Visible when `can_manage_links` is true (`get_instructor_dashboard`, `create_instructor_assessment`). Shows roster search (name / roll number), sign-in activity, shared resource count, and assessment creation/publishing.

---

## Tech Stack

- **Frontend:** React 19, Vite 6, Tailwind CSS v4 (`@tailwindcss/postcss`), custom CSS design system (`src/portal.css`, `src/classroom.css`, `src/index.css`)
- **UI & Graphics:** `lucide-react`, `@dicebear/core` + `@dicebear/notionists`, `gsap`, `SkipperCanvas`
- **PDF & Capture:** `html2canvas`, `jspdf`, `pdf-lib`
- **Backend / Database:** Supabase (`@supabase/supabase-js`, PostgreSQL, RLS, `pgcrypto`, `SECURITY DEFINER` RPCs, Realtime Broadcast)
- **AI / Serverless API:** `groq-sdk` via Vercel Node serverless function (`api/chat.js`) & Vite local middleware (`vite.config.js` -> `server/handler.js`)
- **Deployment & Analytics:** Vercel (`vercel.json`), `@vercel/analytics`

---

## Project Structure

```text
portfolio-assignment/
├── api/
│   ├── login.js                 # Vercel student login endpoint
│   └── chat.js                  # Vercel serverless endpoint wrapping createStudyHandler
├── public/
│   ├── geeta-university-header.png
│   └── geeta-university-logo.png
├── server/
│   ├── login.js                 # Shared Vite and Vercel sign-in handler
│   ├── handler.js               # Groq study assistant HTTP handler + Supabase session/rate-limit check
│   └── study.js                 # Course curriculum context & question matching helpers
├── src/
│   ├── components/
│   │   ├── CoverPageBuilder.jsx
│   │   ├── Footer.jsx
│   │   ├── GenAiLabReport.jsx
│   │   ├── GenAiSection.jsx
│   │   ├── GitHubGuide.jsx
│   │   ├── Hero.jsx
│   │   ├── InstructorDashboard.jsx
│   │   ├── LabCoverPageBuilder.jsx / .css
│   │   ├── LandingPage.jsx
│   │   ├── LoginPage.jsx
│   │   ├── Navbar.jsx
│   │   ├── OnlineClipboardModal.jsx
│   │   ├── PollsPage.jsx / .css
│   │   ├── PresentationsPage.jsx / .css
│   │   ├── ProfilePage.jsx
│   │   ├── RequirementsSection.jsx
│   │   ├── RubricSection.jsx
│   │   ├── ScreenshotGuide.jsx
│   │   ├── SkipperCanvas.jsx
│   │   ├── StructureSection.jsx
│   │   ├── StudentAvatar.jsx
│   │   ├── StudentChat.jsx / .css
│   │   ├── StudyChat.jsx / .css
│   │   ├── TrackAssessmentPage.jsx
│   │   ├── WebLabReport.jsx
│   │   └── ui/skiper-ui/skiper41.jsx
│   ├── data/
│   │   ├── classLinks.js        # URL classification & instructor clipboard helpers
│   │   ├── GenAiLabReport.js    # LLM lab experiment definitions
│   │   └── WebLabReport.js      # Web lab practical definitions
│   ├── lib/
│   │   ├── labCoverPdf.js       # A4 DOM capture & PDF generation/merge helpers
│   │   ├── supabase.js          # Session storage, RPC wrappers, Realtime sync channel
│   │   ├── usePresentations.js  # Presentation polling & live graph hook
│   │   └── utils.js
│   ├── App.jsx                  # Auth state, idle timeout, hash routing, layout shell
│   ├── classroom.css            # Classroom theme tokens & landing/workspace layout styles
│   ├── index.css                # Base styles, guides, and Live Clipboard modal styles
│   ├── main.jsx
│   └── portal.css               # Login shell, header, profile, and dashboard styles
├── supabase-schema.sql          # Idempotent SQL schema, policies, and core RPCs
├── vercel.json                  # Vercel Vite build & output config
└── vite.config.js               # Vite config, manual chunks, local login and chat middleware
```

---

## Database Setup (Supabase)

For existing Space databases, follow the [sign-in rollout steps](QUIZZES.md#sign-in-configuration). Apply [supabase-login.sql](supabase-login.sql) with the new client and server to limit failed sign-ins and revoke browser access to the password RPC.

Apply [supabase-schema.sql](supabase-schema.sql) (or your project migrations) in the target Supabase project. Key tables live across `public` and `private` schemas:

- **`public` schema:** `students`, `class_links` (RLS-protected, accessed only via RPCs)
- **`private` schema:** `student_credentials`, `student_sessions`, `class_link_instructor`, `student_chat_messages`, `study_usage`, `assessments`, `class_polls`, `class_poll_votes`, `presentation_events`, `presentation_ratings`

### Assignment forms

After the base schema and login migrations, run [supabase-assignments.sql](supabase-assignments.sql) in the same Supabase project before deploying the client. Existing published briefs keep their resource links and accept a submission link or PDF.

In the instructor dashboard, choose **Add assessment** to attach resources and define the link and PDF fields students should complete. Publish immediately or save a draft and publish it from the assessment library. Students open the form from their course. **General** assignments appear in both courses. Expand a published assessment in the instructor dashboard to review submissions.

PostgreSQL stores PDF bytes privately and sends them only on download. Each PDF can be up to 5 MB, with a combined limit of 10 MB per form or submission. Each student gets one timestamped submission per assessment.

### Granting Instructor / Admin Access

The portal uses administrator-provisioned accounts in `public.students`. Instructor/admin capabilities (managing class links, instructor dashboard, creating polls/presentations, pinning any chat message, and moderating/deleting chat messages) are controlled by `private.class_link_instructor`:

```sql
INSERT INTO private.class_link_instructor (student_id)
VALUES ((
  SELECT id FROM public.students
  WHERE is_active AND lower(btrim(username)) = lower(btrim('instructor@example.com'))
))
ON CONFLICT (singleton) DO UPDATE SET student_id = excluded.student_id;
```

Replace `'instructor@example.com'` with the instructor's active `username`. After signing in (or refreshing), the instructor sees the posting, pinning, moderation, and dashboard controls.

For the current instructor account, run [supabase-instructor-yash.sql](supabase-instructor-yash.sql). It assigns `yash@niat.in` the instructor role used by assessment creation and publishing.

---

## Environment Variables

Configure these variables in `.env.local` for local development and in Vercel Project Settings for production:

| Variable | Scope | Description |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Client & Server | Your Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Client & Server | Your Supabase project `anon` public API key |
| `SUPABASE_SECRET_KEY` | Server-only | Supabase secret key for sign-in. For a legacy service role JWT use `SUPABASE_SERVICE_ROLE_KEY` instead. |
| `GROQ_API_KEY` | Server-only | Groq API key used by `api/chat.js` and `server/handler.js` |

Keep all server keys out of `VITE_` variables.

---

## Local Development

```bash
# 1. Install dependencies
npm install

# 2. Configure .env.local with the four settings listed above

# 3. Start Vite at http://localhost:3000 with the login and chat endpoints
npm run dev
```

### Build & Preview

```bash
npm run build     # Outputs production bundle to dist/
npm run preview   # Previews built dist/ locally with login and chat
```

---

## Deployment (Vercel)

[vercel.json](vercel.json) is preconfigured for Vite:
- **Framework:** `vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Serverless functions** serve `POST /api/login` and `POST /api/chat`.

Set the four environment variables above in Vercel and redeploy after any environment changes.

---

## Project Design Skills

Design and interaction guidelines for this workspace live in `.agents/skills/` and are tracked in [skills-lock.json](skills-lock.json):

- Component polish, motion decisions, and responsive feedback: [Emil design engineering](.agents/skills/emil-design-eng/SKILL.md)
- Visual direction, typography, and layout: [Frontend design](.agents/skills/frontend-design/SKILL.md)
- Interaction flows, loading states, and user feedback: [Interaction design](.agents/skills/interaction-design/SKILL.md)
- Motion audits and implementation plans: [Improve animations](.agents/skills/improve-animations/SKILL.md)
#   S t u d e n t _ S p a c e  
 #   S t u d e n t _ S p a c e  
 
