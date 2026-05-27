import { logger } from "./logger";

export interface ApiKeyInfo {
  key: string;
  maskedKey: string;
  status: 'healthy' | 'exhausted' | 'failed';
  cooldownUntil: number | null;
  consecutiveFailures: number;
  lastFailureReason: string | null;
}

export class GeminiRotator {
  private keys: ApiKeyInfo[] = [];
  private currentIndex: number = 0;
  
  // Cooldown durations in milliseconds
  private readonly COOLDOWN_RATE_LIMIT = 2 * 60 * 1000; // 2 minutes for 429 / resource exhaustion
  private readonly COOLDOWN_INVALID = 15 * 60 * 1000;    // 15 minutes for 400/403 invalid API keys
  private readonly COOLDOWN_GENERIC = 30 * 1000;         // 30 seconds for transient network/500 errors

  constructor() {
    this.initializeKeys();
  }

  private initializeKeys() {
    const keysSet = new Set<string>();
    
    // Parse GEMINI_API_KEYS (comma separated list)
    const envKeys = process.env.GEMINI_API_KEYS;
    if (envKeys) {
      envKeys.split(",").forEach(k => {
        const trimmed = k.trim().replace(/^["']|["']$/g, ''); // strip optional enclosing quotes
        if (trimmed) keysSet.add(trimmed);
      });
    }

    // Fallback to/include individual GEMINI_API_KEY
    const envKey = process.env.GEMINI_API_KEY;
    if (envKey) {
      const trimmed = envKey.trim().replace(/^["']|["']$/g, '');
      if (trimmed) keysSet.add(trimmed);
    }

    this.keys = Array.from(keysSet).map(key => ({
      key,
      maskedKey: this.maskKeyString(key),
      status: 'healthy',
      cooldownUntil: null,
      consecutiveFailures: 0,
      lastFailureReason: null
    }));

    if (this.keys.length > 0) {
      logger.info({ count: this.keys.length }, "Gemini API key rotation system initialized successfully");
      this.keys.forEach(k => {
        logger.info(`Loaded Gemini key: ${k.maskedKey}`);
      });
    } else {
      logger.warn("No Gemini API keys loaded. The chatbot service will fail to connect.");
    }
  }

  public maskKeyString(key: string): string {
    if (!key) return "MISSING_KEY";
    if (key.length <= 8) return "***";
    return `${key.slice(0, 6)}...${key.slice(-4)}`;
  }

  public getKeysCount(): number {
    return this.keys.length;
  }

  /**
   * Returns live status of all keys (masked for security)
   */
  public getKeysStatus() {
    const now = Date.now();
    return this.keys.map(k => {
      const isCooldown = k.cooldownUntil !== null && k.cooldownUntil > now;
      const timeRemaining = isCooldown ? Math.round((k.cooldownUntil! - now) / 1000) : 0;
      return {
        maskedKey: k.maskedKey,
        status: isCooldown ? (k.status === 'exhausted' ? 'exhausted_cooldown' : 'failed_cooldown') : k.status,
        timeRemainingSeconds: timeRemaining,
        consecutiveFailures: k.consecutiveFailures,
        lastFailureReason: k.lastFailureReason
      };
    });
  }

  /**
   * Retrieves the next healthy key in looped rotation.
   */
  public getNextKey(): string {
    if (this.keys.length === 0) {
      throw new Error("No Gemini API keys configured. Set GEMINI_API_KEYS or GEMINI_API_KEY in the environment.");
    }

    const now = Date.now();
    let checkedCount = 0;

    // Scan through all keys starting from current rotation index
    while (checkedCount < this.keys.length) {
      const idx = (this.currentIndex + checkedCount) % this.keys.length;
      const keyInfo = this.keys[idx];

      // Check if the key has finished its cooldown
      if (keyInfo.cooldownUntil !== null && keyInfo.cooldownUntil <= now) {
        logger.info({ maskedKey: keyInfo.maskedKey }, "Cooldown period completed for API key; restoring to healthy");
        keyInfo.status = 'healthy';
        keyInfo.cooldownUntil = null;
        keyInfo.consecutiveFailures = 0;
        keyInfo.lastFailureReason = null;
      }

      if (keyInfo.status === 'healthy') {
        // Advance current rotation index to enforce a fair round-robin distribution
        this.currentIndex = (idx + 1) % this.keys.length;
        logger.debug({ maskedKey: keyInfo.maskedKey }, "Selected healthy API key");
        return keyInfo.key;
      }

      checkedCount++;
    }

    // Fallback: If ALL keys are exhausted / in cooldown, select the one recovering the soonest
    logger.warn("All Gemini API keys are in cooldown. Attempting to select key with shortest remaining cooldown.");
    
    let bestIdx = 0;
    let earliestRecovery = Infinity;

    for (let i = 0; i < this.keys.length; i++) {
      const cooldown = this.keys[i].cooldownUntil ?? 0;
      if (cooldown < earliestRecovery) {
        earliestRecovery = cooldown;
        bestIdx = i;
      }
    }

    const fallbackKeyInfo = this.keys[bestIdx];
    logger.warn({
      maskedKey: fallbackKeyInfo.maskedKey,
      recoveryInSeconds: Math.round((earliestRecovery - now) / 1000)
    }, "Using recovery fallback key");

    return fallbackKeyInfo.key;
  }

  /**
   * Reports a successful API call
   */
  public reportSuccess(key: string) {
    const keyInfo = this.keys.find(k => k.key === key);
    if (!keyInfo) return;

    if (keyInfo.status !== 'healthy' || keyInfo.consecutiveFailures > 0) {
      logger.info({ maskedKey: keyInfo.maskedKey }, "API key restored to healthy status after a successful call");
      keyInfo.status = 'healthy';
      keyInfo.consecutiveFailures = 0;
      keyInfo.cooldownUntil = null;
      keyInfo.lastFailureReason = null;
    }
  }

  /**
   * Reports a failure using a key and triggers appropriate cooldown
   */
  public reportFailure(key: string, errorReason: string, statusCode?: number) {
    const keyInfo = this.keys.find(k => k.key === key);
    if (!keyInfo) return;

    keyInfo.consecutiveFailures++;
    keyInfo.lastFailureReason = errorReason;

    let cooldownDuration = this.COOLDOWN_GENERIC;

    // Detect specific Gemini API error patterns
    const isRateLimit = statusCode === 429 || 
                        errorReason.includes("exhausted") || 
                        errorReason.includes("429") || 
                        errorReason.includes("quota") ||
                        errorReason.includes("RESOURCE_EXHAUSTED");

    const isInvalidKey = statusCode === 400 || 
                         statusCode === 403 || 
                         errorReason.includes("INVALID_ARGUMENT") || 
                         errorReason.includes("API key not valid") ||
                         errorReason.includes("API_KEY_INVALID");

    if (isRateLimit) {
      keyInfo.status = 'exhausted';
      cooldownDuration = this.COOLDOWN_RATE_LIMIT;
      logger.warn({
        maskedKey: keyInfo.maskedKey,
        statusCode,
        cooldownSeconds: cooldownDuration / 1000,
        error: errorReason
      }, "API key hit quota limit/rate-limit. Entering cooldown.");
    } else if (isInvalidKey) {
      keyInfo.status = 'failed';
      cooldownDuration = this.COOLDOWN_INVALID;
      logger.error({
        maskedKey: keyInfo.maskedKey,
        statusCode,
        cooldownSeconds: cooldownDuration / 1000,
        error: errorReason
      }, "API key detected as invalid or expired. Entering long cooldown.");
    } else {
      // General error (network issues, 500s)
      if (keyInfo.consecutiveFailures >= 3) {
        keyInfo.status = 'failed';
        cooldownDuration = this.COOLDOWN_RATE_LIMIT; // Escalate cooldown if repeating
      }
      logger.warn({
        maskedKey: keyInfo.maskedKey,
        statusCode,
        consecutiveFailures: keyInfo.consecutiveFailures,
        cooldownSeconds: cooldownDuration / 1000,
        error: errorReason
      }, "API key experienced general/network failure.");
    }

    keyInfo.cooldownUntil = Date.now() + cooldownDuration;
  }
}

export const geminiRotator = new GeminiRotator();

interface GenerateContentOptions {
  contents: any[];
  systemInstruction?: any;
  model?: string;
}

/**
 * Executes a Gemini content generation request with automatic retry and key failover.
 */
export async function generateContentWithRotation(
  options: GenerateContentOptions
): Promise<{ text: string; rawData: any }> {
  const model = options.model ?? "gemini-2.5-flash";
  const keysCount = geminiRotator.getKeysCount();
  
  let attempts = 0;
  let lastError: any = null;
  const maxAttempts = Math.max(keysCount, 3); // Allow at least 3 attempts even if only 1 key is defined

  while (attempts < maxAttempts) {
    const key = geminiRotator.getNextKey();
    const maskedKey = geminiRotator.maskKeyString(key);
    attempts++;

    logger.info({
      model,
      maskedKey,
      attempt: attempts,
      maxAttempts
    }, "Sending generation request to Gemini API");

    const apiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;

    try {
      const response = await fetch(apiEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          contents: options.contents,
          systemInstruction: options.systemInstruction
        }),
        signal: AbortSignal.timeout(15000) // 15s request timeout
      });

      if (!response.ok) {
        const errorText = await response.text();
        let parsedErrorMsg = errorText;
        try {
          const parsed = JSON.parse(errorText);
          parsedErrorMsg = parsed.error?.message || parsed.error?.status || errorText;
        } catch {
          // ignore parsing error
        }

        logger.warn({
          statusCode: response.status,
          maskedKey,
          error: parsedErrorMsg
        }, "Gemini API request failed using active key");

        geminiRotator.reportFailure(key, parsedErrorMsg, response.status);
        lastError = new Error(`Gemini API returned HTTP ${response.status}: ${parsedErrorMsg}`);
        continue; // Failover to the next rotated key
      }

      const data: any = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;

      if (!text) {
        const emptyErrReason = "Received empty or unexpected response structure from Gemini API";
        logger.error({ responseData: data, maskedKey }, emptyErrReason);
        geminiRotator.reportFailure(key, emptyErrReason, 200);
        lastError = new Error(emptyErrReason);
        continue; // Failover to the next rotated key
      }

      // Successful request!
      geminiRotator.reportSuccess(key);
      logger.info({ maskedKey, attempt: attempts }, "Gemini API request succeeded");
      return { text, rawData: data };

    } catch (err: any) {
      const errMessage = err.message || String(err);
      logger.error({
        maskedKey,
        error: errMessage
      }, "Network/Timeout error communicating with Gemini API");

      geminiRotator.reportFailure(key, errMessage);
      lastError = err;
      continue; // Failover to the next rotated key
    }
  }

  logger.error({
    attempts,
    lastError: lastError?.message || lastError
  }, "All Gemini API keys exhausted and failed.");

  throw lastError || new Error("Failed to communicate with Gemini API after retrying across multiple keys.");
}
