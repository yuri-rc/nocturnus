import { useContext, useEffect, useState } from "react";
import * as Ph from "phosphor-react";
import {
  getAvailableRetrospectives,
  getDebugMockRetrospective,
  getRetrospective,
  markRetrospectiveSeen,
  RetrospectiveAvailableItem,
  RetrospectivePayload,
} from "../../api/client";
import { ProfileContext } from "../../context/ProfileContext";
import { RetrospectiveStories } from "../../components/Retrospective/RetrospectiveStories";
import { StateView } from "../../components/ui";
import "./styles.css";

export const DEBUG_BANNER_STORAGE_KEY = "nocturnus_debug_retro_banner";

export function Retrospectives() {
  const { activeProfile, profileVersion } = useContext(ProfileContext);
  const [items, setItems] = useState<RetrospectiveAvailableItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activePayload, setActivePayload] = useState<RetrospectivePayload | null>(null);
  const [debugBannerSim, setDebugBannerSim] = useState<string | null>(() =>
    import.meta.env.DEV ? localStorage.getItem(DEBUG_BANNER_STORAGE_KEY) : null,
  );

  useEffect(() => {
    if (!activeProfile) return;
    let active = true;
    setLoading(true);
    getAvailableRetrospectives()
      .then((res) => {
        if (active) setItems(res.available);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeProfile?.id, profileVersion]);

  const handleOpenItem = async (item: RetrospectiveAvailableItem) => {
    try {
      const { payload } = await getRetrospective(item.periodType, item.periodKey);
      setActivePayload(payload);
      if (!item.seenAt) {
        markRetrospectiveSeen(item.periodType, item.periodKey).catch(() => {});
        setItems((prev) =>
          prev.map((it) =>
            it.periodType === item.periodType && it.periodKey === item.periodKey
              ? { ...it, seenAt: Date.now() }
              : it,
          ),
        );
      }
    } catch {
      // ignore
    }
  };

  const handleOpenDebugMock = async (type: "monthly" | "annual") => {
    try {
      const payload = await getDebugMockRetrospective(type);
      setActivePayload(payload);
    } catch {
      // ignore
    }
  };

  const toggleDebugBanner = (type: "monthly" | "annual") => {
    const next = debugBannerSim === type ? null : type;
    if (next) {
      localStorage.setItem(DEBUG_BANNER_STORAGE_KEY, next);
    } else {
      localStorage.removeItem(DEBUG_BANNER_STORAGE_KEY);
    }
    setDebugBannerSim(next);
  };

  return (
    <section className="retrospectives-screen">
      <div className="retrospectives-header">
        <h1>Retrospectivas</h1>
        {import.meta.env.DEV && (
          <div className="retrospectives-debug-bar">
            <button
              type="button"
              className="retro-debug-btn"
              onClick={() => handleOpenDebugMock("monthly")}
            >
              Debug: Mock Mensal
            </button>
            <button
              type="button"
              className="retro-debug-btn"
              onClick={() => handleOpenDebugMock("annual")}
            >
              Debug: Mock Anual
            </button>
            <button
              type="button"
              className={`retro-debug-btn ${debugBannerSim === "monthly" ? "active" : ""}`}
              onClick={() => toggleDebugBanner("monthly")}
            >
              {debugBannerSim === "monthly" ? "Banner Home: Mensal ON" : "Simular Banner Mensal"}
            </button>
            <button
              type="button"
              className={`retro-debug-btn ${debugBannerSim === "annual" ? "active" : ""}`}
              onClick={() => toggleDebugBanner("annual")}
            >
              {debugBannerSim === "annual" ? "Banner Home: Anual ON" : "Simular Banner Anual"}
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <p className="retrospectives-empty">Carregando retrospectivas...</p>
      ) : items.length === 0 ? (
        <StateView
          variant="empty"
          icon={<Ph.Clock size={32} weight="bold" />}
          title="Nenhuma retrospectiva gerada ainda."
          description="Suas retrospectivas mensais chegam todo dia 1º e a anual em dezembro."
        />
      ) : (
        <div className="retrospectives-grid">
          {items.map((item) => (
            <button
              key={`${item.periodType}-${item.periodKey}`}
              type="button"
              className="retrospective-history-card"
              onClick={() => handleOpenItem(item)}
            >
              <span className="retro-card-type">
                {item.periodType === "annual" ? "ANUAL" : "MENSAL"}
              </span>
              <strong>{item.periodLabel}</strong>
              <span className="retro-card-status">
                {item.seenAt ? "Vista" : "Nova"}
              </span>
            </button>
          ))}
        </div>
      )}

      {activePayload && (
        <RetrospectiveStories
          payload={activePayload}
          onClose={() => setActivePayload(null)}
        />
      )}
    </section>
  );
}
