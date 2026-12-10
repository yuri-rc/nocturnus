import {
  createContext,
  ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";
import {
  getStoredProfile,
  setOnUserNotFoundHandler,
  setStoredProfile,
  UserProfile,
} from "../api/client";
import { clearQueryCache } from "../data/queryCache";

interface ProfileContextType {
  activeProfile: UserProfile | null;
  isSelectorOpen: boolean;
  isConfiguringServer: boolean;
  profileVersion: number;
  selectProfile: (profile: UserProfile) => void;
  clearActiveProfile: () => void;
  openProfileSelector: () => void;
  closeProfileSelector: () => void;
  openServerSettingsFromSelector: () => void;
  returnFromServerSettings: () => void;
}

export const ProfileContext = createContext({} as ProfileContextType);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [activeProfile, setActiveProfile] = useState<UserProfile | null>(() =>
    getStoredProfile(),
  );
  const [isSelectorOpen, setIsSelectorOpen] = useState<boolean>(
    () => !getStoredProfile(),
  );
  const [isConfiguringServer, setIsConfiguringServer] = useState<boolean>(false);
  const [profileVersion, setProfileVersion] = useState<number>(0);

  useEffect(() => {
    setOnUserNotFoundHandler(() => {
      clearQueryCache();
      setStoredProfile(null);
      setActiveProfile(null);
      setIsSelectorOpen(true);
    });
    return () => setOnUserNotFoundHandler(null);
  }, []);

  const selectProfile = useCallback((profile: UserProfile) => {
    clearQueryCache();
    setStoredProfile(profile);
    setActiveProfile(profile);
    setIsConfiguringServer(false);
    setIsSelectorOpen(false);
    setProfileVersion((v) => v + 1);
  }, []);

  const clearActiveProfile = useCallback(() => {
    clearQueryCache();
    setStoredProfile(null);
    setActiveProfile(null);
    setIsConfiguringServer(false);
    setIsSelectorOpen(true);
  }, []);

  const openProfileSelector = useCallback(() => {
    setIsConfiguringServer(false);
    setIsSelectorOpen(true);
  }, []);

  const closeProfileSelector = useCallback(() => {
    if (getStoredProfile()) {
      setIsConfiguringServer(false);
      setIsSelectorOpen(false);
    }
  }, []);

  const openServerSettingsFromSelector = useCallback(() => {
    setIsConfiguringServer(true);
  }, []);

  const returnFromServerSettings = useCallback(() => {
    setIsConfiguringServer(false);
    setIsSelectorOpen(true);
  }, []);

  return (
    <ProfileContext.Provider
      value={{
        activeProfile,
        isSelectorOpen,
        isConfiguringServer,
        profileVersion,
        selectProfile,
        clearActiveProfile,
        openProfileSelector,
        closeProfileSelector,
        openServerSettingsFromSelector,
        returnFromServerSettings,
      }}
    >
      {children}
    </ProfileContext.Provider>
  );
}
