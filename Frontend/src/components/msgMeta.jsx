import { useState } from "react";

// --- Internal Styles (No CSS file needed) ---
const styles = {
  wrap: { marginTop: 4, fontFamily: "sans-serif" },
  metaLine: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, fontSize: 12, color: "#6b7280" },
  time: { marginLeft: "auto", color: "#9ca3af" },
  chip: { padding: "1px 7px", borderRadius: 5, fontSize: 11, fontWeight: 500 },
  aiChip: { background: "rgba(59,130,246,.1)", color: "#2563eb" },
  ruleChip: { background: "rgba(139,92,246,.1)", color: "#7c3aed" },
  dangerChip: { background: "rgba(239,68,68,.1)", color: "#dc2626" },
  tokens: { color: "#4b5563" },
  tokDetail: { color: "#9ca3af", fontSize: 11 },
  lat: { color: "#059669", fontWeight: 500 },
  retry: { color: "#d97706", fontWeight: 600 },
  traceBtn: { border: "1px solid #e5e7eb", background: "#fff", color: "#6b7280", fontSize: 11, padding: "2px 10px", borderRadius: 999, cursor: "pointer", marginLeft: 4 },
  
  // Trace Panel Styles
  panel: { marginTop: 8, background: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: 8, padding: "12px 14px" },
  panelHead: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  panelTitle: { fontSize: 12, fontWeight: 600, color: "#374151" },
  copyBtn: { border: "1px solid #d1d5db", background: "transparent", color: "#6b7280", fontSize: 11, padding: "2px 8px", borderRadius: 5, cursor: "pointer" },
  traceList: { position: "relative", paddingLeft: 4 },
  traceLine: { position: "absolute", left: 8, top: 8, bottom: 8, width: 2, background: "#e5e7eb" },
  traceRow: { display: "flex", alignItems: "center", gap: 10, padding: "6px 0", fontSize: 12, position: "relative" },
  traceDot: (color) => ({ width: 8, height: 8, borderRadius: "50%", background: color, flexShrink: 0, zIndex: 1, boxShadow: "0 0 0 2px #f9fafb" }),
  traceModel: { fontFamily: "monospace", fontSize: 11, color: "#374151", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  traceStatus: (color) => ({ color, fontWeight: 600, fontSize: 11, minWidth: 72 }),
  traceReason: { color: "#6b7280", fontSize: 11, fontStyle: "italic" },
  traceLat: { marginLeft: "auto", color: "#9ca3af", fontSize: 11, minWidth: 38, textAlign: "right" },
  traceFoot: { marginTop: 10, paddingTop: 10, borderTop: "1px solid #e5e7eb", fontSize: 11, color: "#6b7280", textAlign: "center" },
};

const PROVIDER_ICON = { groq: "⚡", gemini: "✨", openai: "🧠", openrouter: "🔀" };
const STATUS_MAP = {
  success: { icon: "✅", color: "#10b981" },
  failed:  { icon: "❌", color: "#ef4444" },
  empty:   { icon: "⚠️", color: "#f59e0b" },
};

export default function MsgMeta({ msg, isIncoming, formatMessageTime }) {
  const [open, setOpen] = useState(false);

  if (isIncoming) {
    return <span style={{ fontSize: 12, color: "#6b7280" }}>User · {formatMessageTime(msg.timestamp)}</span>;
  }

  const label = msg.replySource === "manual" ? "You" : "Bot";
  const ai = msg.aiMeta;
  const attempts = ai?.attempts || [];
  const failed = attempts.filter((a) => a.status !== "success");
  const icon = PROVIDER_ICON[ai?.provider] || "🤖";

  const copyTrace = (e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(JSON.stringify(attempts, null, 2));
  };

  return (
    <div style={styles.wrap}>
      {/* Main Meta Line */}
      <div style={styles.metaLine}>
        <span style={{ fontWeight: 500 }}>
          {label} · AI {msg.replySource === "ai" && !ai?.isFallback ? "✅" : "⚠️"} · IG {msg.status}
        </span>

        {msg.replySource === "rule" && (
          <span>· <span style={{ ...styles.chip, ...styles.ruleChip }}>⚡ Keyword Rule</span></span>
        )}
        {msg.replySource === "fallback" && (
          <span>· <span style={{ ...styles.chip, ...styles.dangerChip }}>⚠️ All models failed</span></span>
        )}

        {msg.replySource === "ai" && ai?.model && (
          <>
            <span>· <span style={{ ...styles.chip, ...styles.aiChip }}>{icon} {ai.model}</span></span>
            <span>· <span style={styles.tokens}>{ai.totalTokens} tok <span style={styles.tokDetail}>(in {ai.promptTokens} / out {ai.completionTokens})</span></span></span>
            {ai.totalLatencyMs > 0 && <span>· <span style={styles.lat}>{(ai.totalLatencyMs / 1000).toFixed(1)}s</span></span>}
            {failed.length > 0 && <span>· <span style={styles.retry}>⚠️ {failed.length} retry{failed.length > 1 ? "s" : ""}</span></span>}
            {attempts.length > 0 && (
              <button style={styles.traceBtn} onClick={() => setOpen((v) => !v)}>
                {open ? "Hide trace ▴" : "Trace ▾"}
              </button>
            )}
          </>
        )}

        <span style={styles.time}>{formatMessageTime(msg.timestamp)}</span>
      </div>

      {/* Trace Panel */}
      {open && attempts.length > 0 && (
        <div style={styles.panel}>
          <div style={styles.panelHead}>
            <span style={styles.panelTitle}>🔄 AI Attempt Trace</span>
            <button style={styles.copyBtn} onClick={copyTrace}>📋 Copy</button>
          </div>

          <div style={styles.traceList}>
            <div style={styles.traceLine} />
            {attempts.map((a, i) => {
              const st = STATUS_MAP[a.status] || STATUS_MAP.failed;
              return (
                <div key={i} style={styles.traceRow}>
                  <div style={styles.traceDot(st.color)} />
                  <span style={styles.traceModel}>{a.model}</span>
                  <span style={styles.traceStatus(st.color)}>{st.icon} {a.status}</span>
                  {a.status !== "success" && <span style={styles.traceReason}>{a.reason}</span>}
                  <span style={styles.traceLat}>{(a.latencyMs / 1000).toFixed(1)}s</span>
                </div>
              );
            })}
          </div>

          <div style={styles.traceFoot}>
  {attempts.length} attempts ·{" "}
  {ai?.isFallback
    ? "⚠️ AI failed → fallback sent"
    : "✅ AI answered by " + ai?.model}
</div>
        </div>
      )}
    </div>
  );
}