import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AdminAttemptsPage } from "./pages/AdminAttemptsPage";
import { AdminDashboardPage } from "./pages/AdminDashboardPage";
import { AdminLoginPage } from "./pages/AdminLoginPage";
import { AdminParticipantsPage } from "./pages/AdminParticipantsPage";
import { AdminQuestionsPage } from "./pages/AdminQuestionsPage";
import { HomePage } from "./pages/HomePage";
import { LeaderboardPage } from "./pages/LeaderboardPage";
import { ParticipantPage } from "./pages/ParticipantPage";
import { QuizPage } from "./pages/QuizPage";
import { ResultPage } from "./pages/ResultPage";
import { getRemoteAdminStatus } from "./apiClient";
import { AppearanceProvider, useAppearance } from "./appearance";
import { AdminNav } from "./components/AdminNav";
import { LoadingScreen } from "./components/LoadingScreen";
import { ChristmasLights, Snowfall } from "./components/SeasonalDecor";

type ThemeMode = "dark" | "light";

function useAdminAuthenticated() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    getRemoteAdminStatus()
      .then((status) => {
        if (active) {
          setAuthenticated(status.authenticated);
        }
      })
      .catch(() => {
        if (active) {
          setAuthenticated(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return authenticated;
}

function AdminAuthPending() {
  return <LoadingScreen label="Đang kiểm tra phiên đăng nhập" />;
}

function Layout() {
  const location = useLocation();
  const adminView = location.pathname.startsWith("/admin");
  // Trang chủ, màn nhập thông tin và bảng xếp hạng không hiện site-nav.
  const hideSiteNav = ["/", "/quiz/start", "/leaderboard"].includes(location.pathname);
  const quizTakingView = location.pathname.startsWith("/quiz/questions");
  // Trang ngân hàng câu hỏi có bảng rộng → dùng toàn bộ chiều rộng màn hình.
  const wideView = location.pathname.startsWith("/admin/questions");
  // Trang chủ phải vừa một màn hình để thấy nút "Bắt đầu thử thách" mà không cần cuộn.
  const homeView = location.pathname === "/";
  const [themeMode, setThemeMode] = useState<ThemeMode>("light");
  const { appearance } = useAppearance();
  const christmas = appearance.theme === "christmas";

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
  }, [themeMode]);

  // Thanh admin đi kèm header trong cùng một khối sticky nên không cần bù chiều cao header.
  const showAdminNav = adminView && !["/admin", "/admin/login"].includes(location.pathname);

  return (
    <div
      className={`app-shell ${quizTakingView ? "quiz-taking-shell" : ""} ${wideView ? "app-shell-wide" : ""} ${
        homeView ? "app-shell-home" : ""
      }`}
    >
      {christmas && appearance.effects && <Snowfall tone={themeMode} />}
      {!quizTakingView && (
        <div className="top-sticky">
          <header className="site-header">
            <NavLink to="/" className="brand">
              Thợ săn Phishing
            </NavLink>
            <div className="header-actions">
              {!adminView && !hideSiteNav && (
                <nav className="site-nav">
                  <NavLink to="/leaderboard">Bảng xếp hạng</NavLink>
                  <NavLink to="/quiz/start">Làm bài quiz</NavLink>
                </nav>
              )}
              <button
                type="button"
                className={`theme-toggle theme-toggle-${themeMode}`}
                onClick={() => setThemeMode((currentMode) => (currentMode === "dark" ? "light" : "dark"))}
                aria-label={`Đổi sang giao diện ${themeMode === "dark" ? "Light" : "Dark"}`}
                aria-pressed={themeMode === "light"}
              >
                <span className="theme-toggle-track" aria-hidden="true">
                  <span className="theme-toggle-thumb">
                    {themeMode === "dark" ? "☾" : "☀"}
                  </span>
                </span>
              </button>
            </div>
            {christmas && <ChristmasLights animated={appearance.effects} />}
          </header>
          {showAdminNav && (
            <div className="admin-nav-layer">
              <AdminNav />
            </div>
          )}
        </div>
      )}
      <main
        className={`page-shell ${quizTakingView ? "quiz-taking-page" : ""} ${
          ["/quiz/start", "/admin/login", "/quiz/result"].includes(location.pathname)
            ? "page-shell-centered"
            : ""
        }`}
      >
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/quiz/start" element={<ParticipantPage />} />
          <Route path="/quiz/questions/:index" element={<QuizPage />} />
          <Route path="/quiz/result" element={<ResultPage />} />
          <Route path="/leaderboard" element={<LeaderboardPage />} />
          <Route path="/admin" element={<AdminIndexRedirect />} />
          <Route path="/admin/login" element={<AdminLoginPage />} />
          <Route path="/admin/dashboard" element={<AdminRoute><AdminDashboardPage /></AdminRoute>} />
          <Route path="/admin/participants" element={<AdminRoute><AdminParticipantsPage /></AdminRoute>} />
          <Route path="/admin/attempts" element={<AdminRoute><AdminAttemptsPage /></AdminRoute>} />
          <Route path="/admin/questions" element={<AdminRoute><AdminQuestionsPage /></AdminRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

// /admin: chưa đăng nhập → /admin/login, đã đăng nhập → /admin/participants.
function AdminIndexRedirect() {
  const authenticated = useAdminAuthenticated();

  if (authenticated === null) {
    return <AdminAuthPending />;
  }
  return <Navigate to={authenticated ? "/admin/participants" : "/admin/login"} replace />;
}

function AdminRoute({ children }: { children: React.ReactElement }) {
  const authenticated = useAdminAuthenticated();

  if (authenticated === null) {
    return <AdminAuthPending />;
  }

  if (!authenticated) {
    return <Navigate to="/admin/login" replace />;
  }
  return <div className="admin-content">{children}</div>;
}

export default function App() {
  return (
    <AppearanceProvider>
      <Layout />
    </AppearanceProvider>
  );
}
