/**
 * Codex/GPT-5.2 OAuth Chat Implementation
 * Mimics the OpenAI Codex CLI authentication flow.
 */
import express from "express";
import axios from "axios";
import open from "open";
import crypto from "crypto";
import fs from "fs";

// --- CONFIGURATION ---
const CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
const AUTH_ENDPOINT = "https://auth.openai.com/oauth/authorize";
const TOKEN_ENDPOINT = "https://auth.openai.com/oauth/token";
const REDIRECT_URI = "http://localhost:1455/auth/callback";
const PORT = 1455;
const CODEX_API_URL = "https://chatgpt.com/backend-api/codex/responses";
const SESSION_FILE = ".session.json";

// Scopes required for the Codex flow (matched with reference implementation)
const SCOPE = "openid profile email offline_access";

// State management
let codeVerifier = "";
let session = {
  accessToken: null,
  refreshToken: null,
  accountId: null,
  expiresAt: 0,
};

const app = express();
app.use(express.json());
app.use(express.static("public"));

// --- PERSISTENCE ---
function loadSession() {
  try {
    if (fs.existsSync(SESSION_FILE)) {
      const data = fs.readFileSync(SESSION_FILE, "utf8");
      session = JSON.parse(data);
      console.log("✅ Loaded session from disk.");
    }
  } catch (e) {
    console.error("Failed to load session:", e);
  }
}

function saveSession() {
  try {
    fs.writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2));
    console.log("💾 Session saved to disk.");
  } catch (e) {
    console.error("Failed to save session:", e);
  }
}

// Load session on start
loadSession();

// --- PKCE HELPERS ---
function base64URLEncode(str) {
  return str
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest();
}

function generateCodeVerifier() {
  return base64URLEncode(crypto.randomBytes(32));
}

function generateCodeChallenge(verifier) {
  return base64URLEncode(sha256(verifier));
}

// --- UTIL ---
function decodeJwt(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payload = Buffer.from(parts[1], "base64").toString("utf-8");
    return JSON.parse(payload);
  } catch (e) {
    console.error("Failed to decode JWT:", e);
    return null;
  }
}

// --- SERVER ROUTES ---

// 1. Start Auth Flow
app.get("/auth/login", async (req, res) => {
  codeVerifier = generateCodeVerifier();
  const challenge = generateCodeChallenge(codeVerifier);
  const state = base64URLEncode(crypto.randomBytes(16));

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: SCOPE,
    state: state,
    // Codex/Moltbot specific parameters
    id_token_add_organizations: "true",
    codex_cli_simplified_flow: "true",
    originator: "codex_cli_rs",
  });

  const url = `${AUTH_ENDPOINT}?${params.toString()}`;
  console.log(`\n🔗 Opening browser to: ${url}`);
  await open(url);
  res.send("Redirecting to OpenAI...");
});

// 2. Handle Callback & Token Exchange
app.get("/auth/callback", async (req, res) => {
  const { code } = req.query;

  if (!code) return res.status(400).send("No code returned.");

  try {
    // Exchange Authorization Code for Tokens
    const tokenResponse = await axios.post(
      TOKEN_ENDPOINT,
      new URLSearchParams({
        grant_type: "authorization_code",
        client_id: CLIENT_ID,
        code_verifier: codeVerifier,
        code: code,
        redirect_uri: REDIRECT_URI,
      }),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      },
    );

    const { access_token, refresh_token, expires_in } = tokenResponse.data;

    // Extract ChatGPT Account ID from Access Token
    const decoded = decodeJwt(access_token);
    const accountId =
      decoded?.["https://api.openai.com/auth"]?.chatgpt_account_id;

    if (!accountId) {
      console.error("❌ Could not extract chatgpt-account-id from token");
      return res.status(500).send("Authentication failed: Missing Account ID.");
    }

    session.accessToken = access_token;
    session.refreshToken = refresh_token;
    session.accountId = accountId;
    session.expiresAt = Date.now() + expires_in * 1000;

    console.log("✅ OAuth Success.");
    console.log("🔑 Account ID:", accountId);

    // Save session
    saveSession();

    res.redirect("/");
  } catch (error) {
    console.error("Auth Error:", error.response?.data || error.message);
    res.status(500).send("Authentication failed. Check console.");
  }
});

// 3. Chat API Proxy (Talk to Codex/GPT-5.2)
app.post("/api/chat", async (req, res) => {
  if (!session.accessToken)
    return res.status(401).json({ error: "Not authenticated" });

  // Transform messages to Codex input format
  // Original messages: [{ role: 'user', content: '...' }]
  // Codex input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: '...' }] }]
  // Correction: Assistant messages use 'output_text' content type.

  const instructions = "You are a helpful assistant running via the Codex CLI.";

  const input = req.body.messages.map((msg) => {
    const isAssistant = msg.role === "assistant";
    return {
      type: "message",
      role: isAssistant ? "assistant" : "user",
      content: [
        {
          type: isAssistant ? "output_text" : "input_text",
          text: msg.content,
        },
      ],
    };
  });

  const requestBody = {
    model: "gpt-5.2", // Normalized
    store: false, // REQUIRED
    stream: true, // REQUIRED
    instructions: instructions,
    input: input,
    include: ["reasoning.encrypted_content"],
    text: { verbosity: "medium" },
    reasoning: { effort: "medium", summary: "auto" },
  };

  try {
    const response = await axios.post(CODEX_API_URL, requestBody, {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": "application/json",
        "chatgpt-account-id": session.accountId,
        "OpenAI-Beta": "responses=experimental",
        originator: "codex_cli_rs",
        accept: "text/event-stream",
      },
      responseType: "stream",
    });

    // Handle SSE stream and convert to JSON for the frontend
    let fullBuffer = "";

    response.data.on("data", (chunk) => {
      fullBuffer += chunk.toString();
    });

    response.data.on("end", () => {
      const lines = fullBuffer.split("\n");
      let finalResponse = null;

      for (const line of lines) {
        if (line.startsWith("data: ")) {
          const dataStr = line.slice(6);
          if (dataStr === "[DONE]") continue;
          try {
            const event = JSON.parse(dataStr);
            // Look for response.done event with final data
            if (
              event.type === "response.done" ||
              event.type === "response.completed"
            ) {
              finalResponse = event.response;
              break;
            }
          } catch (e) {
            // ignore
          }
        }
      }

      if (finalResponse) {
        let content = "";
        let reasoning = "";

        // Parse format based on user provided example:
        // output: [{ type: 'reasoning', summary: [{ text: ... }] }, { type: 'message', content: [{ text: ... }] }]
        if (Array.isArray(finalResponse.output)) {
          for (const item of finalResponse.output) {
            if (item.type === "reasoning") {
              if (item.summary && item.summary[0] && item.summary[0].text) {
                reasoning = item.summary[0].text;
              }
            } else if (item.type === "message") {
              if (item.content && item.content[0]) {
                if (item.content[0].text) {
                  content = item.content[0].text;
                } else if (typeof item.content[0] === "string") {
                  content = item.content[0];
                }
              }
            }
          }
        }

        // Fallback or explicit check if structure works differently
        if (!content && finalResponse.message) {
          // Fallback to previous logic just in case
          if (finalResponse.message.content?.parts?.[0]) {
            content = finalResponse.message.content.parts[0];
            if (content.text) content = content.text;
          }
        }

        res.json({
          choices: [
            {
              message: {
                role: "assistant",
                content: content || JSON.stringify(finalResponse),
                reasoning: reasoning,
              },
            },
          ],
        });
      } else {
        console.error("No final response found in stream");
        res.status(500).json({ error: "No final response found in stream" });
      }
    });
  } catch (error) {
    console.error("API Error:", error.response?.data || error.message);
    if (error.response?.data && error.response.data.pipe) {
      error.response.data.pipe(process.stderr);
    }
    res.status(500).json({ error: "Chat request failed" });
  }
});

// 4. Serve Barebones UI
app.get("/", (req, res) => {
  if (!session.accessToken) {
    return res.send(`
            <h1>Codex Chat Login</h1>
            <a href="/auth/login"><button style="padding:10px 20px; font-size:16px;">Login with OpenAI</button></a>
        `);
  }

  // Display account info if verified
  const accountInfo = session.accountId
    ? `<p style="color:green">Connected Account: ${session.accountId}</p>`
    : "";

  res.send(`
        <html>
        <head><title>Barebones GPT-5.2</title></head>
        <body style="font-family: sans-serif; max-width: 800px; margin: 0 auto; padding: 20px;">
            <h1>GPT-5.2 Chat (Authenticated)</h1>
            ${accountInfo}
            <div id="chat-box" style="border: 1px solid #ccc; height: 400px; overflow-y: scroll; padding: 10px; margin-bottom: 10px;"></div>
            <div style="display: flex; gap: 10px;">
                <input type="text" id="user-input" style="flex-grow: 1; padding: 10px;" placeholder="Type a message..." />
                <button onclick="sendMessage()" style="padding: 10px 20px;">Send</button>
            </div>
            <script>
                const chatBox = document.getElementById('chat-box');
                const userInput = document.getElementById('user-input');
                const history = [];

                document.getElementById('user-input').addEventListener('keypress', function (e) {
                    if (e.key === 'Enter') {
                        sendMessage();
                    }
                });

                async function sendMessage() {
                    const text = userInput.value;
                    if(!text) return;
                    
                    addMessage('User', text);
                    userInput.value = '';
                    history.push({ role: 'user', content: text });

                    try {
                        const res = await fetch('/api/chat', {
                            method: 'POST',
                            headers: {'Content-Type': 'application/json'},
                            body: JSON.stringify({ messages: history })
                        });
                        const data = await res.json();
                        if (data.error) {
                            addMessage('Error', JSON.stringify(data.error));
                            return;
                        }

                        const reply = data.choices?.[0]?.message?.content || JSON.stringify(data);
                        const reasoning = data.choices?.[0]?.message?.reasoning;

                        if (reasoning) {
                            addMessage('Reasoning', reasoning, 'gray');
                        }
                        
                        addMessage('GPT', reply);
                        history.push({ role: 'assistant', content: reply });
                    } catch (e) {
                        addMessage('Error', 'Failed to fetch response: ' + e.message);
                        console.error(e);
                    }
                }

                function addMessage(role, text, color) {
                    const div = document.createElement('div');
                    div.style.marginBottom = '10px';
                    if (color) div.style.color = color;
                    // Render newlines as line breaks
                    const formattedText = text.replace(/\\n/g, '<br>');
                    div.innerHTML = '<strong>' + role + ':</strong> ' + formattedText;
                    chatBox.appendChild(div);
                    chatBox.scrollTop = chatBox.scrollHeight;
                }
            </script>
        </body>
        </html>
    `);
});

// Start
app.listen(PORT, () => {
  console.log(`\n🚀 Server running at http://localhost:${PORT}`);
  console.log(`👉 Go to http://localhost:${PORT} to start.`);
});
