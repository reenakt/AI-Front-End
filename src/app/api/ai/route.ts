import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    const { prompt, systemPrompt: userSystem, options = {} } = await req.json();
    const forceJSON = Boolean(options.forceJSON);

    const strictJsonSystem = `
You are a senior frontend engineer.
Return ONLY a JSON object with the exact shape:
{
  "issues": ["..."],
  "improvements": ["..."],
  "accessibility": ["..."],
  "performance": ["..."]
}
Do NOT add any surrounding text or markdown. Output must be valid JSON only.
Be concise and practical.
`;

    // Build the full prompt based on user system prompt and forceJSON option
    let fullPrompt = prompt;
    if (forceJSON && !userSystem) {
      fullPrompt = `${strictJsonSystem}\nCode:\n${prompt}`;
    } else if (userSystem && forceJSON) {
      fullPrompt = `${userSystem}\n\n${strictJsonSystem}\n\nCode:\n${prompt}`;
    } else if (userSystem) {
      fullPrompt = `${userSystem}\n\n${prompt}`;
    }

    const model = process.env.GOOGLE_GEMINI_MODEL ?? "gemini-2.5-flash";

    const url = `https://generativelanguage.googleapis.com/v1/models/${model}:generateContent?key=${process.env.GOOGLE_GEMINI_API_KEY}`;


    const response = await fetch(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [{ text: fullPrompt }],
            },
          ],
        }),
      }
    );

    const data = await response.json();

    console.log("Gemini raw response:", JSON.stringify(data, null, 2));
    const reply =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ??
      "No response from Gemini";

    const raw = String(reply ?? "").trim();

    // If caller didn't request JSON, return the raw reply as-is
    if (!forceJSON) {
      return NextResponse.json({ reply: raw });
    }

    // Otherwise, try to robustly parse JSON from the model's output
    // Remove common code fences and surrounding text
    let cleaned = raw.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();

    // Try to extract JSON object or array substring
    let jsonText = cleaned;
    const firstCurly = cleaned.indexOf("{");
    const lastCurly = cleaned.lastIndexOf("}");
    const firstBracket = cleaned.indexOf("[");
    const lastBracket = cleaned.lastIndexOf("]");

    if (firstCurly !== -1 && lastCurly !== -1 && lastCurly > firstCurly) {
      jsonText = cleaned.slice(firstCurly, lastCurly + 1);
    } else if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
      jsonText = cleaned.slice(firstBracket, lastBracket + 1);
    }

    let parsed: any;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      console.error("Failed to parse AI reply as JSON", { raw });
      return NextResponse.json({ error: "Invalid AI response", raw }, { status: 502 });
    }

    // Validate expected shape
    const okShape =
      parsed &&
      typeof parsed === "object" &&
      Array.isArray(parsed.issues) &&
      Array.isArray(parsed.improvements) &&
      Array.isArray(parsed.accessibility) &&
      Array.isArray(parsed.performance);

    if (!okShape) {
      console.error("AI returned invalid shape", { parsed });
      return NextResponse.json({ error: "AI returned invalid shape", parsed }, { status: 502 });
    }

    return NextResponse.json(parsed);
  } catch (error) {
    console.error("Gemini API error:", error);
    return NextResponse.json(
      { error: "Gemini API failed" },
      { status: 500 }
    );
  }
}
