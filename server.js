// Serves public/ and answers /api/check?url=… No dependencies.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { check } from "./youtube.js";

const PORT = Number(process.env.PORT) || 8095;
const FILES = {
  "/": ["index.html", "text/html"],
  "/style.css": ["style.css", "text/css"],
  "/app.js": ["app.js", "text/javascript"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
};

const server = createServer(async (req, res) => {
  const send = (code, type, body, headers = {}) => {
    res.writeHead(code, {
      "Content-Type": `${type}; charset=utf-8`,
      "Cache-Control": "no-cache",
      // YouTube's player refuses to run if it can't see which site it's on.
      "Referrer-Policy": "strict-origin-when-cross-origin",
      ...headers,
    });
    res.end(body);
  };
  try {
    // One address only: the saved list belongs to the address it was made on.
    if (req.headers.host !== `localhost:${PORT}`) {
      return send(302, "text/plain", "", { Location: `http://localhost:${PORT}/` });
    }
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (url.pathname === "/api/check") {
      return send(200, "application/json", JSON.stringify(await check(url.searchParams.get("url"))));
    }
    const file = FILES[url.pathname];
    if (!file) return send(404, "text/plain", "Not found");
    send(200, file[1], await readFile(new URL(`public/${file[0]}`, import.meta.url)));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(500, "text/plain", "Server error");
  }
});

server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE"
    ? `Port ${PORT} is taken. Canales may already be running at http://localhost:${PORT}, or pick another: PORT=8096 npm start`
    : e.message);
  process.exit(1);
});
server.listen(PORT, "127.0.0.1", () => console.log(`Canales: http://localhost:${PORT}`));
