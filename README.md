## AI Meeting Intelligence

**AI-powered meeting summarizer with executive-ready briefs, action items, and follow-up email drafts.**

This project is a single workspace containing:

- **React + TypeScript frontend** built with Vite
- **Node.js + Express backend** that calls **Anthropic Claude** (`claude-haiku-4-5-20251001`)

### Features

- **Clean, modern dark UI**
- **Large transcript input** where you can paste raw meeting notes or call transcripts
- **Meeting title and date** fields for context
- **One-click "Analyze Meeting"** button that sends data to the backend and then to Claude
- AI-extracted sections:
  - **Executive Summary** (3–4 sentences)
  - **Key Decisions Made** (bullet points)
  - **Action Items** (with owners and deadlines when detected)
  - **Risks & Blockers**
  - **Ready-to-send Follow-up Email**
- **Per-section copy buttons** for quick sharing
- **Export to PDF** button that exports the whole brief as a polished PDF
- **Last 5 meetings saved locally** in browser storage and shown in a history sidebar

---

### Prerequisites

- **Node.js 18+**
- An **Anthropic API key** with access to `claude-haiku-4-5-20251001`

---

### Installation

```bash
cd ai-meeting-summarizer
npm install
```

Create a `.env` file in the project root based on `.env.example`:

```bash
cp .env.example .env
```

Then edit `.env` and set:

```bash
ANTHROPIC_API_KEY=your_real_key_here
PORT=4000
```

---

### Running the app (development)

This will start both:

- the **Express backend** on `http://localhost:4000`
- the **React dev server** on `http://localhost:5173`

```bash
npm run dev
```

Then open `http://localhost:5173` in your browser.

---

### Production build

Build the frontend for production:

```bash
npm run build
```

Start the API server (frontend build artifacts are handled by Vite; you can host `dist/` behind any static host and point it at the Express API origin):

```bash
npm start
```

By default, the Express server listens on `PORT` from `.env` or `4000`.

---

### API contract

The frontend calls the backend endpoint:

`POST /api/analyze-meeting`

**Request body:**

```json
{
  "title": "Quarterly Revenue Review",
  "date": "2026-03-10",
  "transcript": "Raw text transcript of the meeting..."
}
```

**Response body:**

```json
{
  "executiveSummary": "3–4 sentence overview...",
  "keyDecisions": ["Decision 1", "Decision 2"],
  "actionItems": [
    {
      "description": "Schedule follow-up with sales",
      "owner": "Alex",
      "deadline": "Next Friday"
    }
  ],
  "risks": ["Risk 1", "Risk 2"],
  "followUpEmail": "Email body ready to paste into your client..."
}
```

---

### Notes

- The **last 5 meeting analyses** are stored in `localStorage` only on the current browser and never sent back to the server.
- The backend **only sends your transcript to Anthropic**; no additional storage layer is included in this starter.
- For production, you should:
  - Run the Express server behind HTTPS and a reverse proxy (e.g. Nginx)
  - Lock down CORS to trusted origins
  - Add proper logging/monitoring and error tracing as needed

