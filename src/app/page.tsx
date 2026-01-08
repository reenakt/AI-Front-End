"use client";

import { useState, useRef } from "react";

export default function Home() {
  const [prompt, setPrompt] = useState("");
  const [response, setResponse] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useSystemPrompt, setUseSystemPrompt] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [forceJSON, setForceJSON] = useState(false);
  const [parsed, setParsed] = useState<any | null>(null);

  const replyRef = useRef<HTMLDivElement | null>(null);

  async function handleSubmit() {
    const trimmed = prompt?.toString?.().trim?.();
    if (!trimmed) {
      setError("Please enter a prompt.");
      return;
    }

    setError(null);
    setLoading(true);
    setResponse("");

    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: trimmed, systemPrompt: useSystemPrompt ? systemPrompt : undefined, options: { forceJSON } }),
      });

      const data = await res.json();

      if (!res.ok || data?.error) {
        setError(data?.error || `Request failed (${res.status})`);
        return;
      }

      // If force JSON was requested and server returned parsed object
      if (forceJSON && data && typeof data === "object" && (data.issues || data.improvements || data.accessibility || data.performance)) {
        setParsed(data);
        setResponse("");
      } else if (data?.reply) {
        setResponse(data.reply);
        setParsed(null);
      } else {
        setError("No reply from server.");
        return;
      }

      // focus the response for accessibility
      setTimeout(() => replyRef.current?.focus(), 50);
    } catch (err: any) {
      setError(err?.message || "Unexpected error");
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      handleSubmit();
    }
  }

  // Simple, forgiving extractor: looks for headings like "Issues:", "Improvements:", etc.
  function extractSection(text: string, heading: string) {
    const lower = text.toLowerCase();
    const key = heading.toLowerCase() + ":";
    const start = lower.indexOf(key);
    if (start === -1) return "";
    const rest = text.slice(start + key.length);
    const headings = ["issues:", "improvements:", "accessibility:", "performance:"];
    let end = rest.length;
    headings.forEach((hd) => {
      const idx = rest.toLowerCase().indexOf(hd);
      if (idx !== -1 && idx < end) end = idx;
    });
    return rest.slice(0, end).trim();
  }

  const sections = parsed ? {
    issues: (parsed.issues || []).join('\n\n'),
    improvements: (parsed.improvements || []).join('\n\n'),
    accessibility: (parsed.accessibility || []).join('\n\n'),
    performance: (parsed.performance || []).join('\n\n'),
  } : {
    issues: response ? extractSection(response, "Issues") : "",
    improvements: response ? extractSection(response, "Improvements") : "",
    accessibility: response ? extractSection(response, "Accessibility") : "",
    performance: response ? extractSection(response, "Performance") : "",
  };

  return (
    <main className="p-6 max-w-xl mx-auto">
      <h1 className="text-2xl font-bold mb-4">AI Assistant (Gemini)</h1>

      <textarea
        className="w-full border p-2 rounded mb-2"
        rows={8}
        placeholder="Ask anything or paste code/snippets (press ⌘/Ctrl+Enter to submit)"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={handleKeyDown}
        aria-label="AI prompt input"
      />

      <div className="flex items-center gap-4 mb-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={useSystemPrompt} onChange={(e) => setUseSystemPrompt(e.target.checked)} />
          <span>Use custom system prompt</span>
        </label>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={forceJSON} onChange={(e) => setForceJSON(e.target.checked)} />
          <span>Force JSON output</span>
        </label>
      </div>

      {useSystemPrompt && (
        <textarea
          className="w-full border p-2 rounded mb-2"
          rows={3}
          placeholder="Custom system prompt (e.g., 'You are a helpful assistant...')"
          value={systemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
        />
      )}

      {error && (
        <div className="mb-3 text-sm text-red-700">{error}</div>
      )}

      <div className="flex items-center gap-2">
        <button
          onClick={handleSubmit}
          disabled={loading || !prompt.trim()}
          className={`px-4 py-2 rounded text-white ${
            loading || !prompt.trim() ? "bg-gray-400 cursor-not-allowed" : "bg-black"
          }`}
          aria-busy={loading}
        >
          {loading ? (
            <span className="flex items-center gap-2">
              <svg
                className="w-4 h-4 animate-spin"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <circle cx="12" cy="12" r="10" stroke="white" strokeWidth="4" opacity="0.25" />
                <path d="M22 12a10 10 0 00-10-10" stroke="white" strokeWidth="4" strokeLinecap="round" />
              </svg>
              Thinking...
            </span>
          ) : (
            "Ask AI"
          )}
        </button>

        <button
          onClick={() => { setPrompt(""); setResponse(""); setParsed(null); setError(null); }}
          className="px-3 py-2 rounded border"
        >
          Clear
        </button>
      </div>

      {response && (
        <>
          <div
            ref={replyRef}
            tabIndex={-1}
            role="region"
            aria-live="polite"
            className="mt-4 p-4 border rounded bg-gray-50"
          >
            {parsed ? (
              <pre className="whitespace-pre-wrap text-sm">{JSON.stringify(parsed, null, 2)}</pre>
            ) : (
              <div className="text-sm">{response}</div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <section className="p-4 border rounded bg-white">
              <h3 className="font-semibold mb-2">Issues</h3>
              <p className="text-sm text-slate-700">{sections.issues || "—"}</p>
            </section>

            <section className="p-4 border rounded bg-white">
              <h3 className="font-semibold mb-2">Improvements</h3>
              <p className="text-sm text-slate-700">{sections.improvements || "—"}</p>
            </section>

            <section className="p-4 border rounded bg-white">
              <h3 className="font-semibold mb-2">Accessibility</h3>
              <p className="text-sm text-slate-700">{sections.accessibility || "—"}</p>
            </section>

            <section className="p-4 border rounded bg-white">
              <h3 className="font-semibold mb-2">Performance</h3>
              <p className="text-sm text-slate-700">{sections.performance || "—"}</p>
            </section>
          </div>
        </>
      )}
    </main>
  );
}
