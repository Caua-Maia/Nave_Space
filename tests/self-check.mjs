/**
 * Smoke tests de contrato (Node 18+). Não abre o browser.
 * Rode: node tests/self-check.mjs
 */
import { readFileSync } from "fs";
import { createHash } from "crypto";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;

function fail(msg) {
  console.error("FAIL:", msg);
  failed += 1;
}

function ok(msg) {
  console.log("ok:", msg);
}

function hexSha256(payload) {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function parseSaltFromIntegrityJs() {
  const src = readFileSync(join(root, "js", "integrity.js"), "utf8");
  const m = src.match(/const SALT = \[([\s\S]*?)\]\.join\("-\"\)/);
  if (!m) throw new Error("Não achei SALT em js/integrity.js");
  const inner = m[1];
  const parts = [...inner.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  if (parts.length < 4) throw new Error("SALT com partes insuficientes");
  return parts.join("-");
}

function integrityToken(mode, score, playSeconds, pilotId, salt) {
  const m = mode === "story" ? "story" : "survival";
  const sc = Math.max(0, score | 0);
  const sec = Math.max(0, playSeconds | 0);
  const pid = String(pilotId || "")
    .trim()
    .toLowerCase();
  if (!pid) return "";
  const payload = m + "|" + sc + "|" + sec + "|" + pid + "|" + salt;
  return hexSha256(payload);
}

function parseIntFromExtra(extra, re) {
  const m = String(extra || "").match(re);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Espelha js/cloud.js validateScorePush */
function validateScorePush(kind, entry) {
  const MAX_CLOUD_SCORE = 500000000;
  const scoreVal = Math.max(0, entry.score | 0);
  const extra = String(entry.extra || "").trim();
  if (scoreVal > MAX_CLOUD_SCORE) return { ok: false, reason: "cap" };
  if (kind === "survival") {
    const wave = parseIntFromExtra(extra, /onda\s*(\d+)/i);
    if (wave > 0) {
      const cap = Math.max(800000, wave * 12000000);
      if (scoreVal > cap) return { ok: false, reason: "plausible" };
    }
  }
  if (kind === "story") {
    const low = extra.toLowerCase();
    if (low.indexOf("fase") === 0) {
      const stage = parseIntFromExtra(extra, /fase\s*(\d+)/i);
      if (stage > 0) {
        const cap = Math.max(2000000, stage * 15000000);
        if (scoreVal > cap) return { ok: false, reason: "plausible" };
      }
    } else if (low === "campanha" && scoreVal > 400000000) {
      return { ok: false, reason: "plausible" };
    }
  }
  return { ok: true, reason: "ok" };
}

try {
  const salt = parseSaltFromIntegrityJs();
  const sql = readFileSync(join(root, "docs", "supabase", "supabase-score-integrity-fase1.sql"), "utf8");
  if (!sql.includes(salt)) {
    fail("Salt de integrity.js não aparece no SQL de integridade");
  } else {
    ok("Salt alinhado entre JS e SQL");
  }

  const pid = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
  const t1 = integrityToken("survival", 1200, 90, pid, salt);
  const t2 = integrityToken("survival", 1200, 90, pid, salt);
  if (t1.length !== 64 || t1 !== t2) fail("Token SHA-256 instável ou tamanho errado");
  else ok("Token determinístico (64 hex)");

  const bad = validateScorePush("survival", { score: 999999999, extra: "onda 5" });
  if (bad.ok) fail("Cap de plausibilidade survival deveria rejeitar score absurdo");
  else ok("validateScorePush rejeita survival implausível");

  const good = validateScorePush("survival", { score: 50000, extra: "onda 10" });
  if (!good.ok) fail("Score plausível deveria passar");
  else ok("validateScorePush aceita survival plausível");
} catch (err) {
  fail(err.message || String(err));
}

if (failed) {
  console.error("\n" + failed + " falha(s)");
  process.exit(1);
}
console.log("\nself-check: tudo certo");
