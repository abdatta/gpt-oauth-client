import { createServer, IncomingMessage, ServerResponse } from "http";
import { CALLBACK_PORT, REDIRECT_URI } from "./constants";
import { URL } from "url";

export interface CallbackResult {
  code?: string;
  state?: string;
  error?: string;
}

export function waitForCallback(
  expectedState: string,
): Promise<CallbackResult> {
  return new Promise((resolve) => {
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      if (!req.url) return;

      // We only care about requests to /auth/callback
      // But we might need to handle the root path if something redirects loosely
      // The REDIRECT_URI is http://localhost:1455/auth/callback

      const urlObj = new URL(req.url, `http://localhost:${CALLBACK_PORT}`);
      if (urlObj.pathname === "/auth/callback") {
        const code = urlObj.searchParams.get("code");
        const state = urlObj.searchParams.get("state");

        if (state !== expectedState) {
          res.writeHead(400);
          res.end("Invalid state parameter");
          server.close();
          resolve({ error: "Invalid state" });
          return;
        }

        if (code) {
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end(
            "<h1>Authentication Successful</h1><p>You can close this window and return to the application.</p><script>window.close()</script>",
          );
          server.close();
          resolve({ code, state });
        } else {
          res.writeHead(400);
          res.end("Missing code parameter");
          server.close();
          resolve({ error: "Missing code" });
        }
      }
    });

    server.listen(CALLBACK_PORT, () => {
      // console.log(`Listening for callback on port ${CALLBACK_PORT}`);
    });

    // Optional: timeout
    setTimeout(() => {
      server.close();
      resolve({ error: "Timeout" });
    }, 120000); // 2 minutes timeout
  });
}
