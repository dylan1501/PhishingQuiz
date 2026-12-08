import { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getRemoteQuizConfig,
  startRemoteQuickQuiz,
  startRemoteQuiz,
  startRemoteQuizForTeam,
  TEAM_OPTIONS,
} from "../apiClient";
import { LoadingScreen } from "../components/LoadingScreen";
import type { QuizSessionPayload } from "../types";

type EntrySettings = {
  requireInfo: boolean;
  requireTeam: boolean;
};

// Không tải được cấu hình thì giữ luồng mặc định: chọn đội, không bắt buộc thông tin cá nhân.
const fallbackSettings: EntrySettings = { requireInfo: false, requireTeam: true };

function getQuizPath(quizStart: QuizSessionPayload) {
  return `/quiz/questions/1?session=${encodeURIComponent(quizStart.session.id ?? "")}`;
}

function getStartErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Không khởi tạo được bài thi.";
}

export function ParticipantPage() {
  const [settings, setSettings] = useState<EntrySettings | null>(null);
  const [team, setTeam] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  // Admin tắt cả chọn đội lẫn thông tin cá nhân → vào bài ngay. `replace` để nút Back không quay
  // lại màn này (sẽ tự mở thêm một phiên mới).
  async function startQuickQuiz(isActive: () => boolean) {
    setError("");
    try {
      const quizStart = await startRemoteQuickQuiz();
      if (isActive()) {
        navigate(getQuizPath(quizStart), { replace: true, state: { quizStart } });
      }
    } catch (startError) {
      if (isActive()) {
        setError(getStartErrorMessage(startError));
      }
    }
  }

  useEffect(() => {
    let active = true;
    const isActive = () => active;
    getRemoteQuizConfig()
      .then(
        (config): EntrySettings => ({
          requireInfo: config.requireParticipantInfo,
          // Server cũ chưa có trường này → coi như vẫn bật chọn đội.
          requireTeam: config.requireTeamSelection !== false,
        }),
      )
      .catch(() => fallbackSettings)
      .then((nextSettings) => {
        if (!active) {
          return;
        }
        setSettings(nextSettings);
        // Chỉ mở phiên sau khi đã có cấu hình và effect còn hiệu lực, nên StrictMode chạy effect
        // hai lần cũng không tạo hai phiên.
        if (!nextSettings.requireTeam && !nextSettings.requireInfo) {
          void startQuickQuiz(isActive);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  if (!settings) {
    return <LoadingScreen label="Đang tải cấu hình bài thi" />;
  }

  const { requireInfo, requireTeam } = settings;

  if (!requireTeam && !requireInfo) {
    if (!error) {
      return <LoadingScreen label="Đang khởi tạo bài thi" />;
    }
    return (
      <section className="content-card form-card participant-card">
        <h2>Chưa vào được bài thi</h2>
        <div className="stack participant-form">
          <div className="notice notice-error">{error}</div>
          <button type="button" className="button button-primary" onClick={() => void startQuickQuiz(() => true)}>
            Thử lại
          </button>
        </div>
      </section>
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (requireTeam && !TEAM_OPTIONS.includes(team)) {
      setError("Vui lòng chọn đội liên minh của bạn.");
      return;
    }
    if (requireInfo) {
      if (!fullName.trim()) {
        setError("Vui lòng nhập tên của bạn.");
        return;
      }
      if (!email.trim()) {
        setError("Vui lòng nhập email của bạn.");
        return;
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        setError("Email không hợp lệ.");
        return;
      }
    }
    setSubmitting(true);
    setError("");
    try {
      // Có chọn đội: server tự đánh số "Người chơi N" và mở phiên trong cùng một request.
      // Tắt chọn đội: tạo người tham gia theo tên/email rồi mở phiên.
      const quizStart = requireTeam
        ? await startRemoteQuizForTeam(team, requireInfo ? fullName : undefined, requireInfo ? email : undefined)
        : await startRemoteQuiz(fullName.trim(), email.trim());
      navigate(getQuizPath(quizStart), {
        state: { quizStart },
      });
    } catch (remoteError) {
      setError(getStartErrorMessage(remoteError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="content-card form-card participant-card">
      <h2>{requireInfo ? "Thông tin người tham gia" : "Thông tin đội liên minh"}</h2>
      <form className="stack participant-form" onSubmit={onSubmit}>
        {requireInfo && (
          <>
            <label>
              Tên của bạn
              <input
                type="text"
                value={fullName}
                onChange={(event) => {
                  setFullName(event.target.value);
                  setError("");
                }}
                placeholder="Nhập tên đầy đủ"
                required
              />
            </label>
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setError("");
                }}
                placeholder="Nhập email của bạn"
                required
              />
            </label>
          </>
        )}
        {requireTeam && (
          <div>
            <label style={{ fontSize: "14px", color: "var(--text-secondary)" }}>Chọn đội liên minh</label>
            <div className="team-grid" role="radiogroup" aria-label="Chọn đội liên minh">
              {TEAM_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={team === option}
                  className={`team-option ${team === option ? "team-option-active" : ""}`}
                  onClick={() => {
                    setTeam(option);
                    setError("");
                  }}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && <div className="notice notice-error">{error}</div>}
        <button type="submit" className="button button-primary" disabled={submitting || (requireTeam && !team)}>
          {submitting ? "Đang khởi tạo..." : "Bắt đầu làm bài"}
        </button>
      </form>
    </section>
  );
}
