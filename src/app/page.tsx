"use client";

import { useState, useRef } from "react";
import ReactMarkdown from "react-markdown";

export default function Home() {
  const [prompt, setPrompt] = useState("");
  const [response, setResponse] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied'>('idle');
  const [responseTime, setResponseTime] = useState<string | null>(null);
  const [verbosity, setVerbosity] = useState<'short' | 'normal' | 'detailed'>('normal');


  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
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
        body: JSON.stringify({ prompt: trimmed, options: { verbosity, timeoutMs: 10000 } }),
      });

      const data = await res.json();

      if (!res.ok || data?.error) {
        // Timeout mapped to 504 on the server
        if (res.status === 504 || data?.error === "Request timed out") {
          setError("Request timed out. Try 'Short' mode or try again.");
          return;
        }
        setError(data?.error || `Request failed (${res.status})`);
        return;
      }

      if (!data?.reply) {
        setError("No reply from server.");
        return;
      }

      setResponse(data.reply);
      setResponseTime(new Date().toLocaleTimeString());
      setCopyStatus('idle');
      // move focus to the reply region for accessibility
      setTimeout(() => replyRef.current?.focus(), 50);
    } catch (err: any) {
      setError(err?.message || "Unexpected error");
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Cmd/Ctrl + Enter submits; Shift+Enter inserts newline
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      handleSubmit();
    }
  }

  function handleClear() {
    setPrompt("");
    setResponse("");
    setError(null);
    textareaRef.current?.focus();
  }

  function handleCopy() {
    if (!response) return;
    navigator.clipboard.writeText(response);
    setCopyStatus('copied');
    setTimeout(() => setCopyStatus('idle'), 2000);
  }

  return (
    <main className="p-6 max-w-xl mx-auto">
      <h1 className="text-2xl font-bold mb-4">AI Assistant (Gemini)</h1>

      <textarea
        ref={textareaRef}
        className="w-full border p-2 rounded mb-2"
        rows={4}
        placeholder="Ask something... (Press ⌘/Ctrl+Enter to submit)"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={handleKeyDown}
        aria-label="AI prompt input"
      />

      <div className="flex items-center gap-2 mb-4">
        <button
          onClick={handleSubmit}
          disabled={loading || !prompt.trim()}
          className={`px-4 py-2 rounded text-white ${
            loading || !prompt.trim()
              ? "bg-gray-400 cursor-not-allowed"
              : "bg-black"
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
          onClick={handleClear}
          className="px-3 py-2 rounded border"
          aria-label="Clear prompt and response"
        >
          Clear
        </button>

        <div className="ml-auto flex items-center gap-2">
          <label className="text-sm">Answer length:</label>
          <select
            value={verbosity}
            onChange={(e) => setVerbosity(e.target.value as any)}
            className="rounded border px-2 py-1 text-sm"
            aria-label="Answer length"
          >
            <option value="short">Short</option>
            <option value="normal">Normal</option>
            <option value="detailed">Detailed</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded bg-red-50 border border-red-200 text-red-800">
          {error}
        </div>
      )}

      {response && (
        <div ref={replyRef} tabIndex={-1} role="region" aria-live="polite" className="mt-4">
          <div className="overflow-hidden rounded-lg shadow-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between px-4 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 text-white">
              <div className="flex items-center gap-3">
                <strong>AI Response</strong>
                <span className="text-xs bg-white/20 px-2 py-0.5 rounded">Gemini</span>
              </div>

              <div className="flex items-center gap-2">
                {responseTime && <span className="text-xs opacity-90">{responseTime}</span>}

                <button
                  onClick={handleCopy}
                  className="flex items-center gap-2 px-2 py-1 bg-white/10 hover:bg-white/20 rounded text-white text-sm"
                  aria-label="Copy response"
                >
                  {copyStatus === 'copied' ? (
                    <span className="text-sm">Copied</span>
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                      <path d="M8 2a2 2 0 00-2 2v1H5a2 2 0 00-2 2v7a2 2 0 002 2h7a2 2 0 002-2v-1h1a2 2 0 002-2V6a2 2 0 00-2-2H8z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            <div className="p-4">
              <div className="prose max-w-none">
                <ReactMarkdown components={{
                  code({ node, inline, className, children, ...props }) {
                    return inline ? (
                      <code className="bg-slate-100 px-1 py-0.5 rounded text-sm">{children as any}</code>
                    ) : (
                      <pre className="bg-slate-900 text-white p-3 rounded overflow-auto text-sm"><code>{children as any}</code></pre>
                    );
                  }
                }}>{response}</ReactMarkdown>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
