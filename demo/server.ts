import express from "express";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
// Import from built package
import {
  GPTOAuthClient,
  ConversationHistory,
  InputMessage,
} from "gpt-oauth-client";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const port = process.env.PORT || 3337;

// Middleware
app.use(express.json());
app.use(express.static(join(__dirname, "public")));

// Initialize GPT OAuth Client with persistence
const client = new GPTOAuthClient({
  storagePath: join(__dirname, ".session.json"),
});

// API Routes
app.get("/api/auth/status", (req, res) => {
  const session = client.getSession();
  const authenticated = client.isAuthenticated();
  res.json({
    authenticated,
    accountId: authenticated ? session?.accountId : undefined,
  });
});

app.post("/api/auth/login", async (req, res) => {
  try {
    console.log("Starting authentication flow...");
    const session = await client.connect();
    res.json({ success: true, accountId: session.accountId });
  } catch (error: any) {
    console.error("Auth error:", error);
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/models", async (req, res) => {
  try {
    if (!client.isAuthenticated()) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const models = await client.listModels();
    res.json({ models, defaultModel: models[0].slug });
  } catch (error: any) {
    console.error("Models error:", error);
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!client.isAuthenticated()) {
      return res.status(401).json({
        error: "Your session has expired. Please reconnect to continue.",
      });
    }

    const { history, model } = req.body;
    if (!history || !Array.isArray(history)) {
      return res.status(400).json({ error: "History array is required" });
    }

    // Refresh the account allowlist before each chat. If a previously selected
    // model was retired, transparently move to the new preferred model.
    const models = await client.listModels(true);
    const selectedModel = models.some((item) => item.slug === model)
      ? model
      : models[0].slug;

    console.log(`Sending message with history length: ${history.length}`);

    // Set headers for SSE
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    // Send headers immediately to establish connection
    res.flushHeaders();

    // Pass the FULL history received from client directly to the client
    // The server is now stateless regarding conversation context.
    const stream = client.sendMessageStream(history, { model: selectedModel });

    console.log("Starting stream loop...");

    for await (const chunk of stream) {
      // console.log("Yielding chunk:", JSON.stringify(chunk).substring(0, 50));
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }
    console.log("Stream loop finished.");

    // We no longer append to server-side history or send back conversationId

    res.write("data: [DONE]\n\n");
    res.end();
  } catch (error: any) {
    console.error("Chat error:", error);
    if (!res.headersSent) {
      res.status(500).json({ error: error.message });
    } else {
      res.write(`data: ${JSON.stringify({ error: error.message })}\n\n`);
      res.end();
    }
  }
});

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
