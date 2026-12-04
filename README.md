# FocusBand AI Quiz Assistant (standalone prototype)

A separate React + Express application for building a teacher-facing, MCQ-led quiz creation conversation. It is intentionally independent of the existing FocusBand application so it can be tested before integration.

## What is included

- One-question-at-a-time teacher chatbot with selectable answers.
- Multiple subtopic selection for the 30–40 minute lesson, plus free-text teacher notes.
- Quiz settings summary and progress indicator.
- OpenAI-backed structured quiz generation and server-side Zod validation.
- Explicit demo preview when no API key is configured (sample questions are labelled as demo content).
- Teacher quiz review/editing, correct-answer selection, explanation editing, question deletion and individual regeneration.
- Google Apps Script integration for creating a Google Forms quiz and linked Google Sheet.
- Teacher report request and deadline-triggered report email.

## Requirements

- Node.js 20 or later (Node 22 LTS recommended).
- npm.
- OpenAI API key with API billing enabled for real AI generation. A ChatGPT subscription does not include API credits.
- Google account for Forms, Sheets and Apps Script integration.

## Run on Windows PowerShell

1. Extract `FocusBand-QuizAssistant.zip` so the project folder is `C:\FocusBand-QuizAssistant`.
2. Open PowerShell and run:

```powershell
cd C:\FocusBand-QuizAssistant
npm install
Copy-Item .env.example .env
notepad .env
```

3. Add your OpenAI key to `.env`:

```env
OPENAI_API_KEY=your_key_here
OPENAI_MODEL=gpt-4o-mini
PORT=5000
GOOGLE_APPS_SCRIPT_URL=
GOOGLE_APPS_SCRIPT_SECRET=
```

4. Save and close Notepad. Do not share `.env` or commit it to GitHub.
5. Start the app:

```powershell
npm run dev
```

6. Open **http://localhost:3000** in your browser. The React UI runs on port 3000 and its Express API runs on port 5000.

## Build check

```powershell
npm run check
npm run build
```

For production-style local preview after build:

```powershell
npm start
```

## Google integration

Follow `google-apps-script/SETUP.md`. Google Forms/Sheets creation will remain unavailable until the Apps Script URL and matching shared secret are configured in the backend `.env`.

## Prototype behavior and limitations

- The app does not create teacher accounts or persist chatbot sessions to a database yet. It is a single-teacher local prototype.
- OpenAI keys stay on the backend. No key is embedded in browser code.
- When the key is missing, the app offers a clearly labelled sample quiz instead of pretending AI generation worked.
- The current question generator supports objective questions with 2–4 options and one correct answer. Teacher must verify correctness and grade suitability before publishing.
- Google Forms does not provide a native per-student countdown timer. The selected duration is shown as quiz guidance only.
- The Google Apps Script deadline trigger closes the form and emails the report when a deadline was configured. Apps Script time zone must be set correctly.
- Google Forms may not expose score fields in the linked spreadsheet for every account/configuration. Test the whole flow with a sample student submission before using it with a class.
- Without Google sign-in, student names and roll numbers are self-reported; duplicate submissions are possible.
- This is not production-ready authentication/security. Before public deployment, add teacher authentication, rate limiting, stronger integration authentication, persistent quiz records and privacy review.

## Later FocusBand integration

The project is separated into `client`, `server`, `shared` and `google-apps-script`. Its UI can later become a FocusBand route, while the API and Google integration can be mounted as independent modules. No files in the existing FocusBand repo are changed by this prototype build.
