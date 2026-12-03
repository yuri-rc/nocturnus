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

interface ProfileContextType {
  activeProfile: UserProfile | null;
  isSelectorOpen: boolean;
  profileVersion: number;
  selectProfile: (profile: UserProfile) => void;
  clearActiveProfile: () => void;
  openProfileSelector: () => void;
  closeProfileSelector: () => void;
}

export const ProfileContext = createContext({} as ProfileContextType);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [activeProfile, setActiveProfile] = useState<UserProfile | null>(() =>
    getStoredProfile(),
  );
  const [isSelectorOpen, setIsSelectorOpen] = useState<boolean>(
    () => !getStoredProfile(),
  );
  const [profileVersion, setProfileVersion] = useState<number>(0);

  useEffect(() => {
    setOnUserNotFoundHandler(() => {
      setStoredProfile(null);
      setActiveProfile(null);
      setIsSelectorOpen(true);
    });
    return () => setOnUserNotFoundHandler(null);
  }, []);

  const selectProfile = useCallback((profile: UserProfile) => {
    setStoredProfile(profile);
    setActiveProfile(profile);
    setIsSelectorOpen(false);
    setProfileVersion((v) => v + 1);
  }, []);

  const clearActiveProfile = useCallback(() => {
    setStoredProfile(null);
    setActiveProfile(null);
    setIsSelectorOpen(true);
  }, []);

  const openProfileSelector = useCallback(() => {
    setIsSelectorOpen(true);
  }, []);

  const closeProfileSelector = useCallback(() => {
    if (getStoredProfile()) {
      setIsSelectorOpen(false);
    }
  }, []);

  return (
    <ProfileContext.Provider
      value={{
        activeProfile,
        isSelectorOpen,
        profileVersion,
        selectProfile,
        clearActiveProfile,
        openProfileSelector,
        closeProfileSelector,
      }}
    >
      {children}
    </ProfileContext.Provider>
  );
}
