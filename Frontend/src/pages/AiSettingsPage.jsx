import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Globe,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import DashboardLayout from "../components/DashboardLayout.jsx";
import { useApp } from "../context/AppContext.jsx";

const TONE_OPTIONS = [
  {
    id: "casual",
    label: "Casual",
    desc: "Chill, witty dosti-yaari vibe",
  },
  {
    id: "friendly",
    label: "Friendly",
    desc: "Warm, helpful aur polite tone",
  },
  {
    id: "professional",
    label: "Professional",
    desc: "Crisp, respectful business tone",
  },
];

export default function AiSettingsPage() {
  const {
    account,
    updateBusinessInfo,
    addAiProvider,
    updateAiProvider,
    deleteAiProvider,
    fetchProviderModels,
    reorderAiProviders,
  } = useApp();

  // Business Info form state
  const [name, setName] = useState("");
  const [tone, setTone] = useState("friendly");
  const [description, setDescription] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [location, setLocation] = useState("");
  const [faqs, setFaqs] = useState([]);
  const [customInstructions, setCustomInstructions] = useState("");
  const [customSystemPrompt, setCustomSystemPrompt] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [savingBiz, setSavingBiz] = useState(false);

  // New AI Provider form state
  const [provider, setProvider] = useState("groq");
  const [baseURL, setBaseURL] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [modelsInput, setModelsInput] = useState("");
  const [addingProvider, setAddingProvider] = useState(false);
  const [providerError, setProviderError] = useState("");

  const [availableModels, setAvailableModels] = useState([]);
  const [selectedModels, setSelectedModels] = useState([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsError, setModelsError] = useState("");
  const [showManualModels, setShowManualModels] = useState(false);

  useEffect(() => {
    if (!account?.businessInfo) return;
    const biz = account.businessInfo;
    setName(biz.name || "");
    setTone(biz.tone || "friendly");
    setDescription(biz.description || "");
    setPhone(biz.contactInfo?.phone || "");
    setWebsite(biz.contactInfo?.website || "");
    setLocation(biz.contactInfo?.location || "");
    setFaqs(
      Array.isArray(biz.faqs)
        ? biz.faqs.map((f) => ({
            question: f.question || "",
            answer: f.answer || "",
          }))
        : []
    );
    setCustomInstructions(biz.customInstructions || "");
    setCustomSystemPrompt(biz.customSystemPrompt || "");

    if (biz.customInstructions?.trim() || biz.customSystemPrompt?.trim()) {
      setShowAdvanced(true);
    }
  }, [account]);

  const hasCustomPrompt = customSystemPrompt.trim().length > 0;

  const handleAddFaq = () => {
    setFaqs((prev) => [...prev, { question: "", answer: "" }]);
  };

  const handleUpdateFaq = (index, field, value) => {
    setFaqs((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveFaq = (index) => {
    setFaqs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveBusinessInfo = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSavingBiz(true);
    try {
      const cleanedFaqs = faqs
        .map((f) => ({
          question: f.question.trim(),
          answer: f.answer.trim(),
        }))
        .filter((f) => f.question && f.answer);

      await updateBusinessInfo({
        name: name.trim(),
        tone,
        description,
        contactInfo: {
          phone: phone.trim(),
          website: website.trim(),
          location: location.trim(),
        },
        faqs: cleanedFaqs,
        customInstructions,
        customSystemPrompt,
      });
    } finally {
      setSavingBiz(false);
    }
  };

  const handleAddProvider = async (e) => {
    e.preventDefault();
    if (!apiKey.trim()) {
      setProviderError("API Key is required.");
      return;
    }
    if (provider === "custom" && !baseURL.trim()) {
      setProviderError("Base URL is required for custom provider.");
      return;
    }

    setProviderError("");
    setAddingProvider(true);
    try {
      const manualModels = modelsInput
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean);
      const models = [...new Set([...selectedModels, ...manualModels])];

      await addAiProvider({
        provider,
        baseURL: provider === "custom" ? baseURL.trim() : undefined,
        apiKey: apiKey.trim(),
        models,
      });

      setApiKey("");
      setBaseURL("");
      setModelsInput("");
      setAvailableModels([]);
      setSelectedModels([]);
    } catch (err) {
      setProviderError(err.message);
    } finally {
      setAddingProvider(false);
    }
  };

  useEffect(() => {
    setAvailableModels([]);
    setSelectedModels([]);
    setModelsError("");
  }, [provider, apiKey, baseURL]);

  const handleFetchModels = async () => {
    if (!apiKey.trim()) {
      setModelsError("Paste API first.");
      return;
    }
    if (provider === "custom" && !baseURL.trim()) {
      setModelsError("Base URL is important for custom prompt.");
      return;
    }
    setFetchingModels(true);
    setModelsError("");
    try {
      const models = await fetchProviderModels({
        provider,
        baseURL: provider === "custom" ? baseURL.trim() : undefined,
        apiKey: apiKey.trim(),
      });
      if (models.length === 0) {
        setModelsError("Koi chat model nahi mila — manually type kar sakte ho.");
      }
      setAvailableModels(models);
      setSelectedModels([]);
    } catch (err) {
      setModelsError(err.message);
      setAvailableModels([]);
    } finally {
      setFetchingModels(false);
    }
  };

  const handleMoveProvider = async (idx, direction) => {
    const target = direction === "up" ? idx - 1 : idx + 1;
    if (target < 0 || target >= providers.length) return;
    const ids = providers.map((p) => p._id);
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    try {
      await reorderAiProviders(ids);
    } catch {
      /* toast already dikha diya */
    }
  };

  const toggleModel = (id) => {
    setSelectedModels((prev) =>
      prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]
    );
  };

  const providers = account?.aiProviders || [];

  return (
    <DashboardLayout title="Business & AI">
      <div className="page-head">
        <div>
          <h1 className="page-title">Business Info & AI Providers (BYOK)</h1>
          <p className="page-subtitle">
            Teach your AI assistant about your business and connect your own AI API keys.
          </p>
        </div>
      </div>

      <div className="studio-grid">
        {/* Left: Business Info Form */}
        <form onSubmit={handleSaveBusinessInfo} className="panel-card">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Business Context</h2>
              <p className="panel-sub">
                AI strictly answers using only the details you provide here
              </p>
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="biz-name" className="field-label">
              Business / Creator Name
            </label>
            <input
              id="biz-name"
              type="text"
              className="input-control"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aditya Studio / Rahul's Gym"
              required
            />
          </div>

          {/* Visual Tone Selector */}
          <div className="field-group">
            <div className="biz-section-head">
              <span className="field-label">Reply Tone</span>
              {hasCustomPrompt && (
                <span className="biz-badge biz-badge--warn">
                  Overridden by Custom Prompt
                </span>
              )}
            </div>
            <div className={`tone-grid ${hasCustomPrompt ? "is-disabled" : ""}`}>
              {TONE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`tone-card ${tone === opt.id ? "is-selected" : ""}`}
                  onClick={() => setTone(opt.id)}
                  disabled={hasCustomPrompt}
                >
                  <span className="tone-card-title">{opt.label}</span>
                  <span className="tone-card-desc">{opt.desc}</span>
                </button>
              ))}
            </div>
            {hasCustomPrompt && (
  <span className="field-hint">
    Clear the Custom System Prompt in Advanced Controls to change the reply tone.
  </span>
  )}
          </div>

          <div className="field-group">
            <label htmlFor="biz-desc" className="field-label">
              Business Description
            </label>
            <textarea
              id="biz-desc"
              className="textarea-control"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what you do, your products/services, timings, or key offerings..."
            />
          </div>

          {/* Contact Details (Optional) */}
          <div className="biz-section">
            <div className="biz-section-head">
              <span className="biz-section-title">Contact Details</span>
              <span className="biz-badge">Optional</span>
            </div>
            <div className="contact-grid">
              <div className="input-with-icon">
                <span className="input-icon-left">
                  <Phone size={14} />
                </span>
                <input
                  type="text"
                  className="input-control"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone / WhatsApp"
                />
              </div>

              <div className="input-with-icon">
                <span className="input-icon-left">
                  <Globe size={14} />
                </span>
                <input
                  type="text"
                  className="input-control"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="Website / Booking link"
                />
              </div>

              <div className="input-with-icon contact-full">
                <span className="input-icon-left">
                  <MapPin size={14} />
                </span>
                <input
                  type="text"
                  className="input-control"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="City / Shop address"
                />
              </div>
            </div>
          </div>

          {/* Common FAQs (Optional) */}
          <div className="biz-section">
            <div className="biz-section-head">
              <span className="biz-section-title">
                Common FAQs
                <span className="biz-badge">{faqs.length}</span>
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleAddFaq}
              >
                <Plus size={14} />
                <span>Add FAQ</span>
              </button>
            </div>

            {faqs.length === 0 ? (
              <div className="faq-empty">
                No FAQs added. Add common questions (pricing, delivery, timings) so AI gives exact answers.
              </div>
            ) : (
              <div className="faq-list">
                {faqs.map((faq, idx) => (
                  <div key={idx} className="faq-card">
                    <div className="faq-card-top">
                      <input
                        type="text"
                        className="input-control"
                        value={faq.question}
                        onChange={(e) =>
                          handleUpdateFaq(idx, "question", e.target.value)
                        }
                        placeholder={`Question #${idx + 1} (e.g. Delivery kitne din mein hoti hai?)`}
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => handleRemoveFaq(idx)}
                        aria-label="Remove FAQ"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <textarea
                      className="textarea-control"
                      rows={2}
                      style={{ minHeight: 62 }}
                      value={faq.answer}
                      onChange={(e) =>
                        handleUpdateFaq(idx, "answer", e.target.value)
                      }
                      placeholder="Exact answer AI should give..."
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Collapsible Advanced Prompt Controls */}
          <div className="biz-section">
            <button
              type="button"
              className="advanced-toggle-btn"
              onClick={() => setShowAdvanced((prev) => !prev)}
            >
              <span className="biz-section-title">
                <SlidersHorizontal size={14} />
                <span>Advanced Prompt Controls</span>
                {hasCustomPrompt && (
                  <span className="biz-badge biz-badge--warn">Custom Active</span>
                )}
              </span>
              {showAdvanced ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>

            {showAdvanced && (
              <div className="advanced-body">
                <div className="field-group">
                  <label htmlFor="biz-inst" className="field-label">
                    Extra Client Instructions (Optional)
                  </label>
                  <textarea
                    id="biz-inst"
                    className="textarea-control"
                    rows={2}
                    value={customInstructions}
                    onChange={(e) => setCustomInstructions(e.target.value)}
                    placeholder="e.g. Always reply in formal English only, or promote our free trial link."
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="biz-sys" className="field-label">
                    Full Custom System Prompt Override (Optional)
                  </label>
                  <textarea
                    id="biz-sys"
                    className="textarea-control"
                    rows={4}
                    value={customSystemPrompt}
                    onChange={(e) => setCustomSystemPrompt(e.target.value)}
                    placeholder="Leave blank to use the built-in Hinglish/English DM template. Fill only if you want 100% custom persona control."
                  />
                  <span className="field-hint">
                    Business info, FAQs, user name, and Instagram plain-text rules are still applied automatically. Default tone and safety rules are overridden.
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="biz-save-bar">
            <span className="field-hint">
              Empty contact fields or FAQs are automatically skipped.
            </span>
            <button type="submit" className="btn btn-primary" disabled={savingBiz}>
              <Save size={15} />
              <span>{savingBiz ? "Saving..." : "Save Business Info"}</span>
            </button>
          </div>
        </form>

        {/* Right: BYOK AI Providers */}
        <div className="panel-card">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Your AI Providers ({providers.length})</h2>
              <p className="panel-sub">
                Tried in order from top to bottom (automatic fallback if one fails)
              </p>
            </div>
          </div>

          <div className="icebreaker-list">
            {providers.length === 0 ? (
              <p className="field-hint">
                No AI providers added yet. Add your Groq, Gemini, OpenAI, or OpenRouter key below.
              </p>
            ) : (
              providers.map((item, idx) => {
                const active = item.isActive !== false;
                return (
                  <div key={item._id} className="icebreaker-card">
                    <div className="icebreaker-top">
                      <div>
                        <div className="icebreaker-question">
                          {String(idx + 1).padStart(2, "0")}. {item.provider.toUpperCase()}
                        </div>
                        <div className="field-hint">
                          {item.hasApiKey ? "API Key Encrypted ✓" : "Missing key"}
                          {item.baseURL ? ` · ${item.baseURL}` : ""}
                        </div>
                      </div>
                      <div className="icebreaker-actions" style={{ gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          disabled={idx === 0}
                          onClick={() => handleMoveProvider(idx, "up")}
                          aria-label="Move provider up"
                        >
                          <ArrowUp size={15} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          disabled={idx === providers.length - 1}
                          onClick={() => handleMoveProvider(idx, "down")}
                          aria-label="Move provider down"
                        >
                          <ArrowDown size={15} />
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={active}
                          className={`switch-btn ${active ? "is-on" : ""}`}
                          onClick={() => updateAiProvider(item._id, { isActive: !active })}
                          aria-label={`Toggle ${item.provider}`}
                        >
                          <span className="switch-thumb" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() => deleteAiProvider(item._id)}
                          aria-label={`Delete ${item.provider}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                    <div className="keyword-token-list">
                      {item.models?.length > 0 ? (
                        item.models.map((m) => (
                          <span key={m} className="keyword-token">
                            {m}
                          </span>
                        ))
                      ) : (
                        <span className="field-hint">
                          Using default {item.provider} fallback models
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleAddProvider}
            className="wizard-form-col"
            style={{ paddingTop: 14, borderTop: "1px solid var(--border-hairline)" }}
          >
            <h3 className="panel-title">Add AI Provider Key</h3>

            <div className="field-group">
              <label htmlFor="ai-provider" className="field-label">
                Provider
              </label>
              <select
                id="ai-provider"
                className="select-control"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
              >
                <option value="groq">Groq (Fast & Free Tier)</option>
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI</option>
                <option value="openrouter">OpenRouter</option>
                <option value="custom">Custom (OpenAI-Compatible URL)</option>
              </select>
            </div>

            {provider === "custom" && (
              <div className="field-group">
                <label htmlFor="ai-baseurl" className="field-label">
                  Base URL
                </label>
                <input
                  id="ai-baseurl"
                  type="url"
                  className="input-control"
                  value={baseURL}
                  onChange={(e) => setBaseURL(e.target.value)}
                  placeholder="https://api.deepseek.com/v1"
                />
              </div>
            )}

            <div className="field-group">
              <label htmlFor="ai-apikey" className="field-label">
                API Key (Encrypted before saving)
              </label>
              <input
                id="ai-apikey"
                type="password"
                className="input-control"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Paste your API key..."
              />
            </div>

            <div className="field-group">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleFetchModels}
                disabled={fetchingModels}
                style={{ alignSelf: "flex-start" }}
              >
                <RefreshCw size={14} />
                <span>{fetchingModels ? "Fetching models..." : "Fetch Available Models"}</span>
              </button>

              {modelsError && <span className="field-error">{modelsError}</span>}

              {availableModels.length > 0 && (
                <>
                  <span className="field-hint">
                    {availableModels.length} models mile · {selectedModels.length} selected ·
                    select order = fallback order
                  </span>
                  <div
                    style={{
                      maxHeight: 220,
                      overflowY: "auto",
                      border: "1px solid var(--border-hairline)",
                      borderRadius: "var(--radius-md)",
                      padding: "8px 12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                      backgroundColor: "var(--bg-subtle)",
                    }}
                  >
                    {availableModels.map((m) => (
                      <label
                        key={m.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 13,
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={selectedModels.includes(m.id)}
                          onChange={() => toggleModel(m.id)}
                        />
                        <span className="tabular-num">{m.id}</span>
                      </label>
                    ))}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowManualModels((p) => !p)}
              style={{ alignSelf: "flex-start", minHeight: "auto", padding: "2px 0" }}
            >
              <span style={{ fontSize: 12 }}>
                {showManualModels
                  ? "− Hide manual models"
                  : "+ Model manually add karo (advanced)"}
              </span>
            </button>

            {showManualModels && (
              <div className="field-group">
                <label htmlFor="ai-models" className="field-label">
                  Extra Models (comma-separated)
                </label>
                <input
                  id="ai-models"
                  type="text"
                  className="input-control"
                  value={modelsInput}
                  onChange={(e) => setModelsInput(e.target.value)}
                  placeholder="e.g. llama-3.3-70b-versatile"
                />
                <span className="field-hint">
                  List mein model missing hai, ya provider /models support nahi karta? Yahan ID
                  type karo — checkbox wale models ke saath add ho jayenge.
                </span>
              </div>
            )}

            {providerError && <span className="field-error">{providerError}</span>}

            <div>
              <button
                type="submit"
                className="btn btn-secondary"
                disabled={addingProvider}
              >
                <Plus size={15} />
                <span>{addingProvider ? "Encrypting & Saving..." : "Add Provider"}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </DashboardLayout>
  );
}