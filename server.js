/* eslint-disable @typescript-eslint/no-var-requires */

/**
 * Simple, robust Express server that uses the Anthropic SDK to analyze
 * meeting transcripts and returns a structured JSON object to the frontend.
 *
 * Flow:
 * 1. Frontend POSTs title, date, transcript to /api/analyze-meeting
 * 2. Server calls Claude with a plain-text prompt asking for 5 sections:
 *    EXECUTIVE_SUMMARY, KEY_DECISIONS, ACTION_ITEMS, RISKS, FOLLOW_UP_EMAIL
 * 3. Server parses the text response by splitting on those headers
 * 4. Server returns normalized JSON to the frontend
 */

const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const Anthropic = require("@anthropic-ai/sdk");

dotenv.config();

const app = express();
const port = process.env.PORT || 4000;

const apiKey = process.env.ANTHROPIC_API_KEY;

if (!apiKey) {
  console.warn(
    "[ai-meeting-intelligence] ANTHROPIC_API_KEY is not set. The analysis endpoint will fail until it is configured in a .env file."
  );
}

app.use(cors());
app.use(express.json({ limit: "2mb" }));

// In CommonJS, the default export is the Anthropic client class.
// eslint-disable-next-line new-cap
const anthropic = new Anthropic({
  apiKey
});

/**
 * Parse Claude's plain-text response into the JSON shape expected by the client.
 * The model is instructed to output sections with headers:
 * EXECUTIVE_SUMMARY, KEY_DECISIONS, ACTION_ITEMS, RISKS, FOLLOW_UP_EMAIL
 */
function parseSections(rawText) {
  if (!rawText || typeof rawText !== "string") {
    return {
      executiveSummary: "",
      keyDecisions: [],
      actionItems: [],
      risks: [],
      followUpEmail: ""
    };
  }

  const text = rawText.replace(/\r\n/g, "\n");

  const headers = [
    "EXECUTIVE_SUMMARY",
    "KEY_DECISIONS",
    "ACTION_ITEMS",
    "RISKS",
    "FOLLOW_UP_EMAIL"
  ];

  const regex = new RegExp(
    `(?:^|\\n)(${headers.join("|")})\\s*:?[ \\t]*`,
    "g"
  );

  const sections = {};
  const order = [];
  let match;

  while ((match = regex.exec(text)) !== null) {
    const name = match[1];
    const startIndex = regex.lastIndex;
    order.push({ name, startIndex });
  }

  if (order.length === 0) {
    return {
      executiveSummary: text.trim(),
      keyDecisions: [],
      actionItems: [],
      risks: [],
      followUpEmail: ""
    };
  }

  for (let i = 0; i < order.length; i++) {
    const { name, startIndex } = order[i];
    const endIndex = i + 1 < order.length ? order[i + 1].startIndex : text.length;
    sections[name] = text.slice(startIndex, endIndex).trim();
  }

  const toLines = (value) =>
    value
      ? value
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line.length > 0)
          .map((line) => line.replace(/^[-*•]\s+/, ""))
      : [];

  const executiveSummary = (sections.EXECUTIVE_SUMMARY || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ");

  const keyDecisions = toLines(sections.KEY_DECISIONS);

  const risks = toLines(sections.RISKS);

  const actionItems = toLines(sections.ACTION_ITEMS).map((line) => {
    const matchItem = line.match(/^(.*?)(?:\s*\((.*?)\))?$/);
    if (!matchItem) {
      return { description: line };
    }
    const description = matchItem[1].trim();
    const meta = matchItem[2];

    if (!meta) {
      return { description };
    }

    const parts = meta
      .split(/[·|,-]/)
      .map((p) => p.trim())
      .filter(Boolean);

    const owner = parts[0] || undefined;
    const deadline =
      parts.length > 1 ? parts.slice(1).join(" ").trim() || undefined : undefined;

    return { description, owner, deadline };
  });

  const followUpEmail = (sections.FOLLOW_UP_EMAIL || "").trim();

  return {
    executiveSummary,
    keyDecisions,
    actionItems,
    risks,
    followUpEmail
  };
}

app.post("/api/analyze-meeting", async (req, res) => {
  const { title, date, transcript } = req.body ?? {};

  if (!transcript || typeof transcript !== "string" || transcript.trim().length < 40) {
    return res
      .status(400)
      .send(
        "Transcript is required and should be at least ~40 characters of meeting content."
      );
  }

  const meetingTitle =
    typeof title === "string" && title.trim().length > 0
      ? title.trim()
      : "Untitled meeting";

  const meetingDate =
    typeof date === "string" && date.trim().length > 0
      ? date.trim()
      : new Date().toISOString().slice(0, 10);

  const systemPrompt =
    "You are an expert AI meeting analyst that turns raw transcripts into concise, business-ready insights.";

  const userPrompt = `Analyze the following meeting transcript and respond in plain text using EXACTLY these sections, with no extra commentary and no markdown:

EXECUTIVE_SUMMARY
KEY_DECISIONS
ACTION_ITEMS
RISKS
FOLLOW_UP_EMAIL

Formatting requirements:
- Each section must start with the section header on its own line (e.g. "EXECUTIVE_SUMMARY").
- Do not include colons after the headers.
- EXECUTIVE_SUMMARY: 3-4 sentences in paragraph form.
- KEY_DECISIONS: one decision per line, prefixed with "- ".
- ACTION_ITEMS: one item per line, prefixed with "- ". Include owner and deadline in parentheses when possible, e.g. "- Finalize Q3 forecast (Alex · Friday)".
- RISKS: one risk or blocker per line, prefixed with "- ".
- FOLLOW_UP_EMAIL: a polished plain-text email body with greeting and closing. No bullet points, no markdown, no code fences.
- Do NOT add any text before the first header or after the last header.

Meeting title: ${meetingTitle}
Meeting date: ${meetingDate}

Transcript:
${transcript}`;

  try {
    const response = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 1500,
      temperature: 0.1,
      system: systemPrompt,
      messages: [
        {
          role: "user",
          content: userPrompt
        }
      ]
    });

    const contentBlock =
      response && Array.isArray(response.content) && response.content[0];

    if (!contentBlock || contentBlock.type !== "text") {
      console.error("Unexpected Anthropic response format:", response);
      return res
        .status(502)
        .send("Unexpected response format from Claude. Please try again.");
    }

    const parsed = parseSections(contentBlock.text);
    return res.json(parsed);
  } catch (error) {
    console.error("Error while calling Anthropic:", {
      name: error && error.name,
      message: error && error.message,
      status: error && error.status,
      code: error && error.code
    });

    if (!apiKey) {
      return res
        .status(500)
        .send(
          "Server is not configured with ANTHROPIC_API_KEY. Add it to a .env file and restart the server."
        );
    }

    return res
      .status(500)
      .send("Unexpected error while analyzing meeting transcript.");
  }
});

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.listen(port, () => {
  console.log(`[ai-meeting-intelligence] API listening on http://localhost:${port}`);
});

