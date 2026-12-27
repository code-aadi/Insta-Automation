import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiFetch, BACKEND_URL, clearToken, getToken, setToken } from "../lib/api.js";

const AppContext = createContext(null);

const EMPTY_STATS = {
  totalUsers: 0,
  followersCount: 0,
  incomingMessages: 0,
  outgoingMessages: 0,
};

export function AppProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem("instaauto_theme");
    return saved === "dark" ? "dark" : "light";
  });

  const [account, setAccount] = useState(null);
  const [stats, setStats] = useState(EMPTY_STATS);
  const [authLoading, setAuthLoading] = useState(true);
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("instaauto_theme", theme);
  }, [theme]);

  const showToast = useCallback((title, type = "success") => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, title, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "light" ? "dark" : "light"));
  };

  const refreshAccount = useCallback(async () => {
    const data = await apiFetch("/api/account/me");
    setAccount(data.account);
    return data.account;
  }, []);

  const refreshStats = useCallback(async () => {
    const data = await apiFetch("/api/account/stats");
    setStats(data.stats || EMPTY_STATS);
    return data.stats;
  }, []);

  // Initial load par stored JWT check karo
  useEffect(() => {
    const initAuth = async () => {
      if (!getToken()) {
        setAuthLoading(false);
        return;
      }
      try {
        await Promise.all([refreshAccount(), refreshStats(), refreshCommentRules(), refreshCommentMedia()]);
      } catch {
        clearToken();
        setAccount(null);
      } finally {
        setAuthLoading(false);
      }
    };

    initAuth();
  }, [refreshAccount, refreshStats]);

  // 401 aane par auto-logout
  useEffect(() => {
    const handleUnauthorized = () => {
      setAccount(null);
      setStats(EMPTY_STATS);
      showToast("Session expired, please login again.", "warning");
    };

    window.addEventListener("instaauto:unauthorized", handleUnauthorized);
    return () =>
      window.removeEventListener("instaauto:unauthorized", handleUnauthorized);
  }, [showToast]);

  // Instagram OAuth start
  const startInstagramLogin = () => {
    window.location.href = `${BACKEND_URL}/auth/instagram`;
  };

  // AuthCallbackPage se JWT save karne ke liye
  const completeLogin = useCallback(
    async (jwtToken) => {
      setToken(jwtToken);
      setAuthLoading(true);
      try {
        await Promise.all([refreshAccount(), refreshStats()]);
        showToast("Instagram account connected!", "success");
      } catch (error) {
        clearToken();
        setAccount(null);
        throw error;
      } finally {
        setAuthLoading(false);
      }
    },
    [refreshAccount, refreshStats, showToast]
  );

  const logout = () => {
    clearToken();
    setAccount(null);
    setStats(EMPTY_STATS);
    showToast("Logged out successfully", "info");
  };

  // Business Info update
  const updateBusinessInfo = async (payload) => {
    try {
      const data = await apiFetch("/api/account/business-info", {
        method: "PATCH",
        body: payload,
      });
      setAccount(data.account);
      showToast("Business info saved", "success");
      return data.account;
    } catch (error) {
      showToast(error.message, "error");
      throw error;
    }
  };

  // Settings update (isDmEnable, botMode, requireFollow, etc.)
  const updateSettings = async (payload) => {
    try {
      const data = await apiFetch("/api/account/settings", {
        method: "PATCH",
        body: payload,
      });
      setAccount(data.account);
      showToast("Bot settings updated", "success");
      return data.account;
    } catch (error) {
      showToast(error.message, "error");
      throw error;
    }
  };
// Instagram token refresh (naya 60-din ka token)
const refreshInstagramToken = async () => {
  try {
    const data = await apiFetch("/api/account/refresh-token", {
      method: "POST",
    });
    setAccount(data.account);
    showToast("Instagram token refreshed — 60 more days!", "success");
    return data.account;
  } catch (error) {
    showToast(error.message, "error");
    throw error;
  }
};
  // Keyword Rules CRUD
  const addKeywordRule = async (payload) => {
    try {
      const data = await apiFetch("/api/account/rules", {
        method: "POST",
        body: payload,
      });
      setAccount(data.account);
      showToast("Keyword rule added", "success");
      return data.account;
    } catch (error) {
      showToast(error.message, "error");
      throw error;
    }
  };

  const updateKeywordRule = async (ruleId, payload) => {
    try {
      const data = await apiFetch(`/api/account/rules/${ruleId}`, {
        method: "PATCH",
        body: payload,
      });
      setAccount(data.account);
      showToast("Keyword rule updated", "success");
      return data.account;
    } catch (error) {
      showToast(error.message, "error");
      throw error;
    }
  };

  const deleteKeywordRule = async (ruleId) => {
    try {
      const data = await apiFetch(`/api/account/rules/${ruleId}`, {
        method: "DELETE",
      });
      setAccount(data.account);
      showToast("Keyword rule deleted", "info");
      return data.account;
    } catch (error) {
      showToast(error.message, "error");
      throw error;
    }
  };
// Provider ke available models fetch (account save nahi hota, sirf list)
const fetchProviderModels = async (payload) => {
  const data = await apiFetch("/api/account/ai-providers/fetch-models", {
    method: "POST",
    body: payload,
  });
  return data.providerModels || [];
};
  // AI Providers (BYOK) CRUD
  const addAiProvider = async (payload) => {
    try {
      const data = await apiFetch("/api/account/ai-providers", {
        method: "POST",
        body: payload,
      });
      setAccount(data.account);
      showToast("AI provider added", "success");
      return data.account;
    } catch (error) {
      showToast(error.message, "error");
      throw error;
    }
  };

  const updateAiProvider = async (providerId, payload) => {
    try {
      const data = await apiFetch(`/api/account/ai-providers/${providerId}`, {
        method: "PATCH",
        body: payload,
      });
      setAccount(data.account);
      showToast("AI provider updated", "success");
      return data.account;
    } catch (error) {
      showToast(error.message, "error");
      throw error;
    }
  };

  const deleteAiProvider = async (providerId) => {
    try {
      const data = await apiFetch(`/api/account/ai-providers/${providerId}`, {
        method: "DELETE",
      });
      setAccount(data.account);
      showToast("AI provider deleted", "info");
      return data.account;
    } catch (error) {
      showToast(error.message, "error");
      throw error;
    }
  };

  // ---------- Comment Automation ----------
  const [commentRules, setCommentRules] = useState([]);
  const [commentMedia, setCommentMedia] = useState([]);
const [commentSummary, setCommentSummary] = useState({ rules: [], total: 0 });
const [commentEvents, setCommentEvents] = useState({ events: [], total: 0, page: 1 });

  const refreshCommentRules = useCallback(async () => {
    const data = await apiFetch("/api/comments/rules");
    setCommentRules(data.rules || []);
    return data.rules || [];
  }, []);

  const refreshCommentMedia = useCallback(async () => {
    const data = await apiFetch("/api/comments/media");
    setCommentMedia(data.media || []);
    return data.media || [];
  }, []);

 const refreshCommentSummary = useCallback(async () => {
  const data = await apiFetch("/api/comments/summary");
  setCommentSummary(data);
  return data;
}, []);

const refreshCommentEvents = useCallback(async (params = {}) => {
  const qs = new URLSearchParams(params).toString();
  const data = await apiFetch(`/api/comments/events?${qs}`);
  setCommentEvents(data);
  return data;
}, []);

  const syncCommentMedia = async () => {
    const data = await apiFetch("/api/comments/media/sync", { method: "POST" });
    setCommentMedia(data.media || []);
    showToast(`${data.synced} posts & reels synced from Instagram`, "success");
    return data.media || [];
  };

  const createCommentRule = async (payload) => {
    const data = await apiFetch("/api/comments/rules", { method: "POST", body: payload });
    setCommentRules((prev) => [...prev, data.rule]);
    return data.rule;
  };

  const updateCommentRule = async (ruleId, payload) => {
    // Optimistic
    setCommentRules((prev) => prev.map((r) => (r._id === ruleId ? { ...r, ...payload } : r)));
    try {
      const data = await apiFetch(`/api/comments/rules/${ruleId}`, { method: "PATCH", body: payload });
      setCommentRules((prev) => prev.map((r) => (r._id === ruleId ? data.rule : r)));
      return data.rule;
    } catch (error) {
      await refreshCommentRules();
      showToast(error.message, "error");
      throw error;
    }
  };

  const deleteCommentRule = async (ruleId) => {
    const removed = commentRules.find((r) => r._id === ruleId);
    setCommentRules((prev) => prev.filter((r) => r._id !== ruleId));
    try {
      await apiFetch(`/api/comments/rules/${ruleId}`, { method: "DELETE" });
      return removed;
    } catch (error) {
      await refreshCommentRules();
      showToast(error.message, "error");
      throw error;
    }
  };

  const restoreCommentRule = async (rule) => {
    const data = await apiFetch("/api/comments/rules/restore", { method: "POST", body: rule });
    setCommentRules((prev) => [...prev, data.rule].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
    showToast("Rule restored", "success");
    return data.rule;
  };

  const reorderCommentRules = async (ruleIds) => {
    const data = await apiFetch("/api/comments/rules/reorder", { method: "PATCH", body: { ruleIds } });
    setCommentRules(data.rules || []);
  };

  const bulkCommentRules = async (ruleIds, action) => {
    const data = await apiFetch("/api/comments/rules/bulk", { method: "POST", body: { ruleIds, action } });
    setCommentRules(data.rules || []);
  };

const reorderAiProviders = async (providerIds) => {
  try {
    const data = await apiFetch("/api/account/ai-providers/reorder", {
      method: "PATCH",
      body: { providerIds },
    });
    setAccount(data.account);
    return data.account;
  } catch (error) {
    showToast(error.message, "error");
    throw error;
  }
};

  // Leads & Messages
  const fetchLeads = useCallback((page = 1, limit = 30) => {
    return apiFetch(`/api/account/leads?page=${page}&limit=${limit}`);
  }, []);

  const fetchLeadMessages = useCallback((instagramId) => {
    return apiFetch(`/api/account/leads/${instagramId}/messages`);
  }, []);

  //-----------------ice breaker----------------------------


// ---------- STATE ----------
const [iceBreakers, setIceBreakers] = useState([]);
const [ibLoading, setIbLoading] = useState(false);
const [ibSyncing, setIbSyncing] = useState(false);
const [ibMessage, setIbMessage] = useState(null); // { type, text }

// ---------- LOAD (GET) ----------
const loadIceBreakers = useCallback(async () => {
  setIbLoading(true);
  try {
    const res = await apiFetch("/api/account/ice-breakers");
    setIceBreakers(res.data || []);
  } catch (e) {
    console.error("IceBreakers load error:", e.message);
  } finally {
    setIbLoading(false);
  }
}, []);

// ---------- PERSIST (draft mode — Meta push NAHI) ----------
const persistIceBreakers = useCallback(async (list) => {
  try {
    const res = await apiFetch("/api/account/ice-breakers", {
      method: "POST",
      body: {
        iceBreakers: list,
        syncToMeta: false, // sirf DB
      },
    });
    setIceBreakers(res.data || list);
    return true;
  } catch (e) {
    setIbMessage({ type: "error", text: e.message || "Save failed. Try again." });
    setTimeout(() => setIbMessage(null), 3000);
    return false;
  }
}, []);

// ---------- ADD ----------
const addIceBreaker = useCallback(
  async ({ question, autoReply, buttons = [] }) => { 
    if (iceBreakers.length >= 4) return false;
    
    const uniquePayload = `IB_${Date.now().toString(36).toUpperCase()}_${Math.random()
      .toString(36).slice(2, 5).toUpperCase()}`;
      
    const newIb = {
      question,
      autoReply,
      payload: uniquePayload,
      buttons: buttons, 
      isActive: true,
      synced: false,
    };
    return persistIceBreakers([...iceBreakers, newIb]);
  },
  [iceBreakers, persistIceBreakers]
);

// ---------- DELETE ----------
const deleteIceBreaker = useCallback(
  async (targetIdx) => {
    const newList = iceBreakers.filter((_, index) => index !== targetIdx)
    const success = await persistIceBreakers(newList)
    if(!success) return
    
    if (newList.length === 0) {
      try {
        const deleteRes = await apiFetch("/api/account/ice-breakers/sync", {
          method : "POST"
        }); // Meta se delete karega
        console.log("response",deleteRes)
        setIceBreakers([]);
        setIbMessage({ type: "success", text: "✅ All Ice Breakers deleted from Instagram!" });
        setTimeout(() => setIbMessage(null), 3500);
        return;
      } catch (e) {
        console.error("Auto-sync delete error:", e);
      }
    }
persistIceBreakers(newList)
  },
    
  [iceBreakers, persistIceBreakers]
);


// ---------- MOVE UP/DOWN ----------
const moveIceBreaker = useCallback(
  async (idx, dir) => {
    const target = dir === "up" ? idx - 1 : idx + 1;
    if (idx < 0 || target < 0 || target >= iceBreakers.length) return;
    const next = [...iceBreakers];
    [next[idx], next[target]] = [next[target], next[idx]];
    await persistIceBreakers(next);
  },
  [iceBreakers, persistIceBreakers]
);


// ---------- SYNC (DB → Meta, asli publish) ----------
const syncIceBreakersToInstagram = useCallback(async () => {
  setIbSyncing(true);
  setIbMessage(null);
  try {
    const res = await apiFetch("/api/account/ice-breakers/sync", {
      method: "POST",
    });
    setIceBreakers(res.data || []);
    setIbMessage({ type: "success", text: "✅ Live on Instagram!" });
  } catch (e) {
    setIbMessage({
      type: "error",
      text: e.message || "Meta sync failed.",
    });
  } finally {
    setIbSyncing(false);
    setTimeout(() => setIbMessage(null), 3500);
  }
}, []);

// ---------- AUTO-FETCH on account load ----------
useEffect(() => {
  if (account?.botIgId) loadIceBreakers();
}, [account?.botIgId, loadIceBreakers]);

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        account,
        stats,
        authLoading,
        isAuthenticated: Boolean(account),
        refreshAccount,
        refreshStats,
        startInstagramLogin,
        completeLogin,
        logout,
        updateBusinessInfo,
        updateSettings,
        addKeywordRule,
        updateKeywordRule,
        deleteKeywordRule,
        addAiProvider,
        updateAiProvider,
        deleteAiProvider,
        fetchLeads,
        fetchLeadMessages,
        toasts,
        showToast,
        dismissToast,
        fetchProviderModels,
        reorderAiProviders,
        refreshInstagramToken,
        commentRules,
        commentMedia,
        refreshCommentRules,
        refreshCommentMedia,
          commentSummary,      
      commentEvents,       
      refreshCommentSummary, 
      refreshCommentEvents,  
        syncCommentMedia,
        createCommentRule,
        updateCommentRule,
        deleteCommentRule,
        restoreCommentRule,
        reorderCommentRules,
        bulkCommentRules,
        iceBreakers, ibLoading, ibSyncing, ibMessage,
addIceBreaker, deleteIceBreaker, moveIceBreaker,
syncIceBreakersToInstagram, loadIceBreakers,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside <AppProvider>");
  }
  return ctx;
}