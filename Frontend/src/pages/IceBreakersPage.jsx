import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, RefreshCw, Trash2 } from "lucide-react";
import DashboardLayout from "../components/DashboardLayout.jsx";
import { useApp } from "../context/AppContext.jsx";
import ButtonBuilder from "../components/ButtonBuilder.jsx"; // ✅ Import

export default function IceBreakersPage() {
  const {
    account,
    iceBreakers,
    addIceBreaker,
    deleteIceBreaker,
    moveIceBreaker,
    syncIceBreakersToInstagram,
    ibSyncing,
    ibMessage,
  } = useApp();

  const [question, setQuestion] = useState("");
  const [autoReply, setAutoReply] = useState("");
  const [tempButtons, setTempButtons] = useState([]); // ✅ Buttons state
  const [errorMsg, setErrorMsg] = useState("");
  const [adding, setAdding] = useState(false);
  const [previewResponse, setPreviewResponse] = useState(null);

  const pendingSyncCount = iceBreakers.filter((ib) => !ib.synced).length;
  const isSyncDisabled = pendingSyncCount === 0 || ibSyncing || iceBreakers.length === 0;

  // ✅ handleAdd ko update kiya — buttons pass karne ke liye
  const handleAdd = async (e) => {
    e.preventDefault();
    if (question.trim().length < 4) {
      setErrorMsg("Question prompt must be at least 4 characters.");
      return;
    }
    if (autoReply.trim().length < 4) {
      setErrorMsg("Automated reply text must be at least 4 characters.");
      return;
    }
    setAdding(true);
    const ok = await addIceBreaker({
      question: question.trim(),
      autoReply: autoReply.trim(),
      buttons: tempButtons, // ✅ Buttons yahan pass ho rahe hain
    });
    setAdding(false);
    if (ok) {
      setQuestion("");
      setAutoReply("");
      setTempButtons([]); // ✅ Add hone ke baad buttons clear
      setErrorMsg("");
    }
  };

  return (
    <DashboardLayout title="Ice Breakers">
      <div className="page-head">
        <div>
          <h1 className="page-title">Instagram Ice Breakers</h1>
          <p className="page-subtitle">
            Configure up to 4 tap-to-start conversation prompts in your Messenger greeting.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={syncIceBreakersToInstagram}
          disabled={isSyncDisabled}
          style={{ opacity: isSyncDisabled && !ibSyncing ? 0.6 : 1 }}
        >
          <RefreshCw size={15} className={ibSyncing ? "animate-spin" : ""} />
          <span>
            {ibSyncing
              ? "Syncing…"
              : isSyncDisabled
              ? "All Synced ✅"
              : pendingSyncCount > 0
              ? `Sync ${pendingSyncCount} Changes to Instagram`
              : "Sync to Instagram Profile"}
          </span>
        </button>
      </div>

      {ibMessage && (
        <div
          className="field-hint"
          style={{
            marginBottom: 14,
            padding: "10px 14px",
            borderRadius: 10,
            background:
              ibMessage.type === "success"
                ? "rgba(5,150,105,0.1)"
                : "rgba(220,38,38,0.1)",
            color: ibMessage.type === "success" ? "var(--success,#059669)" : "#dc2626",
            fontWeight: 600,
          }}
        >
          {ibMessage.text}
        </div>
      )}

      <div className="studio-grid">
        {/* Left: List + Add Form */}
        <div className="panel-card">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Configured Prompts ({iceBreakers.length} / 4)</h2>
              <p className="panel-sub">Instagram caps Ice Breakers at 4 active items</p>
            </div>
          </div>

          <div className="icebreaker-list">
            {iceBreakers.length === 0 ? (
              <p className="field-hint">No Ice Breakers configured yet. Add your first below.</p>
            ) : (
              iceBreakers.map((item, idx) => (
                <div key={item.id || item.payload} className="icebreaker-card">
                  <div className="icebreaker-top">
                    <div>
                      <div className="icebreaker-question">
                        0{idx + 1}. {item.question}
                      </div>
                      <div className="field-hint">
                        Payload: <span className="tabular-num">{item.payload}</span> ·{" "}
                        {item.synced ? "✅ Synced" : "⏳ Pending sync"}
                      </div>
                    </div>

                    <div className="icebreaker-actions">
  <button
    type="button"
    className="btn btn-ghost btn-icon"
    disabled={idx === 0}
    onClick={() => moveIceBreaker(idx, "up")}
    aria-label="Move up"
  >
    <ArrowUp size={15} />
  </button>

  <button
    type="button"
    className="btn btn-ghost btn-icon"
    disabled={idx === iceBreakers.length - 1}
    onClick={() => moveIceBreaker(idx, "down")}
    aria-label="Move down"
  >
    <ArrowDown size={15} />
  </button>

  <button
    type="button"
    className="btn btn-ghost btn-icon"
    onClick={() => deleteIceBreaker(idx)}
    aria-label="Delete ice breaker"
  >
    <Trash2 size={15} />
  </button>
</div>

                  </div>
                  <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>{item.autoReply}</p>

                  {/* ✅ Agar buttons hain toh dikhao */}
                  {item.buttons && item.buttons.length > 0 && (
                    <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                      {item.buttons.map((btn, i) => (
                        <span
                          key={i}
                          style={{
                            fontSize: 11,
                            background: "#e0f2fe",
                            color: "#0369a1",
                            padding: "2px 8px",
                            borderRadius: 12,
                          }}
                        >
                          🔘 {btn.title}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleAdd}
            className="wizard-form-col"
            style={{ paddingTop: 14, borderTop: "1px solid var(--border-hairline)" }}
          >
            <h3 className="panel-title">Add Ice Breaker</h3>

            <div className="field-group">
              <label htmlFor="ib-question" className="field-label">
                Question Prompt (User Taps This)
              </label>
              <input
                id="ib-question"
                type="text"
                className="input-control"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. Send me your Notion dashboard template"
                maxLength={80}
                disabled={iceBreakers.length >= 4 || adding}
              />
              <span className="field-hint">{question.length}/80</span>
            </div>

            <div className="field-group">
              <label htmlFor="ib-reply" className="field-label">
                Automated Postback Reply
              </label>
              <textarea
                id="ib-reply"
                className="textarea-control"
                value={autoReply}
                onChange={(e) => setAutoReply(e.target.value)}
                placeholder="Write the message sent automatically when the prompt is tapped..."
                maxLength={1000}
                disabled={iceBreakers.length >= 4 || adding}
              />
              <span className="field-hint">{autoReply.length}/1000</span>
            </div>

            {/* ✅ YAHAN BUTTON BUILDER LAGA HAI */}
            <ButtonBuilder
              buttons={tempButtons}
              onChange={setTempButtons}
              max={3}
              label="Reply Buttons (Optional)"
              autoPayload={false}
            />

            {errorMsg && <span className="field-error">{errorMsg}</span>}

            <div>
              <button
                type="submit"
                className="btn btn-secondary"
                disabled={iceBreakers.length >= 4 || adding}
              >
                <Plus size={15} />
                <span>
                  {adding
                    ? "Adding…"
                    : iceBreakers.length >= 4
                    ? "Maximum 4 Ice Breakers Reached"
                    : "Add Prompt"}
                </span>
              </button>
            </div>
          </form>
        </div>

        {/* Right: Messenger Welcome Preview */}
        <aside className="panel-card">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Messenger Welcome Preview</h2>
              <p className="panel-sub">Click any prompt below to preview the postback reply</p>
            </div>
          </div>

          <div className="messenger-preview">
            <div className="account-row" style={{ padding: 0 }}>
              <img
                src={account?.avatarUrl || "/assets/aistudio/user-avatar_98a5e3b9.png"}
                alt={`${account?.username || "account"} avatar`}
                className="account-avatar"
                referrerPolicy="no-referrer"
              />
              <div>
                <div className="account-handle">@{account?.username || "instagram"}</div>
                <div className="account-meta">Tap a prompt to start chatting</div>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {iceBreakers.map((item) => (
                <button
                  key={item.id || item.payload}
                  type="button"
                  className="messenger-prompt-btn"
                  onClick={() => setPreviewResponse(item)} // ✅ Poora item pass karo
                >
                  {item.question}
                </button>
              ))}
            </div>

            {previewResponse && (
              <div className="sim-bubble sim-bubble--bot" style={{ maxWidth: "100%" }}>
                <div>{previewResponse.autoReply}</div>

                {/* ✅ Preview mein bhi buttons dikhao */}
                {previewResponse.buttons && previewResponse.buttons.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                    {previewResponse.buttons.map((btn, i) => (
                      <div
                        key={i}
                        style={{
                          background: "#e0f2fe",
                          color: "#0369a1",
                          padding: "8px",
                          borderRadius: 8,
                          textAlign: "center",
                          fontSize: 13,
                          fontWeight: 600,
                        }}
                      >
                        {btn.title}
                      </div>
                    ))}
                  </div>
                )}

                <span className="sim-bubble-meta">Instant Ice Breaker Postback</span>
              </div>
            )}
          </div>
        </aside>
      </div>
    </DashboardLayout>
  );
}