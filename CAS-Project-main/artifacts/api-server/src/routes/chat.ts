import { Router, type IRouter } from "express";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const MODEL_NAME = "gemini-2.5-flash";

router.post("/v1/chat", async (req, res) => {
  const { messages } = req.body;

  if (!messages || !Array.isArray(messages)) {
    res.status(400).json({ error: "Invalid input. 'messages' array is required." });
    return;
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;

  // Format messages for Gemini API
  // Gemini expects roles: "user" or "model"
  const contents = messages.map((m: any) => {
    const role = m.role === "assistant" || m.role === "model" ? "model" : "user";
    const text = m.content || m.text || "";
    return {
      role,
      parts: [{ text }]
    };
  });

  const apiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${geminiApiKey || ""}`;

  try {
    const response = await fetch(apiEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ contents })
    });

    if (!response.ok) {
      const errorText = await response.text();
      
      // Detailed error logging as requested
      logger.error({
        geminiError: errorText,
        httpStatus: response.status,
        apiKeyDetected: !!geminiApiKey,
        selectedModel: MODEL_NAME,
        generatedPrompt: JSON.stringify(contents)
      }, "Gemini API error occurred");

      res.status(response.status).json({
        error: "Gemini API error",
        status: response.status,
        details: errorText
      });
      return;
    }

    const data: any = await response.json();
    const reply = data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!reply) {
      logger.error({ responseData: data }, "Unexpected empty response from Gemini API");
      res.status(500).json({ error: "Empty response from Gemini API" });
      return;
    }

    res.json({
      message: reply
    });
  } catch (error: any) {
    logger.error({
      geminiError: error.message || error,
      httpStatus: 500,
      apiKeyDetected: !!geminiApiKey,
      selectedModel: MODEL_NAME,
      generatedPrompt: JSON.stringify(contents)
    }, "Internal error communicating with Gemini API");

    res.status(500).json({
      error: "Internal server error",
      details: error.message || error
    });
  }
});

export default router;
