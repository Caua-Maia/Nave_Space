// Prévia local sem tráfego do jogo para o Supabase. Usa somente Node.
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const root = new URL("../_preview/", import.meta.url);
const pack = fileURLToPath(new URL("./package-web.mjs", import.meta.url));
execFileSync(process.execPath, [pack, "--preview"], { stdio: "inherit" });

const types = { html: "text/html", js: "text/javascript", css: "text/css", png: "image/png", json: "application/json" };
const server = createServer(async (request, response) => {
  if (!["GET", "HEAD"].includes(request.method)) {
    response.writeHead(405).end();
    return;
  }
  const path = request.url.split("?")[0];
  const file = path === "/" ? "index.html" : path.slice(1);
  if (!/^(index\.html|feedback\.html|manifest\.json|sw\.js|(?:js|css|icons)\/[\w/-]+\.(js|css|png))$/.test(file)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const content = await readFile(new URL(file, root));
    response.writeHead(200, {
      "Content-Type": types[file.split(".").at(-1)],
      "Cache-Control": "no-cache",
      "Content-Security-Policy": "connect-src 'self'",
    });
    response.end(content);
  } catch {
    response.writeHead(404).end();
  }
});
server.on("error", error => {
  console.error(error.code === "EADDRINUSE" ? "Porta 8081 ocupada. Confira se a prévia já está aberta." : error.message);
  process.exitCode = 1;
});
server.listen(8081, "127.0.0.1", () => console.log("Space Survivor · http://127.0.0.1:8081/ · Ctrl+C para encerrar"));
