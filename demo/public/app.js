const authStatus = document.getElementById("auth-status");
const loginBtn = document.getElementById("login-btn");
const messagesDiv = document.getElementById("messages");
const messageInput = document.getElementById("message-input");
const sendBtn = document.getElementById("send-btn");
const modelSelect = document.getElementById("model-select");

let chatHistory = [];
let isAuthenticated = false;
let hasModels = false;
// conversationId logic removed as we are stateless

// Check auth status on load
checkAuthStatus();

loginBtn.addEventListener("click", async () => {
  loginBtn.disabled = true;
  loginBtn.textContent = "Connecting...";
  try {
    const res = await fetch("/api/auth/login", { method: "POST" });
    const data = await res.json();
    if (data.success) {
      checkAuthStatus();
    } else {
      alert("Login failed: " + (data.error || "Unknown error"));
      loginBtn.disabled = false;
      loginBtn.textContent = "Connect to GPT OAuth";
    }
  } catch (e) {
    console.error(e);
    alert("Login failed");
    loginBtn.disabled = false;
    loginBtn.textContent = "Connect to GPT OAuth";
  }
});

sendBtn.addEventListener("click", sendMessage);
messageInput.addEventListener("keypress", (e) => {
  if (e.key === "Enter") sendMessage();
});

const statusDot = document.getElementById("status-dot");

async function checkAuthStatus() {
  try {
    const res = await fetch("/api/auth/status");
    const data = await res.json();
    isAuthenticated = data.authenticated;

    if (isAuthenticated) {
      statusDot.className = "status-dot connected";
      authStatus.textContent = "Connected";

      const systemMsg = messagesDiv.querySelector(".message.system");
      if (systemMsg) {
        systemMsg.textContent = "Connected! You can start chatting now.";
      }

      location.hash = ""; // Clear any auth fragments if present
      loginBtn.classList.add("hidden");
      try {
        await loadModels();
        messageInput.disabled = false;
        sendBtn.disabled = false;
      } catch (error) {
        console.error("Failed to load models", error);
        hasModels = false;
        modelSelect.innerHTML = "<option>Models unavailable</option>";
        modelSelect.disabled = true;
        messageInput.disabled = true;
        sendBtn.disabled = true;
        if (systemMsg) systemMsg.textContent = error.message;
      }
    } else {
      hasModels = false;
      statusDot.className = "status-dot disconnected";
      authStatus.textContent = "Not connected";

      loginBtn.classList.remove("hidden");
      loginBtn.textContent = "Connect"; // Simpler text
      messageInput.disabled = true;
      sendBtn.disabled = true;
      modelSelect.disabled = true;
    }
  } catch (e) {
    console.error("Failed to check auth status", e);
    isAuthenticated = false;
    hasModels = false;
    statusDot.className = "status-dot disconnected";
    authStatus.textContent = "Error";
    messageInput.disabled = true;
    sendBtn.disabled = true;
  }
}

async function loadModels() {
  const currentModel = modelSelect.value;
  const res = await fetch("/api/models");
  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || `Unable to load models (${res.status})`);
  }
  if (!Array.isArray(data.models) || data.models.length === 0) {
    throw new Error("No supported models are available for this account.");
  }

  modelSelect.replaceChildren(
    ...data.models.map((model) => {
      const option = document.createElement("option");
      option.value = model.slug;
      option.textContent = model.displayName;
      if (model.description) option.title = model.description;
      return option;
    }),
  );

  const stillAvailable = data.models.some(
    (model) => model.slug === currentModel,
  );
  modelSelect.value = stillAvailable ? currentModel : data.defaultModel;
  modelSelect.disabled = false;
  hasModels = true;
}

async function sendMessage() {
  const text = messageInput.value.trim();
  if (!text) return;

  addMessage(text, "user");
  messageInput.value = "";
  messageInput.disabled = true;
  sendBtn.disabled = true;

  // Add to history
  chatHistory.push({
    role: "user",
    content: [{ type: "input_text", text: text }],
  });

  // Create placeholder messages
  const reasoningDiv = addMessage("Thinking...", "reasoning", true);
  reasoningDiv.style.display = "none"; // hidden initially

  // Add assistant message with typing indicator
  const assistantDiv = addMessage("", "assistant", true);
  assistantDiv.innerHTML = `
    <div class="typing-indicator">
      <div class="dot"></div>
      <div class="dot"></div>
      <div class="dot"></div>
    </div>`;

  let assistantContent = "";

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        history: chatHistory,
        model: modelSelect.value,
      }),
    });

    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      try {
        const data = await res.json();
        if (data.error) message = data.error;
      } catch {
        // Keep the status-based fallback when the response is not JSON.
      }
      throw new Error(message);
    }

    if (!res.body) throw new Error("The server returned an empty response.");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let isFirstContent = true;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.startsWith("data: ")) {
          const dataStr = line.slice(6);
          if (dataStr === "[DONE]") break;

          let data;
          try {
            data = JSON.parse(dataStr);
          } catch {
            // Ignore malformed/incomplete SSE records, not server errors.
            continue;
          }

          if (data.error) throw new Error(data.error);

          if (data.reasoning) {
            reasoningDiv.style.display = "block";
            reasoningDiv.innerHTML = marked.parse(
              "Thinking:\n" + data.reasoning,
            );
          }
          if (data.content) {
            if (isFirstContent) {
              assistantDiv.innerHTML = ""; // Clear typing indicator
              isFirstContent = false;
            }
            assistantDiv.innerHTML = marked.parse(data.content);
            // The server sends cumulative content for each stream update.
            assistantContent = data.content;
          }
          messagesDiv.scrollTop = messagesDiv.scrollHeight;
        }
      }
    }

    if (!assistantContent) {
      throw new Error("The response stream ended without a message.");
    }

    // Append full assistant message to history
    chatHistory.push({
      role: "assistant",
      content: [{ type: "output_text", text: assistantContent }],
    });

    if (reasoningDiv.style.display === "none") reasoningDiv.remove();
  } catch (e) {
    reasoningDiv.remove();
    assistantDiv.className = "message system error";
    assistantDiv.textContent = "Error sending message: " + e.message;
    await checkAuthStatus();
  } finally {
    const canChat = isAuthenticated && hasModels;
    messageInput.disabled = !canChat;
    sendBtn.disabled = !canChat;
    modelSelect.disabled = !canChat;
    if (canChat) messageInput.focus();
  }
}

function addMessage(text, role, returnElement = false) {
  const div = document.createElement("div");
  div.className = `message ${role}`;
  // Use marked to parse markdown for assistant messages, or if text contains markdown-like characters
  // For safety/simplicity in this demo, we'll parse everything but user input should ideally be sanitized if we were doing this more broadly.
  // However, usually user input is just text. Let's strictly parse assistant messages as markdown,
  // and maybe user messages too but we must be careful about XSS.
  // For this demo, we trust the local user and the LLM.

  // Note: marked() returns a promise in async mode, but synchronous by default if not configured otherwise?
  // marked.parse() is synchronous by default in recent versions.

  if (role === "assistant" || role === "system" || role === "reasoning") {
    div.innerHTML = marked.parse(text);
  } else {
    div.textContent = text;
  }

  messagesDiv.appendChild(div);
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
  if (returnElement) return div;
}
