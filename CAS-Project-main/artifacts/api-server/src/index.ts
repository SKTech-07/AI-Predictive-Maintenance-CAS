import app from "./app";
import { logger } from "./lib/logger";
import { geminiRotator } from "./lib/geminiRotator";

const port = Number(process.env.PORT) || 8080;

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  const keyCount = geminiRotator.getKeysCount();
  if (keyCount > 0) {
    logger.info({ keyCount }, "Gemini key rotation service active");
  } else {
    logger.warn("No GEMINI_API_KEYS or GEMINI_API_KEY defined in the environment.");
  }

  logger.info({ port }, "Server listening");
});
