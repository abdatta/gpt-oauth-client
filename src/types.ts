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

// API Response Types
export interface GPTOAuthResponse {
  content: string;
  reasoning?: string;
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
