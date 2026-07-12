const test = require("node:test");
const assert = require("node:assert/strict");
const { GPTOAuthClient } = require("../dist");

function session(expiresAt) {
  return {
    accessToken: "access-token",
    refreshToken: "refresh-token",
    accountId: "account-id",
    expiresAt,
  };
}

test("isAuthenticated is false without a session", () => {
  assert.equal(new GPTOAuthClient().isAuthenticated(), false);
});

test("isAuthenticated is true for a current access token", () => {
  const client = new GPTOAuthClient(session(Date.now() + 60_000));
  assert.equal(client.isAuthenticated(), true);
});

test("isAuthenticated is false for a persisted expired token", () => {
  const client = new GPTOAuthClient(session(Date.now() - 60_000));
  assert.equal(client.isAuthenticated(), false);
});

test("sendMessage discovers the preferred model and reads text deltas", async () => {
  const originalFetch = global.fetch;
  let requestBody;

  global.fetch = async (url, init = {}) => {
    if (String(url).includes("/codex/models")) {
      return Response.json({
        models: [
          {
            slug: "hidden-model",
            display_name: "Hidden",
            visibility: "hide",
            supported_in_api: true,
            priority: 0,
          },
          {
            slug: "gpt-9.0",
            display_name: "GPT-9.0",
            visibility: "list",
            supported_in_api: true,
            priority: 2,
          },
          {
            slug: "gpt-9.1",
            display_name: "GPT-9.1",
            visibility: "list",
            supported_in_api: true,
            priority: 1,
          },
        ],
      });
    }

    requestBody = JSON.parse(init.body);
    return new Response(
      'data: {"type":"response.created","response":{"error":null}}\n\n' +
        'data: {"type":"response.output_text.delta","delta":"OK"}\n\n' +
        "data: [DONE]\n\n",
      { status: 200, headers: { "Content-Type": "text/event-stream" } },
    );
  };

  try {
    const client = new GPTOAuthClient(session(Date.now() + 60_000));
    const response = await client.sendMessage("test");

    assert.equal(requestBody.model, "gpt-9.1");
    assert.equal(response.content, "OK");
    // Backwards compatible: no usage in the stream leaves it undefined.
    assert.equal(response.usage, undefined);
  } finally {
    global.fetch = originalFetch;
  }
});

test("sendMessage surfaces token usage from the completed event", async () => {
  const originalFetch = global.fetch;

  global.fetch = async (url, init = {}) => {
    if (String(url).includes("/codex/models")) {
      return Response.json({
        models: [{ slug: "gpt-9.1", display_name: "GPT-9.1", visibility: "list", supported_in_api: true, priority: 1 }],
      });
    }
    return new Response(
      'data: {"type":"response.output_text.delta","delta":"Hi"}\n\n' +
        'data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"Hi"}]}],"usage":{"input_tokens":123,"output_tokens":45,"total_tokens":168}}}\n\n' +
        "data: [DONE]\n\n",
      { status: 200, headers: { "Content-Type": "text/event-stream" } },
    );
  };

  try {
    const client = new GPTOAuthClient(session(Date.now() + 60_000));
    const response = await client.sendMessage("test");

    assert.equal(response.content, "Hi");
    assert.equal(response.usage.input_tokens, 123);
    assert.equal(response.usage.output_tokens, 45);
    assert.equal(response.usage.total_tokens, 168);
  } finally {
    global.fetch = originalFetch;
  }
});
