import { useEffect, useState } from "react";
import { RefreshCw, Search, X, ChevronRight, TrendingUp } from "lucide-react";
import DashboardLayout from "../components/DashboardLayout.jsx";
import { useApp } from "../context/AppContext.jsx";

const STAGE_META = {
  matched:         { label: "Matched",         tone: "info" },
  private_replied: { label: "Private replied", tone: "warn" },
  awaiting_follow: { label: "Awaiting follow", tone: "comment" },
  delivered:       { label: "Link delivered",  tone: "ok" },
  denied:          { label: "Not following",   tone: "danger" },
  failed:          { label: "Failed",          tone: "danger" },
};

function clock(v) {
  if (!v) return "—";
  const d = new Date(v);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const then = new Date(v); then.setHours(0, 0, 0, 0);
  const diff = Math.round((today - then) / 86400000);
  const t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (diff === 0) return t;
  if (diff === 1) return `Kal ${t}`;
  return `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${t}`;
}

export default function CommentActivityPage() {
  const { commentSummary, commentEvents, refreshCommentSummary, refreshCommentEvents, showToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [drillRule, setDrillRule] = useState(null); // null = table view, ruleId = drill-down
  const [drillStage, setDrillStage] = useState("all");
  const [drillQuery, setDrillQuery] = useState("");
  const [drillPage, setDrillPage] = useState(1);
  const [drawer, setDrawer] = useState(null);

  // Load summary on mount
  useEffect(() => {
    (async () => {
      try { await refreshCommentSummary(); }
      catch (e) { showToast(e.message, "error"); }
      finally { setLoading(false); }
    })();
  }, []);

  // Load drill-down events jab rule select ho
  useEffect(() => {
    if (!drillRule) return;
    (async () => {
      try {
        await refreshCommentEvents({
          ruleId: drillRule,
          stage: drillStage,
          q: drillQuery,
          page: drillPage,
          limit: 25,
        });
      } catch (e) { showToast(e.message, "error"); }
    })();
  }, [drillRule, drillStage, drillQuery, drillPage]);

  const rules = commentSummary?.rules || [];
  const total = commentSummary?.total || 0;
  const events = commentEvents.events || [];
  const eventsTotal = commentEvents.total || 0;

  // Timeline drawer ke liye
  const timeline = (e) => [
    { l: "Comment received", at: e.timestamp, done: true },
    { l: "Private reply sent", at: e.privateReplyAt, done: !!e.privateReplyAt },
    { l: "Access button tapped", at: e.confirmAt, done: !!e.confirmAt },
    { l: "Reward delivered", at: e.deliveredAt, done: !!e.deliveredAt },
  ];

  return (
    <DashboardLayout title="Comment Activity">
      <div className="page-head">
        <div>
          <h1 className="page-title">Comment Funnel Activity</h1>
          <p className="page-subtitle">
            {drillRule ? `Drilling into rule performance` : "Rule-level performance — click any rule to see individual events."}
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => refreshCommentSummary()}>
          <RefreshCw size={14} /><span>Refresh</span>
        </button>
      </div>

      {/* Top KPIs */}
      <section className="kpi-grid">
        <div className="kpi-card kpi-card--comment">
          <span className="kpi-label">Total Comments</span>
          <div className="kpi-value-row"><span className="kpi-value tabular-num">{total}</span></div>
          <span className="kpi-foot">Across all rules</span>
        </div>
        <div className="kpi-card kpi-card--ok">
          <span className="kpi-label">Delivered</span>
          <div className="kpi-value-row"><span className="kpi-value tabular-num">
            {rules.reduce((s, r) => s + r.delivered, 0)}
          </span></div>
          <span className="kpi-foot">
            {total > 0 ? Math.round((rules.reduce((s, r) => s + r.delivered, 0) / total) * 100) : 0}% conversion
          </span>
        </div>
        <div className="kpi-card kpi-card--warn">
          <span className="kpi-label">Awaiting Follow</span>
          <div className="kpi-value-row"><span className="kpi-value tabular-num">
            {rules.reduce((s, r) => s + r.awaiting, 0)}
          </span></div>
          <span className="kpi-foot">Need follow-up</span>
        </div>
        <div className="kpi-card kpi-card--info">
          <span className="kpi-label">Active Rules</span>
          <div className="kpi-value-row"><span className="kpi-value tabular-num">{rules.length}</span></div>
          <span className="kpi-foot">Running automations</span>
        </div>
      </section>

      {/* Drill-down header */}
      {drillRule && (
  <div className="drill-header">
    <button className="btn btn-ghost btn-sm"
            onClick={() => { setDrillRule(null); setDrillStage("all"); setDrillQuery(""); }}>
      ← Back to rules
    </button>

    <h2 className="drill-title">Rule: {rules.find(r => r._id === drillRule)?.ruleName || "Unknown"}</h2>

    <div className="drill-controls">
      <div className="search-box drill-search">
        <Search size={15} className="search-box-icon" />
        <input
          type="search"
          className="input-control search-input"
          placeholder="Search username, text..."
          value={drillQuery}
          onChange={(e) => { setDrillQuery(e.target.value); setDrillPage(1); }}
        />
      </div>

      <select
        className="input-control drill-select"
        value={drillStage}
        onChange={(e) => { setDrillStage(e.target.value); setDrillPage(1); }}
      >
        <option value="all">All stages</option>
        {Object.entries(STAGE_META).map(([k, v]) => (
          <option key={k} value={k}>{v.label}</option>
        ))}
      </select>
    </div>
  </div>
)}
      {/* Main content */}
      {loading ? (
        <div className="empty-state"><p>Loading…</p></div>
      ) : !drillRule ? (
        // ✅ RULE PERFORMANCE TABLE
        rules.length === 0 ? (
          <div className="empty-state">
            <h2 className="empty-state-title">No rules yet</h2>
            <p className="empty-state-copy">Create a comment rule to start automating DMs.</p>
          </div>
        ) : (
          <div className="rule-table" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ borderBottom: "2px solid #e5e7eb", textAlign: "left" }}>
                  <th style={{ padding: "12px" }}>Rule</th>
                  <th style={{ padding: "12px" }}>Matched</th>
                  <th style={{ padding: "12px" }}>DM Sent</th>
                  <th style={{ padding: "12px" }}>Tapped</th>
                  <th style={{ padding: "12px" }}>Delivered</th>
                  <th style={{ padding: "12px" }}>Conv %</th>
                  <th style={{ padding: "12px" }}></th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => {
                  const convPct = r.matched > 0 ? Math.round((r.delivered / r.matched) * 100) : 0;
                  return (
                    <tr key={r._id} style={{ borderBottom: "1px solid #f3f4f6", cursor: "pointer" }}
                        onClick={() => setDrillRule(r._id)}>
                      <td style={{ padding: "12px", fontWeight: 600 }}>{r.ruleName}</td>
                      <td style={{ padding: "12px" }}>{r.matched}</td>
                      <td style={{ padding: "12px" }}>{r.replied}</td>
                      <td style={{ padding: "12px" }}>{r.tapped}</td>
                      <td style={{ padding: "12px", color: "#10b981", fontWeight: 600 }}>{r.delivered}</td>
                      <td style={{ padding: "12px" }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                          <TrendingUp size={14} /> {convPct}%
                        </span>
                      </td>
                      <td style={{ padding: "12px" }}><ChevronRight size={16} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : (
        // ✅ DRILL-DOWN: PAGINATED EVENTS
        events.length === 0 ? (
          <div className="empty-state">
            <h2 className="empty-state-title">No events match</h2>
            <p className="empty-state-copy">Try a different filter or stage.</p>
          </div>
        ) : (
          <div>
            <div className="activity-list">
              {events.map((e) => {
                const meta = STAGE_META[e.stage] || STAGE_META.matched;
                return (
                  <button key={e._id} type="button" className="activity-row" onClick={() => setDrawer(e)}>
                    <div className="activity-main">
                      <div className="activity-top">
                        <span className="activity-user">@{e.fromUsername || e.fromId || "viewer"}</span>
                        <span className={`stage-pill stage-pill--${meta.tone}`}>{meta.label}</span>
                      </div>
                      <p className="activity-text">{e.text}</p>
                      <span className="activity-meta">{clock(e.timestamp)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
            {/* Pagination */}
            <div style={{ display: "flex", justifyContent: "center", gap: "12px", marginTop: "20px" }}>
              <button className="btn btn-secondary btn-sm" disabled={drillPage === 1}
                      onClick={() => setDrillPage(p => p - 1)}>Previous</button>
              <span>Page {drillPage} of {Math.ceil(eventsTotal / 25)}</span>
              <button className="btn btn-secondary btn-sm" disabled={drillPage >= Math.ceil(eventsTotal / 25)}
                      onClick={() => setDrillPage(p => p + 1)}>Next</button>
            </div>
          </div>
        )
      )}

      {/* Timeline drawer (same as before) */}
      {drawer && (
        <div className="drawer-scrim" onClick={() => setDrawer(null)}>
          <aside className="drawer-panel" onClick={(ev) => ev.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 className="modal-title">@{drawer.fromUsername || drawer.fromId}</h2>
                <p className="modal-subtitle">{drawer.ruleName || "No rule matched"}</p>
              </div>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setDrawer(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="drawer-comment">
              <span className="ig-comment-user">commented</span>
              <p>{drawer.text}</p>
            </div>
            <div className="drawer-timeline">
              {timeline(drawer).map((s) => (
                <div key={s.l} className={`drawer-step ${s.done ? "is-done" : ""}`}>
                  <span className="drawer-dot" />
                  <span className="drawer-step-label">{s.l}</span>
                  <span className="drawer-step-time tabular-num">{s.done ? clock(s.at) : "pending"}</span>
                </div>
              ))}
            </div>
            {drawer.denyCount > 0 && (
              <div className="notice notice--danger">
                Follow check failed {drawer.denyCount} time(s) — gate template was re-sent.
              </div>
            )}
          </aside>
        </div>
      )}
    </DashboardLayout>
  );
}