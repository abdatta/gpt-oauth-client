# Codex Client Library

A TypeScript client for interacting with the OpenAI Codex (ChatGPT Plus/Pro) API via a local authenticated session.

## Features

- **OAuth 2.0 Authentication**: seamless login flow with PKCE support.
- **Session Management**: Automatically saves and loads sessions, handles token refreshing.
- **Messaging**: Send messages with support for streaming and reasoning content.
- **TypeScript**: Fully typed for better development experience.

## Installation

This library is designed to be used as a local dependency or part of a monorepo.

```json
// package.json
{
  "dependencies": {
    "codex-client": "file:../lib"
  }
}
```

## Usage

### Initialization

```typescript
import { CodexClient } from "codex-client";

// Initialize with a path to store the session
const client = new CodexClient({
  storagePath: "./.session.json",
});
```

### Authentication

The `connect()` method handles the entire OAuth flow. It will open a browser window for the user to log in if no valid session exists.

```typescript
try {
  const session = await client.connect();
  console.log("Connected as account:", session.accountId);
} catch (error) {
  console.error("Authentication failed:", error);
}
```

### Sending Messages

#### Non-Streaming

```typescript
// Single prompt
const response = await client.sendMessage("Write a Hello World in Python");

// OR with full conversation history (for stateless servers or client-side history)
const history = [
  {
    type: "message",
    role: "user",
    content: [{ type: "input_text", text: "My name is Ro" }],
  },
  {
    type: "message",
    role: "assistant",
    content: [{ type: "output_text", text: "Hello Ro!" }],
  },
  {
    type: "message",
    role: "user",
    content: [{ type: "input_text", text: "What is my name?" }],
  },
];

const response = await client.sendMessage(history);

console.log("Content:", response.content);
if (response.reasoning) {
  console.log("Reasoning:", response.reasoning);
}
```

#### Streaming

```typescript
const stream = client.sendMessageStream("Explain quantum computing");
// OR
const stream = client.sendMessageStream(history);

for await (const chunk of stream) {
  // Clear console or update UI incrementally
  process.stdout.write("\x1Bc");
  console.log(chunk.content);
}
```

### Options

You can customize the model and instructions when sending a message:

```typescript
await client.sendMessage("Optimize this code", {
  model: "gpt-5.2", // Default
  instructions: "You are a helpful assistant.",
});
```

## API Reference

### `CodexClient`

#### `constructor(options: CodexClientOptions)`

- `options.storagePath`: Path to a JSON file where session data will be persisted.
- `options.initialSession`: Optional session object to start with.

#### `async connect(): Promise<CodexSession>`

Initiates the login flow. If a valid session is loaded from storage, it returns immediately. If the token is expired, it attempts to refresh it. If no session exists, it opens the system browser for authentication.

#### `async sendMessage(promptOrHistory: string | ConversationHistory, options?: SendMessageOptions): Promise<CodexResponse>`

Sends a message and awaits the full response. Accepts either a string prompt or a full conversation history array.

#### `async *sendMessageStream(promptOrHistory: string | ConversationHistory, options?: SendMessageOptions): AsyncGenerator<CodexResponse>`

Sends a message and yields partial results as they stream in from the API. Accepts either a string prompt or a full conversation history array.

### Types

#### `ConversationHistory` & `InputMessage`

```typescript
type ConversationHistory = InputMessage[];

interface InputMessage {
  type: "message";
  role: "user" | "assistant" | "system";
  content: MessageContent[];
}

type MessageContent = InputTextContent | OutputTextContent;

interface InputTextContent {
  type: "input_text";
  text: string;
}

interface OutputTextContent {
  type: "output_text";
  text: string;
}
```

#### `CodexResponse`

```typescript
interface CodexResponse {
  content: string; // The actual response text
  reasoning?: string; // The "thought process" content (if available)
  fullResponse?: CodexApiEvent; // Raw response object
}
```

## License

ISC
