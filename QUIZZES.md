# Space quizzes

## Sign-in configuration

React posts the username and password to `/api/login`. Next.js development, production and Vercel use the same handler. Supabase verifies the password, limits each normalized username to 10 failures in a one-minute window, and issues a 30-minute portal session. The browser keeps the existing session token for session-checked feature calls. A successful login clears the failure count.

1. Keep `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` as the public settings. Set `SUPABASE_SECRET_KEY` from the same project in the ignored local environment file and in Vercel's server environment for each deployment. Legacy service-role JWTs use `SUPABASE_SERVICE_ROLE_KEY`. Never give either secret a `NEXT_PUBLIC_` prefix.
2. Restart Next.js after changing the local environment. For existing databases, coordinate the release of the new API and client with running `supabase-login.sql` in Supabase SQL Editor. The migration grants the server role access and removes browser access. Fresh databases get the same restrictions in `supabase-schema.sql`.
3. Confirm a valid sign-in and an invalid password, then verify that `select has_function_privilege('anon', 'public.login_student(text,text)', 'execute')` returns false. Old clients need a refresh.

## Import questions

In **New quiz** or **Edit draft**, download the CSV template and save the filled file as UTF-8. The maximum is 4 MB and 200 questions per quiz. The required headers are `type`, `question` and `answer`. Use `option_a` through `option_j` in order for choice questions. Supply a letter for single, letters separated by | for multiple, True or False for boolean and a number for numeric. Leave the option columns empty for boolean and numeric. Marks default to 1, difficulty to Medium and topic to blank. Review the import, add the questions, and save or publish.

The Quizzes link on the workspace and Instructor Dashboard opens `#quizzes`. The instructor is the existing `private.class_link_instructor` account. All other active students see published quizzes. Assessments remain separate.

## Rollout

1. Use an isolated Supabase staging project. Apply `supabase-schema.sql` for a fresh portal, provision test logins and the instructor, then run `supabase-quiz.sql` as the database owner. On existing Space databases apply both `supabase-quiz.sql` and `supabase-login.sql` with the updated server and configured keys. Reapply both migrations after any older base schema that replaces the login, chat or clipboard functions.
2. Verify that `select jobname, schedule, active from cron.job where jobname='space-quiz-expiry'` returns one active job. Enable Supabase Cron and rerun the migration if necessary. The minute job finalizes abandoned attempts after the 60-second save grace period and removes event logs older than six months.
3. Build a Vercel preview pointing the existing Supabase URL and anonymous key at staging. Keep the Groq credential on the server. Use the student and instructor accounts in separate browser profiles. Check all three classroom tools from a second signed-in device while an attempt is open.
4. Rehearse on Windows and macOS in Chrome and Edge with one display. Test fullscreen exit, reload, the sixth violation, network recovery, a closed browser at timeout, accommodations, monitoring, export and reopen. Check the deployed CSP against the portal's other workflows.
5. Back up production before applying the migration. Release outside exam hours after the practice run. Roll back to a client that supports the verified login endpoint. Earlier clients cannot call the restricted login RPC. Resolve any open attempts before rolling back the UI.

## Instructor workflow

Create a quiz, add or reuse questions, preview, then publish. New questions enter the bank on save. Editing a bank question creates a copy so earlier quizzes retain their keys. Random selection draws from the filtered bank when building the quiz. Published content is fixed. Students receive the same set in different orders. Numeric answers require an exact numeric match. Multiple choice requires the full set. A wrong response deducts the configured amount once, and a blank earns zero.

Review a student under **Monitor & marks** to adjust time. The sixth counted violation automatically submits saved answers for every student. An instructor cannot raise or disable the threshold. Before starting, extra minutes are added to the earlier of the scheduled close and the personal duration limit. During an attempt, the grant extends the remaining deadline. Reopening starts a new countdown immediately, retains answers and events, and resets the current count. Every adjustment needs a reason. Export marks after the exam.

The player requests fullscreen and keyboard capture where available. Browser signals and device checks have limits. Supervise the room, put phones away and close AI panels. The server accepts saves during a 60-second grace period without serving new prompts. It cannot prove when an offline answer was typed. A later outage requires instructor review. A resume rotates the attempt secret and logs one reconnect, subject to event grouping. Only the currently displayed question is fetched. To recover queued changes after a crash, resume in the same browser profile.

## Checks

- `npm test` runs the SQL twice in PGlite, exercises role restrictions, retries, scoring, timeouts, tool refusal and a 75-account batch.
- `npm run build` followed by `npm run test:quiz-browser` runs Playwright with installed Chrome. Set `QUIZ_BROWSER=msedge` for Edge. The built app must have a nonempty Supabase URL and anonymous key. The test routes RPCs to PGlite and blocks external requests. It uses synthetic student sessions.
- For staging only, set `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_QUIZ_ID` and `QUIZ_SESSIONS_FILE`. Use a fresh published quiz and a JSON file outside the repository with 75 valid disposable staging session token strings. Keep the file private and discard it after the run. Run `k6 run tests/quiz-load.js`. This creates and submits real staging attempts. Check the p95 save time against one second.
