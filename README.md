# GPT OAuth Client Library

A TypeScript client for interacting with the GPT APIs using OAuth (ChatGPT Plus/Pro).

> ⚠️ **Strictly for Personal Local Development Only**
>
> This library is intended solely for personal tools and local development. It relies on your personal ChatGPT session credentials. Internally, this library utilizes the **Codex** APIs to manage authentication and messaging.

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
    "gpt-oauth-client": "file:../lib"
  }
}
```

## Usage

### Initialization

```typescript
import { GPTOAuthClient } from "gpt-oauth-client";

// Initialize with a path to store the session
const client = new GPTOAuthClient({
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
  model: "gpt-5.6-terra", // Optional; omit to use the account's latest model
  instructions: "You are a helpful assistant.",
});
```

## API Reference

### `GPTOAuthClient`

#### `constructor(options: GPTOAuthClientOptions)`

- `options.storagePath`: Path to a JSON file where session data will be persisted.
- `options.initialSession`: Optional session object to start with.

#### `async connect(): Promise<GPTOAuthSession>`

Initiates the login flow. If a valid session is loaded from storage, it returns immediately. If the token is expired, it attempts to refresh it. If no session exists, it opens the system browser for authentication.

#### `async listModels(forceRefresh?: boolean): Promise<GPTOAuthModel[]>`

Returns the models currently supported by the connected ChatGPT account in the API's preferred order.

#### `async getDefaultModel(forceRefresh?: boolean): Promise<string>`

Returns the account's current preferred model. `sendMessage` and `sendMessageStream` use this automatically when no model is specified.

#### `async sendMessage(promptOrHistory: string | ConversationHistory, options?: SendMessageOptions): Promise<GPTOAuthResponse>`

Sends a message and awaits the full response. Accepts either a string prompt or a full conversation history array.

#### `async *sendMessageStream(promptOrHistory: string | ConversationHistory, options?: SendMessageOptions): AsyncGenerator<GPTOAuthResponse>`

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

#### `GPTOAuthResponse`

```typescript
interface GPTOAuthResponse {
  content: string; // The actual response text
  reasoning?: string; // The "thought process" content (if available)
  fullResponse?: GPTOAuthApiEvent; // Raw response object
}
```

## License

ISC
