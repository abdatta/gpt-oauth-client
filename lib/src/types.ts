export interface TokenResult {
  type: "success" | "failed";
  access?: string;
  refresh?: string;
  expires?: number;
}

export interface JWTPayload {
  "https://api.openai.com/auth"?: {
    chatgpt_account_id?: string;
  };
  [key: string]: any;
}

export interface CodexSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  accountId: string;
}

export interface SendMessageOptions {
  model?: string;
  stream?: boolean;
  conversationId?: string;
  parentMessageId?: string;
  instructions?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: {
    content_type: "text";
    parts: string[];
  };
  create_time?: number;
}

export interface CodexResponse {
  content: string;
  reasoning?: string;
  fullResponse?: any;
}
