import express from "express";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
// Import from built package
import { CodexClient } from "codex-client";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const port = 3000;

// Middleware
app.use(express.json());
app.use(express.static(join(__dirname, "public")));

// Initialize Codex Client with persistence
const client = new CodexClient({
  storagePath: join(__dirname, ".session.json"),
});

// API Routes
app.get("/api/auth/status", (req, res) => {
  const session = client.getSession();
  res.json({
    authenticated: !!session,
    accountId: session?.accountId,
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

app.post("/api/chat", async (req, res) => {
  try {
    const { message, conversationId } = req.body;
    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    console.log(`Sending message: ${message.substring(0, 50)}...`);

    // Set headers for SSE
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    const stream = client.sendMessageStream(message, {
      conversationId,
    });

    console.log("Starting stream loop...");
    for await (const chunk of stream) {
      console.log("Yielding chunk:", JSON.stringify(chunk).substring(0, 50));
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }
    console.log("Stream loop finished.");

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
