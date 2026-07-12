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
  [key: string]: unknown;
}

export interface GPTOAuthSession {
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

export interface GPTOAuthModel {
  slug: string;
  displayName: string;
  description?: string;
  priority: number;
}

// Legacy ChatMessage type (kept for backwards compatibility)
export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: {
    content_type: "text";
    parts: string[];
  };
  create_time?: number;
}

// API Input Message Types
export interface InputTextContent {
  type: "input_text";
  text: string;
}

export interface OutputTextContent {
  type: "output_text";
  text: string;
}

export type MessageContent = InputTextContent | OutputTextContent;

export interface InputMessage {
  type: "message";
  role: "user" | "assistant" | "system";
  content: MessageContent[];
}

export type ConversationHistory = InputMessage[];

// Token usage as reported by the API's `response.completed` event. All fields
// optional so a provider that omits usage never breaks consumers.
export interface GPTOAuthUsage {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  input_tokens_details?: Record<string, number>;
  output_tokens_details?: Record<string, number>;
}

// API Response Types
export interface GPTOAuthResponse {
  content: string;
  reasoning?: string;
  // Present when the API reported token usage on the completed response
  // (additive; older consumers that ignore it are unaffected).
  usage?: GPTOAuthUsage;
  fullResponse?: GPTOAuthApiEvent;
}

export type GPTOAuthApiEvent =
  | GPTOAuthApiEventResponseDone
  | GPTOAuthApiEventResponseOutputDelta
  | GPTOAuthApiEventResponseReasoningDelta;

export interface GPTOAuthApiEventResponseDone {
  type: "response.done" | "response.completed";
  response: {
    output: GPTOAuthApiOutputItem[];
    usage?: GPTOAuthUsage;
    message?: {
      content: {
        parts: string[];
      };
    };
  };
}

export interface GPTOAuthApiEventResponseOutputDelta {
  type: "response.output_text.delta";
  delta: string;
}

export interface GPTOAuthApiEventResponseReasoningDelta {
  type: "response.reasoning_summary_text.delta";
  delta: string;
}

export type GPTOAuthApiOutputItem =
  | GPTOAuthApiOutputMessage
  | GPTOAuthApiOutputReasoning;

export interface GPTOAuthApiOutputMessage {
  type: "message";
  content: Array<{ type: "text" | "output_text"; text: string } | string>;
}

export interface GPTOAuthApiOutputReasoning {
  type: "reasoning";
  summary: Array<{ type: "text"; text: string }>;
}
