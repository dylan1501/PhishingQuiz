# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A phishing-awareness quiz. The frontend is a React 19 + Vite SPA, the API runs as Vercel serverless functions, and data is in PostgreSQL through Prisma 7. Players pick a team, judge simulated emails, SMS, websites and QR codes as "Phishing" or "An toàn" (legitimate), and then see a leaderboard. Admins manage the question bank and the quiz settings.

**Language:** All UI copy, API error messages, code comments and commit messages are in Vietnamese. Write new ones in Vietnamese too. API `error` strings are shown to end users exactly as written.

## Commands

- `npm run dev`: starts the Vite dev server. It also serves `/api/*` in the same process, so there is no separate backend to start.
- `npx tsc -b`: typechecks both `src/` and `api/`. There is no linter and no unit-test runner.
- `npm run build`: runs `prisma generate`, then `scripts/deploy-db.ts`, then `tsc -b`, then `vite build`.
  - `deploy-db.ts` runs `prisma migrate deploy` whenever `DATABASE_URL` is set. So a build with `DATABASE_URL` exported migrates that database.
  - On Vercel it fails if `DATABASE_URL` is missing or still holds the `.env.example` placeholder.
  - Set `SKIP_DB_MIGRATE=true` to skip the migration step.
- `npm run db:migrate -- --name <name>`: creates a migration after you edit `prisma/schema.prisma`. Related scripts: `db:generate`, `db:status`, `db:deploy`, `db:studio`.
- `npm run api:smoke`: calls the handler directly against the real `DATABASE_URL`.
  - It writes data: participants, attempts, a test question, and an `admin@vps.com.vn` admin with a hard-coded password if no admin exists yet. Only run it against a throwaway database.
  - It is currently stale: it expects an old `POST quiz-sessions` response shape and fails at that step.
- `npx tsx scripts/generate-qr.mts`: regenerates `public/assets/qr/qr-NN.png` from `QR_TARGETS` and checks each image by decoding it.

**Environment** (see `.env.example`):
- Variables: `DATABASE_URL`, `ADMIN_SESSION_SECRET`, `SKIP_DB_MIGRATE`, `DISABLE_DEV_API_FALLBACK`, and optionally `DB_POOL_MAX` (default 6).
- The Vite dev server loads `.env`. The Prisma CLI does not.
- `prisma.config.ts` reads `process.env.DATABASE_URL` and otherwise falls back to `postgresql://prisma:prisma@localhost:5432/phishing_quiz`. Export `DATABASE_URL` in the shell before running `db:*` commands.

## Architecture

### One API function, one router

- `api/[...path].ts` is the entire backend. It is one handler that splits the path into `[resource, resourceId, action]` and dispatches through if-chains.
- `api/index.ts` only re-exports it. Files in `api/` prefixed with `_` are helpers, not routes.
- `vercel.json` rewrites `/api/(.*)` to `/api?path=$1`. `src/apiClient.ts` always calls `/api?path=<resource>/<id>/<action>`.
- Responses have the shape `{ data }` or `{ error }`.
- In dev, `localVercelApiPlugin` in `vite.config.ts` imports the same handler and adapts Node's req/res to a Vercel-like shape.
- Only the `admin/*` routes check the admin cookie. `quiz-config` (GET and PUT), `participants`, `attempts`, `leaderboard` and `questions` require no authentication. `appearance` and `intro-video` are public GETs; they are written through `admin/appearance` and `admin/intro-video`.

### Two data layers that must stay in sync

Every branch of the handler calls `withDevFallback(() => repoFn(), () => devRepoFn())`:

- `api/_quizRepository.ts` is the real implementation on Prisma. `api/_db.ts` holds a `PrismaClient` singleton on `globalThis` that uses `@prisma/adapter-pg`.
- `api/_devStore.ts` is a hand-written in-memory copy of the same API. Its state lives on `globalThis`, it is seeded from `src/data.ts`, and it has its own admin auth. It is used only when all three hold:
  - `NODE_ENV !== "production"`
  - `DISABLE_DEV_API_FALLBACK !== "true"`
  - the database error looks like a connection failure

When you change repository behaviour or add a route, implement it in both files and wire both into the handler. Question selection, clamping and session expiry are duplicated in the two files, not shared.

### Code shared between server and browser

- `api/*` imports `src/types.ts` and `src/data.ts`, and `tsconfig.node.json` includes both files.
- Keep those two files free of DOM and React code.
- Use `.js` extensions on relative imports in `api/` and in those shared files, because Vercel runs them as ESM.
- `TEAM_OPTIONS` (`TEAM 1` to `TEAM 9`) is defined twice: in `src/apiClient.ts` and in `api/_quizRepository.ts`.

### Single quiz, seeded lazily

- There is exactly one quiz, looked up by its title `"Phishing Quiz"`.
- `ensureDefaultQuiz()` is called by most repository functions. If the quiz doesn't exist, it creates the quiz, its `QuizSetting`, and the questions from `seedQuestions` in `src/data.ts`.
- So editing `src/data.ts` does not change a database that is already seeded. It only affects fresh databases and the dev store.

### Quiz session lifecycle

1. `POST quiz-sessions` with `{ team }`:
   - `createTeamParticipant` creates an anonymous player named "Người chơi N" with the synthetic email `nguoi-choi-N@phishingquiz.local`. It uses raw SQL and retries on a unique-key conflict.
   - It then calls `startQuizSession`.
   - An empty body `{}` starts the same way with `team = null`. The server allows this only when `QuizSetting.requireTeamSelection` and `requireParticipantInfo` are both off. In that case `ParticipantPage` makes this call by itself and skips its form.
   - `{ fullName, email }` (used when team selection is off but personal info is required) and the older `{ participantId }` are still accepted.
2. `startQuizSession` picks `questionCount` questions:
   - First it takes every `alwaysIncluded` question.
   - Then it fills the quotas: `phishingCount` phishing questions, and legitimate ones for the rest.
   - It prefers questions that were not in the 2 most recent sessions, then the ones used least recently.
   - It returns a `QuizSessionPayload`: the session, the full questions (including `correctAnswer` and `explanation`), and `passScore`.
3. The client keeps its state in the URL, at `/quiz/questions/:index?session=<id>`:
   - Router state carries the initial payload. A page reload refetches it with `GET quiz-sessions/:id`.
   - `POST quiz-sessions/:id/answers` saves each answer and pushes `expiresAt` 20 minutes forward.
   - `quiz-sessions/:id/touch` is sent with `sendBeacon` when the tab is hidden or closed.
4. `POST quiz-sessions/:id/finish` creates an `Attempt` and its `AttemptAnswer`s in one transaction.
   - Calling it twice is safe, because `attempts.quiz_session_id` is unique.
   - The client then goes to `/quiz/result?attempt=<id>`.
5. There are no background workers. `sweepStaleSessions` runs at most once every 30 s per instance, on the public list GETs (`attempts`, `leaderboard`, `participants`). It turns expired sessions that have answers into Attempts, then deletes the sessions.

### Admin auth

- `api/_adminAuth.ts` hashes passwords with PBKDF2.
- Sessions use the HMAC-signed `phishing_admin_session` cookie, valid for 8 hours. The signing secret is `ADMIN_SESSION_SECRET`, or `DATABASE_URL` if that is unset.
- `POST admin/setup` creates the first admin, and only works while no admin exists.
- On the client, `AdminRoute` in `src/App.tsx` calls `admin/status` before rendering any admin page.

### Question content and hotspots

- `scenarioHtml` is raw HTML. `QuizPage` and `QuestionPreview` render it with `dangerouslySetInnerHTML`.
- An element marked with `data-spot="danger|safe"` and `data-label="..."` becomes one of the step-by-step explanation bubbles shown after the player answers.
- `normalizeScenarioHtml` in `QuizPage` rewrites the `mail-sim`, `sms-sim` and website templates into a shared layout styled in `src/styles.css`.
- `public/templates/*.html` are standalone examples for writing questions; no code references them.
- `public/assets/files/*` are harmless fake "malware" files that questions offer as downloads.

### Seasonal themes

- Admins pick a theme on the dashboard. It is saved by `PUT admin/appearance` and read publicly by `GET appearance`. The theme IDs and `normalizeAppearance` live in `src/types.ts`, shared with the server.
- `AppearanceProvider` (`src/appearance.tsx`) sets `data-season="<id>"` on `<html>`. This works alongside the light/dark `data-theme`, so theme CSS needs rules for both modes. Admins can preview a theme on their own screen before saving.
- Each theme's styles live in a block at the end of `src/styles.css`, keyed on `:root[data-season="..."]`. Animated effects (`src/components/SeasonalDecor.tsx`) render only when `effects` is on and respect `prefers-reduced-motion`.
- Keep themes away from the red/green Phishing/An toàn answer colours.
- To add a theme: add its ID to `SEASONAL_THEME_IDS`, add an entry to `SEASONAL_THEMES`, add a CSS block, and add a swatch class `.appearance-swatch-<id>`.

### Home-page intro video (YouTube)

- Admins set it on the dashboard (on/off, YouTube link, title). It is saved by `PUT admin/intro-video` and read publicly by `GET intro-video`.
- `IntroVideo`, `defaultIntroVideo`, `normalizeIntroVideo` and `parseYoutubeUrl` live in `src/types.ts`. The default is enabled with `https://youtu.be/p33OcLkKNEo`, so a database without the setting still shows it.
- The server rejects links `parseYoutubeUrl` can't read. Pages embed only the parsed 11-character video ID, through `youtube-nocookie.com`, never the raw link.
- `useIntroVideoCorner` (`src/components/IntroVideo.tsx`) shows a thumbnail card fixed at the bottom-right of `/`. Clicking it opens the player in a lightbox; the YouTube iframe loads only then.
  - Before painting, it measures the hero's content (text lines via `Range`, the video frame, the CTA, the header). It picks the widest card (240–400px) that keeps 16px clear of all of them.
  - If no width fits, or the page scrolls, it shows an inline "Xem video giới thiệu" button next to the CTA instead.
  - The measuring reads the hero's children by class (`h1`, `.hero-text`, `.hero-terminal`, `.hero-actions`). Update `collectContentRects` if the hero markup changes.
- The × on the card hides it until reload (module-level state, no browser storage).

### Database notes

- `prisma/schema.prisma` has no `url`; the connection URL is set in `prisma.config.ts`.
- Enums are stored as lowercase database values. The app uses `"phishing" | "legitimate"` and converts with `toDbAnswer` / `fromDbAnswer`.
- `AppSetting` (key/value JSON) stores site-wide settings that don't belong to the quiz. Current keys: `"appearance"` (seasonal theme + effects) and `"introVideo"` (home-page YouTube video). New settings of that kind need no migration.
- Some schema parts exist but nothing uses them:
  - the `QuestionHotspot` and `AuditLog` models (hotspots live in the HTML attributes instead)
  - the `randomizeQuestions`, `randomizeAnswers` and `requireExplanation` columns on `QuizSetting`
- A question that has answers can't be deleted, because foreign keys from the answer tables use `Restrict`. Deactivate it instead.
- Deleting a participant also deletes their sessions and attempts (cascade).
- `docs/database-design.md` is partly outdated; for example, it lists `/api/admin/settings` routes that don't exist. Trust the handler instead. Everything else under `docs/` is gitignored.

### Frontend

- Routes are defined in `src/App.tsx`.
- There is no state library and no use of browser storage. Pages fetch data through `src/apiClient.ts`.
- All styling is in one global `src/styles.css` (about 5,900 lines). The theme is switched with `data-theme` on `<html>`.
- Charts (`components/charts.tsx`) and the Excel export (`excelExport.ts`) are written by hand with no libraries. Don't add a dependency for these.
