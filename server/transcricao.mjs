/**
 * Transcricao dos audios recebidos no WhatsApp (mesma metodologia do ZapFlow):
 * Groq ou OpenAI no endpoint /audio/transcriptions (Whisper), sempre em portugues.
 *
 * - A chave fica cifrada em clinic_ai.config_enc, junto das chaves dos provedores de IA.
 * - A chave nunca volta para a tela: a interface so sabe se esta "configurada".
 * - PULSO_STT_URL troca o endereco do provedor (usado nos testes automatizados).
 */
import { decryptJson, encryptJson } from "./secrets.mjs";

export const STT_PROVIDERS = {
  groq: { label: "Groq (Whisper)", url: "https://api.groq.com/openai/v1/audio/transcriptions", model: "whisper-large-v3-turbo" },
  openai: { label: "OpenAI (Whisper)", url: "https://api.openai.com/v1/audio/transcriptions", model: "gpt-4o-mini-transcribe" },
};

function getRow(db, clinicId) {
  let row = db.prepare("SELECT * FROM clinic_ai WHERE clinic_id = ?").get(clinicId);
  if (!row) {
    db.prepare("INSERT OR IGNORE INTO clinic_ai (clinic_id, updated_at) VALUES (?, ?)").run(clinicId, new Date().toISOString());
    row = db.prepare("SELECT * FROM clinic_ai WHERE clinic_id = ?").get(clinicId);
  }
  return row;
}

/** Configuracao interna (com a chave) - uso apenas no servidor. */
export function getTranscricaoConfig(db, clinicId) {
  const cfg = decryptJson(getRow(db, clinicId).config_enc, {});
  const t = cfg.transcricao && typeof cfg.transcricao === "object" ? cfg.transcricao : {};
  return {
    provider: STT_PROVIDERS[t.provider] ? String(t.provider) : "",
    chave: String(t.chave || ""),
    modelo: String(t.modelo || ""),
  };
}

/** O que a tela pode ver: nunca a chave. */
export function getPublicTranscricaoConfig(db, clinicId) {
  const c = getTranscricaoConfig(db, clinicId);
  return {
    provider: c.provider,
    modelo: c.modelo,
    configurada: Boolean(c.provider && c.chave),
    providers: Object.entries(STT_PROVIDERS).map(([id, p]) => ({ id, label: p.label, model: p.model })),
  };
}

/** Salva provedor/modelo/chave. Chave vazia mantem a anterior; troque de provedor para exigir outra. */
export function saveTranscricaoConfig(db, clinicId, input = {}) {
  const row = getRow(db, clinicId);
  const cfg = decryptJson(row.config_enc, {});
  const atual = cfg.transcricao && typeof cfg.transcricao === "object" ? cfg.transcricao : {};
  const pedido = String(input.provider ?? atual.provider ?? "").trim();
  if (pedido && !STT_PROVIDERS[pedido]) {
    throw Object.assign(new Error("Provedor de transcricao invalido."), { status: 400, code: "INVALID_PROVIDER" });
  }
  const trocou = pedido !== String(atual.provider || "");
  const chave = String(input.chave ?? "").trim() || (trocou ? "" : String(atual.chave || ""));
  cfg.transcricao = {
    provider: pedido,
    chave,
    modelo: String(input.modelo ?? "").trim().slice(0, 80) || String(atual.modelo || ""),
  };
  db.prepare("UPDATE clinic_ai SET config_enc = ?, updated_at = ? WHERE clinic_id = ?").run(
    encryptJson(cfg),
    new Date().toISOString(),
    clinicId,
  );
  return getPublicTranscricaoConfig(db, clinicId);
}

/**
 * Audio (ogg/opus do WhatsApp) -> texto em portugues. Devolve null quando nao ha provedor
 * configurado, e lanca erro quando o provedor responde mal (quem chama decide o fallback).
 */
export async function transcreverAudio(db, clinicId, buffer, mimetype = "audio/ogg", { fetchImpl = fetch } = {}) {
  const cfg = getTranscricaoConfig(db, clinicId);
  if (!cfg.provider || !cfg.chave || !buffer?.length) return null;
  const p = STT_PROVIDERS[cfg.provider];
  const url = String(process.env.PULSO_STT_URL || p.url).trim();
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: String(mimetype || "audio/ogg").split(";")[0] }), "audio.ogg");
  form.append("model", cfg.modelo || p.model);
  form.append("language", "pt");
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.chave}` },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Transcricao (${cfg.provider}) respondeu ${res.status}`);
  const json = await res.json();
  return String(json.text || "").trim() || null;
}
