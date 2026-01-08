import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const prompt = body?.prompt?.toString?.().trim?.();
    const opts = body?.options ?? {};

    if (!prompt) {
      return NextResponse.json(
        { error: "Missing 'prompt' in request body" },
        { status: 400 }
      );
    }

    // Verbosity presets
    const verbosity = opts.verbosity || "normal"; // 'short' | 'normal' | 'detailed'

    const defaults = {
      short: { maxOutputTokens: 80, temperature: 0.1, candidateCount: 1 },
      normal: { maxOutputTokens: 150, temperature: 0.2, candidateCount: 1 },
      detailed: { maxOutputTokens: 350, temperature: 0.3, candidateCount: 1 },
    } as const;

    const preset = defaults[verbosity as keyof typeof defaults] ?? defaults.normal;

    const maxOutputTokens = Number(opts.maxOutputTokens ?? preset.maxOutputTokens);
    const temperature = Number(opts.temperature ?? preset.temperature);
    const candidateCount = Number(opts.candidateCount ?? preset.candidateCount);

    const timeoutMs = Number(opts.timeoutMs ?? 10000); // default 10s

    if (!process.env.GOOGLE_GEMINI_API_KEY) {
      console.error("Missing GOOGLE_GEMINI_API_KEY");
      return NextResponse.json(
        { error: "Server misconfiguration: missing API key" },
        { status: 500 }
      );
    }

    const model = process.env.GOOGLE_GEMINI_MODEL ?? "gemini-2.5-flash";

    const url = `https://generativelanguage.googleapis.com/v1/models/${model}:generateContent?key=${process.env.GOOGLE_GEMINI_API_KEY}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          // include generation parameters supported by the API
          temperature,
          candidateCount,
          maxOutputTokens,
          contents: [
            {
              role: "user",
              parts: [{ text: prompt }],
            },
          ],
        }),
      });
    } catch (err: any) {
      clearTimeout(timeout);
      if (err?.name === "AbortError") {
        console.error("Gemini request aborted due to timeout");
        return NextResponse.json(
          { error: "Request timed out" },
          { status: 504 }
        );
      }
      console.error("Gemini fetch failed:", err);
      return NextResponse.json(
        { error: "Gemini fetch failed" },
        { status: 502 }
      );
    }

    clearTimeout(timeout);

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }

    console.debug("Gemini response:", data);

    if (!response.ok) {
      console.error("Gemini API returned non-OK status", response.status, data);

      // If the API rejects generation parameters, retry without them and
      // add a concise system instruction to make responses short.
      const errMsg = data?.error?.message ?? "";
      if (
        response.status === 400 &&
        /Unknown name \"(temperature|candidateCount|maxOutputTokens)\"/.test(errMsg)
      ) {
        console.warn("Gemini rejected generation params; retrying without those fields.");

        // Build a simpler request body without generation params and with a
        // system instruction to keep replies concise when verbosity is 'short'.
        const systemText = verbosity === "short"
          ? "Respond concisely in 1-2 short paragraphs or <=80 words."
          : "Provide a concise answer.";

        const fallbackController = new AbortController();
        const fallbackTimeout = setTimeout(() => fallbackController.abort(), timeoutMs);

        try {
          // First attempt: use the 'model' role (supported according to API message)
          let fallbackRes = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: fallbackController.signal,
            body: JSON.stringify({
              contents: [
                { role: "model", parts: [{ text: systemText }] },
                { role: "user", parts: [{ text: prompt }] },
              ],
            }),
          });

          clearTimeout(fallbackTimeout);

          let fallbackText = await fallbackRes.text();
          let fallbackData;
          try {
            fallbackData = JSON.parse(fallbackText);
          } catch {
            fallbackData = { raw: fallbackText };
          }

          // If the API still rejects the role (some models only accept 'user'), retry by
          // embedding the instruction into the user's message (single 'user' role).
          if (!fallbackRes.ok) {
            const msg = fallbackData?.error?.message ?? "";
            if (/Please use a valid role/i.test(msg)) {
              console.warn("Gemini rejected 'model' role; retrying by embedding instruction into user message.");

              // Recreate a new controller and timeout for the second retry
              const retryController = new AbortController();
              const retryTimeout = setTimeout(() => retryController.abort(), timeoutMs);

              try {
                const combined = `${systemText}\n\n${prompt}`;
                const retryRes = await fetch(url, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  signal: retryController.signal,
                  body: JSON.stringify({
                    contents: [
                      { role: "user", parts: [{ text: combined }] },
                    ],
                  }),
                });

                clearTimeout(retryTimeout);

                const retryText = await retryRes.text();
                let retryData;
                try {
                  retryData = JSON.parse(retryText);
                } catch {
                  retryData = { raw: retryText };
                }

                if (!retryRes.ok) {
                  console.error("Gemini retry returned non-OK status", retryRes.status, retryData);
                  return NextResponse.json(
                    { error: "Gemini API error (retry)", status: retryRes.status, data: retryData },
                    { status: 502 }
                  );
                }

                const retryReply =
                  retryData?.candidates?.[0]?.content?.parts?.[0]?.text ??
                  retryData?.candidates?.[0]?.content?.[0]?.text ??
                  retryData?.output?.[0]?.content?.parts?.[0]?.text ??
                  undefined;

                if (!retryReply) {
                  return NextResponse.json(
                    { error: "No response from Gemini (retry)", data: retryData },
                    { status: 502 }
                  );
                }

                return NextResponse.json({ reply: retryReply });
              } catch (err: any) {
                clearTimeout(retryTimeout);
                if (err?.name === "AbortError") {
                  console.error("Gemini retry request aborted due to timeout");
                  return NextResponse.json(
                    { error: "Request timed out (retry)" },
                    { status: 504 }
                  );
                }

                console.error("Gemini retry fetch failed:", err);
                return NextResponse.json(
                  { error: "Gemini fetch failed (retry)" },
                  { status: 502 }
                );
              }
            }

            console.error("Gemini fallback returned non-OK status", fallbackRes.status, fallbackData);
            return NextResponse.json(
              { error: "Gemini API error (fallback)", status: fallbackRes.status, data: fallbackData },
              { status: 502 }
            );
          }

          const fallbackReply =
            fallbackData?.candidates?.[0]?.content?.parts?.[0]?.text ??
            fallbackData?.candidates?.[0]?.content?.[0]?.text ??
            fallbackData?.output?.[0]?.content?.parts?.[0]?.text ??
            undefined;

          if (!fallbackReply) {
            return NextResponse.json(
              { error: "No response from Gemini (fallback)", data: fallbackData },
              { status: 502 }
            );
          }

          return NextResponse.json({ reply: fallbackReply });
        } catch (err: any) {
          clearTimeout(fallbackTimeout);
          if (err?.name === "AbortError") {
            console.error("Gemini fallback request aborted due to timeout");
            return NextResponse.json(
              { error: "Request timed out (fallback)" },
              { status: 504 }
            );
          }

          console.error("Gemini fallback fetch failed:", err);
          return NextResponse.json(
            { error: "Gemini fetch failed (fallback)" },
            { status: 502 }
          );
        }
      }

      // Pass through the API error body to the client for easier debugging
      return NextResponse.json(
        { error: "Gemini API error", status: response.status, data },
        { status: 502 }
      );
    }

    // Multiple fallback paths to extract generated text
    const reply =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ??
      data?.candidates?.[0]?.content?.[0]?.text ??
      data?.output?.[0]?.content?.parts?.[0]?.text ??
      data?.candidates?.[0]?.output?.[0]?.content?.parts?.[0]?.text ??
      undefined;

    if (!reply) {
      return NextResponse.json(
        { error: "No response from Gemini", data },
        { status: 502 }
      );
    }

    return NextResponse.json({ reply });
  } catch (error) {
    console.error("Gemini API error:", error);
    return NextResponse.json(
      { error: "Gemini API failed" },
      { status: 500 }
    );
  }
}
