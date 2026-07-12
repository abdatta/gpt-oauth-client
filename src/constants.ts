export const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
export const AUTH_URL = "https://auth.openai.com/oauth/authorize";
export const TOKEN_URL = "https://auth.openai.com/oauth/token";
export const CODEX_API_URL = "https://chatgpt.com/backend-api/codex/responses";
export const CODEX_MODELS_URL = "https://chatgpt.com/backend-api/codex/models";
// Model discovery is capability-gated by the official Codex client version.
// This client uses the generic Responses transport, so request the full list
// and filter it by the API/visibility flags returned by the server.
export const MODEL_DISCOVERY_CLIENT_VERSION = "999.999.999";
export const CALLBACK_PORT = 1455;
export const REDIRECT_URI = `http://localhost:${CALLBACK_PORT}/auth/callback`;

export const HEADERS = {
  ORIGINATOR: "codex_cli_rs",
  BETA: "responses=experimental",
  USER_AGENT:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
};
