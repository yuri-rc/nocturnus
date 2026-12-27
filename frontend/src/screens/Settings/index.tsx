import { useContext, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getApiBase } from "../../api/client";
import { ProfileContext } from "../../context/ProfileContext";
import { SettingsHub } from "./SettingsHub";
import { SettingsRadioSection } from "./SettingsRadioSection";
import { SettingsReleasesSection } from "./SettingsReleasesSection";
import { SettingsServerSection } from "./SettingsServerSection";
import "./styles.css";

type SettingsSection = "hub" | "radio" | "releases" | "server";

export function SettingsComponent() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { returnFromServerSettings } = useContext(ProfileContext);
  const fromProfile = searchParams.get("from") === "profile";
  const requestedSection = searchParams.get("section");

  const [section, setSection] = useState<SettingsSection>(() =>
    requestedSection === "server" ? "server" : "hub",
  );

  useEffect(() => {
    if (requestedSection === "server") {
      setSection("server");
    }
  }, [requestedSection]);

  const handleReturnToProfile = () => {
    setSearchParams({}, { replace: true });
    returnFromServerSettings();
    navigate("/");
  };

  return (
    <section className="settings-screen">
      {section === "hub" ? (
        <SettingsHub
          currentServerUrl={getApiBase()}
          onSelectRadio={() => setSection("radio")}
          onSelectReleases={() => setSection("releases")}
          onSelectServer={() => setSection("server")}
        />
      ) : section === "releases" ? (
        <SettingsReleasesSection onBack={() => setSection("hub")} />
      ) : section === "server" ? (
        <SettingsServerSection
          fromProfile={fromProfile}
          onBack={() =>
            fromProfile ? handleReturnToProfile() : setSection("hub")
          }
          onReturnToProfile={handleReturnToProfile}
        />
      ) : (
        <SettingsRadioSection onBack={() => setSection("hub")} />
      )}
    </section>
  );
}
