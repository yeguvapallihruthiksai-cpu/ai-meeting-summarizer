import React, { useCallback, useEffect, useMemo, useState } from "react";
import { jsPDF } from "jspdf";
import { AnalyzeMeetingRequest, AnalyzeMeetingResponse, MeetingAnalysis } from "./types";

const HISTORY_KEY = "ai-meeting-intelligence:history";
const HISTORY_LIMIT = 5;

const formatDateLabel = (value: string) => {
  if (!value) return "No date";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit"
  });
};

const loadHistory = (): MeetingAnalysis[] => {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MeetingAnalysis[];
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, HISTORY_LIMIT);
  } catch {
    return [];
  }
};

const persistHistory = (items: MeetingAnalysis[]) => {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, HISTORY_LIMIT)));
  } catch {
    // ignore storage errors
  }
};

const App: React.FC = () => {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [transcript, setTranscript] = useState("");
  const [analysis, setAnalysis] = useState<AnalyzeMeetingResponse | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<MeetingAnalysis[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  const canAnalyze = useMemo(
    () => transcript.trim().length > 40 && !!title.trim(),
    [transcript, title]
  );

  const handleAnalyze = useCallback(async () => {
    if (!canAnalyze || isAnalyzing) return;
    setIsAnalyzing(true);
    setStatus("Sending transcript to Claude…");
    setError(null);

    const payload: AnalyzeMeetingRequest = {
      title: title.trim(),
      date: date || new Date().toISOString().slice(0, 10),
      transcript: transcript.trim()
    };

    try {
      const res = await fetch("/api/analyze-meeting", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed with status ${res.status}`);
      }

      const data = (await res.json()) as AnalyzeMeetingResponse;
      setAnalysis(data);
      setStatus("Analysis complete.");

      const item: MeetingAnalysis = {
        id: `${Date.now()}`,
        title: payload.title,
        date: payload.date,
        transcript: payload.transcript,
        executiveSummary: data.executiveSummary,
        keyDecisions: data.keyDecisions,
        actionItems: data.actionItems,
        risks: data.risks,
        followUpEmail: data.followUpEmail,
        createdAt: new Date().toISOString()
      };

      setHistory(prev => {
        const next = [item, ...prev].slice(0, HISTORY_LIMIT);
        persistHistory(next);
        return next;
      });
      setActiveId(item.id);
    } catch (e) {
      console.error(e);
      setError(
        e instanceof Error
          ? e.message
          : "Something went wrong while analyzing the meeting. Please try again."
      );
      setStatus(null);
    } finally {
      setIsAnalyzing(false);
    }
  }, [canAnalyze, date, isAnalyzing, title, transcript]);

  const handleCopy = useCallback((label: string, content: string) => {
    if (!content) return;
    navigator.clipboard
      .writeText(content)
      .then(() => {
        setStatus(`Copied ${label} to clipboard.`);
        setTimeout(() => {
          setStatus(null);
        }, 2500);
      })
      .catch(() => {
        setError("Unable to access clipboard in this browser.");
      });
  }, []);

  const handleExportPdf = useCallback(() => {
    if (!analysis) return;
    const doc = new jsPDF({
      unit: "pt",
      format: "a4"
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 40;
    let y = margin;

    const addSection = (heading: string, body: string | string[]) => {
      const headingSize = 13;
      const bodySize = 11;
      const lineHeight = 1.4;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(headingSize);
      doc.setTextColor(226, 232, 240);
      doc.text(heading, margin, y);
      y += headingSize * lineHeight;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(bodySize);
      doc.setTextColor(156, 163, 175);

      const text =
        Array.isArray(body) && body.length > 0
          ? body.map(b => (b.startsWith("- ") ? b : `• ${b}`)).join("\n")
          : typeof body === "string"
            ? body
            : "";

      const wrapped = doc.splitTextToSize(text, pageWidth - margin * 2);
      wrapped.forEach(line => {
        if (y > doc.internal.pageSize.getHeight() - margin) {
          doc.addPage();
          y = margin;
        }
        doc.text(line, margin, y);
        y += bodySize * lineHeight;
      });

      y += bodySize;
    };

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 80, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(248, 250, 252);
    doc.text("AI Meeting Intelligence Report", margin, 40);

    doc.setFontSize(11);
    doc.setTextColor(148, 163, 184);
    const subtitle = `${title || "Untitled meeting"} • ${formatDateLabel(
      date || new Date().toISOString().slice(0, 10)
    )}`;
    doc.text(subtitle, margin, 60);

    y = 100;

    addSection("Executive Summary", analysis.executiveSummary);
    addSection("Key Decisions", analysis.keyDecisions);
    addSection(
      "Action Items",
      analysis.actionItems.map(ai => {
        const meta: string[] = [];
        if (ai.owner) meta.push(ai.owner);
        if (ai.deadline) meta.push(ai.deadline);
        return meta.length ? `${ai.description} (${meta.join(" · ")})` : ai.description;
      })
    );
    addSection("Risks & Blockers", analysis.risks);
    addSection("Follow‑up Email", analysis.followUpEmail);

    const filenameSafeTitle = (title || "meeting-summary")
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/(^-|-$)+/g, "");

    doc.save(`${filenameSafeTitle || "meeting-summary"}.pdf`);
    setStatus("Exported PDF report.");
    setTimeout(() => setStatus(null), 2500);
  }, [analysis, date, title]);

  const handleLoadHistory = useCallback(
    (item: MeetingAnalysis) => {
      setTitle(item.title);
      setDate(item.date);
      setTranscript(item.transcript);
      setAnalysis({
        executiveSummary: item.executiveSummary,
        keyDecisions: item.keyDecisions,
        actionItems: item.actionItems,
        risks: item.risks,
        followUpEmail: item.followUpEmail
      });
      setActiveId(item.id);
      setStatus("Loaded meeting from history.");
      setTimeout(() => setStatus(null), 2000);
    },
    []
  );

  const activeHistoryItem = useMemo(
    () => history.find(h => h.id === activeId) ?? null,
    [activeId, history]
  );

  return (
    <div className="app-shell">
      <main className="app-main">
        <header className="app-header">
          <div className="branding">
            <div className="branding-mark">
              <span>AI</span>
            </div>
            <div className="branding-text">
              <h1>Meeting Intelligence Studio</h1>
              <p>Transform raw transcripts into executive‑ready briefs in seconds.</p>
            </div>
          </div>
          <div className="header-actions">
            <div className="chip chip-strong">
              <span className="chip-dot" />
              Live with Claude
            </div>
            <div className="badge-model">claude-haiku-4-5-20251001</div>
          </div>
        </header>

        <section className="layout-two-column">
          <section className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Meeting transcript</div>
                <p className="panel-subtitle">
                  Paste the raw conversation. Claude will detect speakers, themes, and outcomes.
                </p>
              </div>
            </div>

            <div className="field-group">
              <div className="field">
                <label htmlFor="title">Meeting title</label>
                <input
                  id="title"
                  className="input"
                  placeholder="Quarterly Revenue Review with GTM Leadership"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                />
              </div>
              <div className="field" style={{ maxWidth: 180 }}>
                <label htmlFor="date">Date</label>
                <input
                  id="date"
                  type="date"
                  className="input"
                  value={date}
                  onChange={e => setDate(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="transcript">Raw transcript</label>
              <textarea
                id="transcript"
                className="textarea"
                placeholder="Paste Zoom, Meet, or Teams transcript here…"
                value={transcript}
                onChange={e => setTranscript(e.target.value)}
              />
            </div>

            <div className="button-row">
              <div className="button-cluster">
                <button
                  className="btn btn-primary"
                  disabled={!canAnalyze || isAnalyzing}
                  onClick={handleAnalyze}
                >
                  <span className="icon">✨</span>
                  {isAnalyzing ? "Analyzing with Claude…" : "Analyze meeting"}
                </button>
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() => {
                    setTitle("");
                    setDate("");
                    setTranscript("");
                    setAnalysis(null);
                    setActiveId(null);
                  }}
                >
                  <span className="icon">⟲</span>
                  Reset
                </button>
              </div>

              <div className="status-text">
                {error && <span className="status-error">{error}</span>}
                {!error && status && <span className="status-emphasis">{status}</span>}
                {!error && !status && (
                  <span>
                    Paste a transcript of at least <strong>~40 words</strong> to begin.
                  </span>
                )}
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Smart brief</div>
                <p className="panel-subtitle">
                  Executive‑grade summary, decisions, risks, and a ready‑to‑send follow‑up email.
                </p>
              </div>
              <button
                className="btn btn-ghost"
                type="button"
                disabled={!analysis}
                onClick={handleExportPdf}
              >
                <span className="icon">📄</span>
                Export PDF
              </button>
            </div>

            <div className="results-grid">
              <article className="result-card">
                <div className="result-card-header">
                  <div className="result-title">Executive summary</div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <span className="pill">3–4 sentences</span>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={!analysis}
                      onClick={() =>
                        analysis &&
                        handleCopy("executive summary", analysis.executiveSummary)
                      }
                    >
                      <span className="icon">📋</span>
                      Copy
                    </button>
                  </div>
                </div>
                <div className="result-body">
                  {analysis ? (
                    <p>{analysis.executiveSummary}</p>
                  ) : (
                    <p>
                      Once analyzed, you will see a concise narrative capturing context, goals,
                      and outcomes of the meeting.
                    </p>
                  )}
                </div>
              </article>

              <article className="result-card">
                <div className="result-card-header">
                  <div className="result-title">Key decisions</div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <span className="pill">Decision log</span>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={!analysis}
                      onClick={() =>
                        analysis &&
                        handleCopy("key decisions", analysis.keyDecisions.join("\n"))
                      }
                    >
                      <span className="icon">📋</span>
                      Copy
                    </button>
                  </div>
                </div>
                <div className="result-body">
                  {analysis ? (
                    analysis.keyDecisions.length ? (
                      <ul>
                        {analysis.keyDecisions.map((d, idx) => (
                          <li key={idx}>{d}</li>
                        ))}
                      </ul>
                    ) : (
                      <p>No explicit decisions were detected in this conversation.</p>
                    )
                  ) : (
                    <p>Any commitments, trade‑offs, and approvals will be captured here.</p>
                  )}
                </div>
              </article>

              <article className="result-card">
                <div className="result-card-header">
                  <div className="result-title">Action items</div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <span className="pill">Owners & deadlines</span>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={!analysis}
                      onClick={() =>
                        analysis &&
                        handleCopy(
                          "action items",
                          analysis.actionItems
                            .map(ai => {
                              const meta: string[] = [];
                              if (ai.owner) meta.push(ai.owner);
                              if (ai.deadline) meta.push(ai.deadline);
                              return meta.length
                                ? `• ${ai.description} (${meta.join(" · ")})`
                                : `• ${ai.description}`;
                            })
                            .join("\n")
                        )
                      }
                    >
                      <span className="icon">📋</span>
                      Copy
                    </button>
                  </div>
                </div>
                <div className="result-body">
                  {analysis ? (
                    analysis.actionItems.length ? (
                      <ul>
                        {analysis.actionItems.map((ai, idx) => (
                          <li key={idx}>
                            {ai.description}
                            {(ai.owner || ai.deadline) && (
                              <span style={{ color: "var(--text-muted)" }}>
                                {" "}
                                — {ai.owner}
                                {ai.owner && ai.deadline ? " · " : ""}
                                {ai.deadline}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No follow‑up tasks were explicitly called out in the transcript.</p>
                    )
                  ) : (
                    <p>Next steps will be structured with owners and target dates where possible.</p>
                  )}
                </div>
              </article>

              <article className="result-card">
                <div className="result-card-header">
                  <div className="result-title">Risks & blockers</div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <span className="pill">Dependencies & concerns</span>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={!analysis}
                      onClick={() =>
                        analysis &&
                        handleCopy("risks and blockers", analysis.risks.join("\n"))
                      }
                    >
                      <span className="icon">📋</span>
                      Copy
                    </button>
                  </div>
                </div>
                <div className="result-body">
                  {analysis ? (
                    analysis.risks.length ? (
                      <ul>
                        {analysis.risks.map((r, idx) => (
                          <li key={idx}>{r}</li>
                        ))}
                      </ul>
                    ) : (
                      <p>No material risks or blockers were highlighted in this discussion.</p>
                    )
                  ) : (
                    <p>
                      Any dependencies, constraints, or open questions that could slow delivery will
                      be flagged here.
                    </p>
                  )}
                </div>
              </article>

              <article className="result-card" style={{ gridColumn: "1 / -1" }}>
                <div className="result-card-header">
                  <div className="result-title">Follow‑up email</div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <span className="pill">Ready to send</span>
                    <button
                      className="btn btn-ghost"
                      type="button"
                      disabled={!analysis}
                      onClick={() =>
                        analysis &&
                        handleCopy("follow-up email", analysis.followUpEmail)
                      }
                    >
                      <span className="icon">📋</span>
                      Copy
                    </button>
                  </div>
                </div>
                <div className="result-body email-body">
                  {analysis ? (
                    analysis.followUpEmail ? (
                      <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontFamily: "inherit" }}>
                        {analysis.followUpEmail}
                      </pre>
                    ) : (
                      <p>An email draft will be generated once the meeting is analyzed.</p>
                    )
                  ) : (
                    <p>
                      You will get a polished follow‑up email summarizing decisions, next steps, and
                      owners.
                    </p>
                  )}
                </div>
              </article>
            </div>
          </section>
        </section>

        <footer className="footer">
          <span>
            Designed for leadership, ops, and PMs who need signal — not transcripts.
          </span>
          <span>All analysis is generated by AI and should be reviewed before sharing.</span>
        </footer>
      </main>

      <aside className="sidebar">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Recent meetings</div>
              <p className="panel-subtitle">Last 5 analyses are saved locally on this device.</p>
            </div>
            <span className="badge">{history.length}/5 stored</span>
          </div>

          {history.length === 0 ? (
            <div className="history-empty">
              Run your first analysis to build a history timeline here.
            </div>
          ) : (
            <div className="history-list">
              {history.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className="history-item"
                  onClick={() => handleLoadHistory(item)}
                >
                  <div className="history-item-title">
                    {item.title || "Untitled meeting"}
                  </div>
                  <div className="history-item-meta">
                    <span>{formatDateLabel(item.date)}</span>
                    {activeId === item.id && <span className="badge">Active</span>}
                  </div>
                </button>
              ))}
            </div>
          )}

          <div className="divider" />
          <div className="panel-subtitle">
            History never leaves your browser. Clear it anytime from your storage settings.
          </div>
        </section>
      </aside>
    </div>
  );
};

export default App;

