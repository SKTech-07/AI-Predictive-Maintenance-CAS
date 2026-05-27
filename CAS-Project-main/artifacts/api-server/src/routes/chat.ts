import { Router, type IRouter } from "express";
import { logger } from "../lib/logger";
import { generateContentWithRotation, geminiRotator } from "../lib/geminiRotator";

const router: IRouter = Router();

const MODEL_NAME = "gemini-2.5-flash";

// Diagnostic endpoint to check live API key rotation status
router.get("/v1/chat/gemini-status", (_req, res) => {
  try {
    const status = geminiRotator.getKeysStatus();
    res.json({
      totalKeys: geminiRotator.getKeysCount(),
      keys: status
    });
  } catch (error: any) {
    logger.error({ err: error }, "Failed to get Gemini keys status");
    res.status(500).json({ error: "Failed to get Gemini keys status", details: error.message });
  }
});

router.post("/v1/chat", async (req, res) => {
  const { messages, liveData } = req.body;

  if (!messages || !Array.isArray(messages)) {
    res.status(400).json({ error: "Invalid input. 'messages' array is required." });
    return;
  }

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

  // Construct dynamic maintenance and telemetry system instruction if liveData is provided
  let systemInstruction: any = undefined;

  if (liveData) {
    const { machines, predictions, aggregates } = liveData;

    if (machines && predictions && aggregates) {
      const liveStatusText = `You are CubeAI Copilot, a premium maintenance and operations AI assistant for a paper manufacturing plant.
Ground your answers strictly in the active live plant telemetry and actual priority alerts provided below. Avoid hallucinating alerts or using vague placeholder examples (like "e.g., 5 alerts") in your answers. ALWAYS give specific details using the live data if the user asks about alerts, equipment health, or RUL.

CURRENT LIVE TELEMETRY AND ALERTS:
- Active Alerts Count: ${aggregates.totalAlerts}
- Anomalies Detected: ${aggregates.anomalyCount}
- Average RUL: ${aggregates.avgRul.toFixed(1)} Hours
- Average Production Loss: ${aggregates.avgProductionLoss}%

LIVE EQUIPMENT STATUS & HEALTH MATRIX:
${predictions.map((p: any) => {
  const mMeta = machines.find((m: any) => m.machineId === p.machineId);
  const name = mMeta ? mMeta.machineName : p.machineId;
  const area = mMeta ? mMeta.area : p.machineType;
  
  // Format active sensors values if available
  const sensorStrings = mMeta?.sensors ? Object.entries(mMeta.sensors).map(([k, v]) => `${k}: ${v}`).join(", ") : "";
  
  return `- ${name} (${area}): Health ${p.health}%, Status ${p.status}, RUL ${p.rul.toFixed(1)} hrs, Prod. Loss ${p.productionLoss}%, Active Alerts: [${p.alerts.join(", ") || "None"}], Sensors: {${sensorStrings}}`;
}).join("\n")}

TRIGGERED PRIORITY ALERTS:
${predictions.flatMap((p: any) => {
  const mMeta = machines.find((m: any) => m.machineId === p.machineId);
  const name = mMeta ? mMeta.machineName : p.machineId;
  return p.alerts.map((a: string) => `- [${p.status.toUpperCase()}] ${name}: ${a}`);
}).join("\n") || "- No active alerts detected."}

Please format all response messages beautifully in clean markdown, using list items (-), headings (###), bold texts (**bold**), and inline code (\`code\`) to make the report shift-ready, highly professional, and extremely easy for engineers to scan. Be concise.`;

      systemInstruction = {
        parts: [{ text: liveStatusText }]
      };
    }
  }

  if (!systemInstruction) {
    systemInstruction = {
      parts: [{
        text: `You are CubeAI Copilot, a premium maintenance and operations AI assistant for a paper manufacturing plant. Please answer operations and maintenance questions professionally and concisely.`
      }]
    };
  }

  try {
    // Utilize our automatic rotating content generator
    const { text } = await generateContentWithRotation({
      contents,
      systemInstruction,
      model: MODEL_NAME
    });

    res.json({
      message: text
    });
  } catch (error: any) {
    logger.error({
      geminiError: error.message || error,
      selectedModel: MODEL_NAME,
      generatedPrompt: JSON.stringify(contents)
    }, "Internal error communicating with Gemini API after retrying across rotated keys");

    res.status(500).json({
      error: "Internal server error",
      details: error.message || error
    });
  }
});

export default router;
