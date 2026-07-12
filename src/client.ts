import open from "open";
import { v4 as uuidv4 } from "uuid";
import * as fs from "fs";
import {
  generateState,
  generatePKCE,
  exchangeCodeForToken,
  refreshAccessToken,
} from "./auth";
import { waitForCallback } from "./host";
import {
  AUTH_URL,
  CLIENT_ID,
  CODEX_API_URL,
  CODEX_MODELS_URL,
  HEADERS,
  MODEL_DISCOVERY_CLIENT_VERSION,
  REDIRECT_URI,
} from "./constants";
import {
  GPTOAuthSession,
  SendMessageOptions,
  ChatMessage,
  GPTOAuthResponse,
  ConversationHistory,
  InputMessage,
  GPTOAuthApiEvent,
  GPTOAuthModel,
} from "./types";

export interface GPTOAuthClientOptions {
  initialSession?: GPTOAuthSession;
  storagePath?: string;
}

export class GPTOAuthClient {
  private session: GPTOAuthSession | null = null;
  private storagePath: string | null = null;
  private modelCache: GPTOAuthModel[] = [];
  private modelCacheExpiresAt = 0;

  constructor(options?: GPTOAuthClientOptions | GPTOAuthSession) {
    if (options) {
      if ("accessToken" in options) {
        // Legacy constructor support
        this.session = options as GPTOAuthSession;
      } else {
        this.session = options.initialSession || null;
        this.storagePath = options.storagePath || null;
      }
    }

    // Auto-load if storage path is provided and no session exists
    if (this.storagePath && !this.session) {
      this.loadSession();
    }
  }

  private loadSession() {
    if (!this.storagePath) return;
    try {
      if (fs.existsSync(this.storagePath)) {
        const data = fs.readFileSync(this.storagePath, "utf8");
        this.session = JSON.parse(data);
      }
    } catch (e) {
      // ignore error
    }
  }

  private saveSession() {
    if (!this.storagePath || !this.session) return;
    try {
      fs.writeFileSync(this.storagePath, JSON.stringify(this.session, null, 2));
    } catch (e) {
      // ignore error
    }
  }

  public getSession(): GPTOAuthSession | null {
    return this.session;
  }

  /**
   * Returns whether the current access token can be used without refreshing.
   * A persisted session may still exist after its token expires, so callers
   * should use this instead of treating getSession() as an authentication check.
   */
  public isAuthenticated(): boolean {
    return this.session !== null && Date.now() < this.session.expiresAt;
  }

  /**
   * Returns the models currently enabled for this ChatGPT account. The API's
   * priority order is preserved, so the first item is the preferred default.
   */
  public async listModels(forceRefresh = false): Promise<GPTOAuthModel[]> {
    if (!this.session) throw new Error("Not authenticated");

    if (Date.now() >= this.session.expiresAt) {
      await this.refreshSession();
    }

    if (
      !forceRefresh &&
      this.modelCache.length > 0 &&
      Date.now() < this.modelCacheExpiresAt
    ) {
      return [...this.modelCache];
    }

    const url = new URL(CODEX_MODELS_URL);
    url.searchParams.set("client_version", MODEL_DISCOVERY_CLIENT_VERSION);

    try {
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${this.session.accessToken}`,
          Accept: "application/json",
          [HEADERS.ORIGINATOR]: "codex_cli_rs",
          "OpenAI-Beta": "responses=experimental",
          "chatgpt-account-id": this.session.accountId,
        },
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Models API Error ${res.status}: ${text}`);
      }

      const payload = (await res.json()) as {
        models?: Array<{
          slug?: string;
          display_name?: string;
          description?: string;
          priority?: number;
          visibility?: string;
          supported_in_api?: boolean;
        }>;
      };

      const models = (payload.models || [])
        .filter(
          (model) =>
            !!model.slug &&
            model.visibility !== "hide" &&
            model.supported_in_api !== false,
        )
        .map((model) => ({
          slug: model.slug!,
          displayName: model.display_name || model.slug!,
          description: model.description,
          priority: model.priority ?? Number.MAX_SAFE_INTEGER,
        }))
        .sort(
          (a, b) =>
            a.priority - b.priority || a.displayName.localeCompare(b.displayName),
        );

      if (models.length === 0) {
        throw new Error("The account has no supported Codex models");
      }

      this.modelCache = models;
      this.modelCacheExpiresAt = Date.now() + 5 * 60 * 1000;
      return [...models];
    } catch (error) {
      // A brief discovery outage should not interrupt a model that was already
      // confirmed for this account during the current process lifetime.
      if (this.modelCache.length > 0) return [...this.modelCache];
      throw error;
    }
  }

  public async getDefaultModel(forceRefresh = false): Promise<string> {
    const models = await this.listModels(forceRefresh);
    return models[0].slug;
  }

  public async connect(): Promise<GPTOAuthSession> {
    // Check if we have a valid session already
    if (this.session && Date.now() < this.session.expiresAt) {
      return this.session;
    }

    // Try to refresh if expired but exists
    if (this.session && this.session.refreshToken) {
      try {
        await this.refreshSession();
        return this.session!;
      } catch {
        // refresh failed, continue to new auth
      }
    }

    const state = generateState();
    const { verifier, challenge } = await generatePKCE();

    const params = new URLSearchParams({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      scope: "openid profile email offline_access",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: state,
      id_token_add_organizations: "true",
      codex_cli_simplified_flow: "true",
      originator: "codex_cli_rs",
    });

    const authUrl = `${AUTH_URL}?${params.toString()}`;

    // Open browser
    await open(authUrl);

    // Wait for callback
    const result = await waitForCallback(state);

    if (!result.code || result.error) {
      throw new Error(
        `Authentication failed: ${result.error || "Unknown error"}`,
      );
    }

    const tokens = await exchangeCodeForToken(result.code, verifier);
    if (tokens.type === "failed" || !tokens.access || !tokens.refresh) {
      throw new Error("Failed to exchange code for tokens");
    }

    // We need to extract the account ID from the token (JWT)
    // Simplistic decoding for now, focusing on getting it working
    const accountId = this.extractAccountId(tokens.access);

    this.session = {
      accessToken: tokens.access,
      refreshToken: tokens.refresh,
      expiresAt: tokens.expires || Date.now() + 3600000,
      accountId: accountId || "",
    };

    this.saveSession();

    return this.session;
  }

  private extractAccountId(token: string): string | null {
    try {
      const parts = token.split(".");
      if (parts.length !== 3) return null;
      const payload = JSON.parse(
        Buffer.from(parts[1], "base64").toString("utf-8"),
      );
      return (
        payload?.["https://api.openai.com/auth"]?.chatgpt_account_id || null
      );
    } catch {
      return null;
    }
  }

  private async refreshSession(): Promise<void> {
    if (!this.session) throw new Error("No session to refresh");

    const result = await refreshAccessToken(this.session.refreshToken);
    if (result.type === "success" && result.access && result.refresh) {
      this.session.accessToken = result.access;
      this.session.refreshToken = result.refresh;
      this.session.expiresAt = result.expires || Date.now() + 3600000;
      this.saveSession();
    } else {
      throw new Error("Session expired and refresh failed");
    }
  }

  public async sendMessage(
    promptOrHistory: string | ConversationHistory,
    options: SendMessageOptions = {},
  ): Promise<GPTOAuthResponse> {
    if (!this.session) throw new Error("Not authenticated");

    if (Date.now() >= this.session.expiresAt) {
      await this.refreshSession();
    }

    const model = options.model || (await this.getDefaultModel());
    const conversationId = options.conversationId || uuidv4();
    const parentMessageId = options.parentMessageId || uuidv4();
    const messageId = uuidv4();

    let input: InputMessage[];
    if (typeof promptOrHistory === "string") {
      input = [
        {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: promptOrHistory }],
        },
      ];
    } else {
      input = promptOrHistory;
    }

    const body = {
      model: model,
      store: false,
      stream: true,
      instructions:
        options.instructions ||
        "You are a helpful assistant running via the Codex CLI.",
      input: input,
      include: ["reasoning.encrypted_content"],
      text: { verbosity: "medium" },
      reasoning: { effort: "medium", summary: "auto" },
    };

    if (options.conversationId) {
      Object.assign(body, { conversation_id: options.conversationId });
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.session.accessToken}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      [HEADERS.ORIGINATOR]: "codex_cli_rs",
      "OpenAI-Beta": "responses=experimental",
      "chatgpt-account-id": this.session.accountId,
    };

    if (options.conversationId) {
      headers["conversation_id"] = options.conversationId;
    }

    // For this demo, we are going to assume non-streaming response for simplicity
    // But the API returns SSE. We need to parse it.
    // Or if we want to support streaming, we'd yield.

    const res = await fetch(CODEX_API_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`API Error ${res.status}: ${txt}`);
    }

    // Parse SSE response to find the final message content
    const text = await res.text();
    const lines = text.split("\n");
    let fullContent = "";
    let reasoning = "";
    let responseError = "";
    let usage: GPTOAuthResponse["usage"];

    for (const line of lines) {
      if (line.startsWith("data: ")) {
        const dataStr = line.slice(6);
        if (dataStr === "[DONE]") continue;
        try {
          const event = JSON.parse(dataStr) as GPTOAuthApiEvent;

          if (event.type === "response.output_text.delta" && event.delta) {
            fullContent += event.delta;
            continue;
          }

          const rawEvent = event as unknown as {
            type: string;
            error?: string | { message?: string };
            response?: { error?: string | { message?: string } };
          };
          if (rawEvent.type === "error" || rawEvent.type === "response.failed") {
            const error = rawEvent.error || rawEvent.response?.error;
            responseError =
              typeof error === "string"
                ? error
                : error?.message || "The response failed";
            continue;
          }

          // Look for response.done or response.completed event
          if (
            event.type === "response.done" ||
            event.type === "response.completed"
          ) {
            const finalResponse = event.response;

            // Surface token usage when the completed event reports it.
            if (finalResponse.usage) {
              usage = finalResponse.usage;
            }

            // Extract content and reasoning from output array
            if (Array.isArray(finalResponse.output)) {
              for (const item of finalResponse.output) {
                if (item.type === "message") {
                  const messageContent = item.content
                    .map((contentItem) =>
                      typeof contentItem === "string" ? contentItem : contentItem.text,
                    )
                    .join("");
                  if (messageContent) fullContent = messageContent;
                } else if (item.type === "reasoning") {
                  if (item.summary && item.summary[0] && item.summary[0].text) {
                    reasoning = item.summary[0].text;
                  }
                }
              }
            }

            // Fallback logic
            if (!fullContent && finalResponse.message) {
              if (finalResponse.message.content?.parts?.[0]) {
                fullContent = finalResponse.message.content.parts[0];
              }
            }

            // If we found the done event, we can stop parsing
            break;
          }
        } catch {
          // ignore parsing errors for individual lines
        }
      }
    }

    if (!fullContent) {
      if (responseError) {
        return {
          content: `Error in response: ${responseError}`,
          reasoning: reasoning,
          usage,
        };
      }
    }

    return {
      content: fullContent || "<No response text found in stream>",
      reasoning: reasoning,
      usage,
    };
  }

  public async *sendMessageStream(
    promptOrHistory: string | ConversationHistory,
    options: SendMessageOptions = {},
  ): AsyncGenerator<GPTOAuthResponse> {
    if (!this.session) throw new Error("Not authenticated");

    if (Date.now() >= this.session.expiresAt) {
      await this.refreshSession();
    }

    const model = options.model || (await this.getDefaultModel());
    const conversationId = options.conversationId || uuidv4();
    const parentMessageId = options.parentMessageId || uuidv4();
    const messageId = uuidv4();

    let input: InputMessage[];
    if (typeof promptOrHistory === "string") {
      input = [
        {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: promptOrHistory }],
        },
      ];
    } else {
      input = promptOrHistory;
    }

    const body = {
      model: model,
      store: false,
      stream: true,
      instructions:
        options.instructions ||
        "You are a helpful assistant running via the Codex CLI.",
      input: input,
      include: ["reasoning.encrypted_content"],
      text: { verbosity: "medium" },
      reasoning: { effort: "medium", summary: "auto" },
    };

    if (options.conversationId) {
      Object.assign(body, { conversation_id: options.conversationId });
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.session.accessToken}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      [HEADERS.ORIGINATOR]: "codex_cli_rs",
      "OpenAI-Beta": "responses=experimental",
      "chatgpt-account-id": this.session.accountId,
    };

    if (options.conversationId) {
      headers["conversation_id"] = options.conversationId;
    }

    const res = await fetch(CODEX_API_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`API Error ${res.status}: ${txt}`);
    }

    if (!res.body) throw new Error("Response body is null");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();

    let buffer = "";
    let fullContent = "";
    let fullReasoning = "";
    let usage: GPTOAuthResponse["usage"];

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          console.log("Stream reader done.");
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const dataStr = line.slice(6);
            if (dataStr === "[DONE]") continue;
            try {
              const event = JSON.parse(dataStr) as GPTOAuthApiEvent;
              // console.log("Stream Event Type:", event.type); // Comment out verbose logs

              // Handle reasoning deltas
              if (event.type === "response.reasoning_summary_text.delta") {
                if (event.delta) {
                  fullReasoning += event.delta;
                  yield { content: fullContent, reasoning: fullReasoning };
                }
              }

              // Handle content deltas
              if (event.type === "response.output_text.delta") {
                if (event.delta) {
                  fullContent += event.delta;
                  yield { content: fullContent, reasoning: fullReasoning };
                }
              }

              if (
                event.type === "response.done" ||
                event.type === "response.completed"
              ) {
                const finalResponse = event.response;
                if (finalResponse.usage) {
                  usage = finalResponse.usage;
                }
                if (Array.isArray(finalResponse.output)) {
                  for (const item of finalResponse.output) {
                    if (item.type === "message") {
                      if (item.content && item.content[0]) {
                        const messageContent =
                          typeof item.content[0] === "string"
                            ? item.content[0]
                            : item.content[0].text || "";
                        if (messageContent) fullContent = messageContent;
                      }
                    } else if (item.type === "reasoning") {
                      if (item.summary?.[0]?.text)
                        fullReasoning = item.summary[0].text;
                    }
                  }
                }
                if (
                  !fullContent &&
                  finalResponse.message?.content?.parts?.[0]
                ) {
                  fullContent = finalResponse.message.content.parts[0];
                }

                yield { content: fullContent, reasoning: fullReasoning, usage };
              }
            } catch (e) {
              // ignore
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}
