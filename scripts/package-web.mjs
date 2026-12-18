// A lista de pré-cache também delimita o que sai do repositório.
import { mkdirSync, readFileSync, readdirSync, existsSync, lstatSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const mobile = process.argv[2] === "--mobile";
const preview = process.argv[2] === "--preview";
if (process.argv.length > 3 || (process.argv[2] && !mobile && !preview)) throw Error("Use --mobile, --preview ou nenhum argumento");
const dest = join(root, mobile ? "mobile/www" : preview ? "_preview" : "_site");
const sw = readFileSync(join(root, "sw.js"), "utf8");
const manifest = sw.match(/const FILES = \[([\s\S]*?)\];/);
if (!manifest) throw Error("Lista de pré-cache ausente");
const files = new Set(["sw.js", ".nojekyll"]);
for (const name of JSON.parse("[" + manifest[1].replace(/,\s*$/, "") + "]")) {
  if (name === "") continue;
  if (!/^(index\.html|feedback\.html|manifest\.json|css\/style\.css|icons\/[\w-]+\.png|js\/(?:[\w-]+\/)*[\w-]+\.js)$/.test(name)) {
    throw Error("Recurso fora do pacote público " + name);
  }
  files.add(name);
}
if (mobile) {
  // O workspace do Capacitor também mantém os módulos opcionais do projeto.
  for (const name of ["story/story.js", "online/net.js", "online/game-link.js", "README.md"]) files.add("js/modes/" + name);
}
const defaults = "js/dev/dev-lab-defaults.js";
for (const name of ["index.html", "feedback.html", "manifest.json", defaults, "js/main.js"]) {
  if (!files.has(name)) throw Error("Pré-cache incompleto, falta " + name);
}

// Recusa sobras em vez de removê-las ou de publicar arquivos locais por engano.
function verifyDirectory(path = "") {
  const dir = join(dest, path);
  if (!existsSync(dir)) return;
  if (lstatSync(dir).isSymbolicLink()) throw Error("Destino redirecionado " + dir);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = path + entry.name;
    if (entry.isDirectory()) verifyDirectory(name + "/");
    else if (!entry.isFile() || !files.has(name)) throw Error("Arquivo inesperado no destino " + name);
  }
}
verifyDirectory();
for (const file of files) {
  const target = join(dest, file);
  let content = readFileSync(join(root, file));
  if (preview && file === "js/cloud.js") {
    // A prévia usa o caminho offline já existente, inclusive na autenticação.
    content = content.toString()
      .replace(/^  const URL = "[^"]+";$/m, '  const URL = "";')
      .replace(/^  const KEY = "[^"]+";$/m, '  const KEY = "PENDING";');
    if (!content.includes('const URL = "";') || !content.includes('const KEY = "PENDING";') ||
        /\.supabase\.co|eyJ[a-zA-Z0-9_-]{20}/.test(content)) throw Error("Confira o perfil de prévia");
  }
  if (file === defaults) {
    content = content.toString().replace(/^window\.__DEV_LAB__ = \{ enabled: true \};$/m, "window.__DEV_LAB__ = { enabled: false };");
    if (!/^window\.__DEV_LAB__ = \{ enabled: false \};$/m.test(content)) throw Error("Verifique a configuração da Área DEV");
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}
console.log(files.size, "arquivos preparados em", dest);
