import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getRemoteAppearance } from "./apiClient";
import { defaultAppearance, type Appearance, type SeasonalThemeId } from "./types";

/** Danh sách chủ đề hiển thị ở trang quản trị. Thêm chủ đề mới: thêm id vào SEASONAL_THEME_IDS,
 *  thêm một mục ở đây, rồi viết CSS theo :root[data-season="<id>"] và (nếu cần) hiệu ứng riêng. */
export const SEASONAL_THEMES: Array<{ id: SeasonalThemeId; label: string; description: string }> = [
  {
    id: "none",
    label: "Mặc định",
    description: "Giao diện xanh dương quen thuộc, không trang trí.",
  },
  {
    id: "christmas",
    label: "Giáng sinh",
    description: "Tuyết rơi, dây đèn trên header, mũ Noel trên logo và lời nhắc lừa đảo mùa lễ.",
  },
];

type AppearanceContextValue = {
  /** Giao diện đang hiển thị: bản xem trước của admin nếu có, không thì bản đã lưu. */
  appearance: Appearance;
  /** Giao diện đã lưu trên server, áp dụng cho mọi người chơi. */
  savedAppearance: Appearance;
  /** Xem trước một giao diện chỉ trên màn hình hiện tại; null để quay về bản đã lưu. */
  previewAppearance: (next: Appearance | null) => void;
  setSavedAppearance: (next: Appearance) => void;
};

const AppearanceContext = createContext<AppearanceContextValue>({
  appearance: defaultAppearance,
  savedAppearance: defaultAppearance,
  previewAppearance: () => undefined,
  setSavedAppearance: () => undefined,
});

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [savedAppearance, setSavedAppearance] = useState<Appearance>(defaultAppearance);
  const [preview, setPreview] = useState<Appearance | null>(null);
  const appearance = preview ?? savedAppearance;

  useEffect(() => {
    let active = true;
    getRemoteAppearance()
      .then((remoteAppearance) => {
        if (active) {
          setSavedAppearance(remoteAppearance);
        }
      })
      // Không tải được thì giữ giao diện mặc định, không chặn người chơi.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // CSS của từng chủ đề bám theo :root[data-season="..."], song song với data-theme (sáng/tối).
  useEffect(() => {
    const root = document.documentElement;
    if (appearance.theme === "none") {
      delete root.dataset.season;
    } else {
      root.dataset.season = appearance.theme;
    }
  }, [appearance.theme]);

  const value = useMemo<AppearanceContextValue>(
    () => ({ appearance, savedAppearance, previewAppearance: setPreview, setSavedAppearance }),
    [appearance, savedAppearance],
  );

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance() {
  return useContext(AppearanceContext);
}
