import { FormEvent, useEffect, useMemo, useState } from "react";
import { BarChart, LineChart, type ChartPoint } from "../components/charts";
import {
  getRemoteAttempts,
  getRemoteIntroVideo,
  getRemoteLeaderboard,
  getRemoteParticipants,
  getRemoteQuizConfig,
  getRemoteQuestions,
  saveAdminAppearance,
  saveAdminIntroVideo,
  saveRemoteQuizConfig,
  type AnswerBreakdown,
  type LeaderboardEntry,
} from "../apiClient";
import { SEASONAL_THEMES, useAppearance } from "../appearance";
import { IntroVideoLightbox, PlayIcon, rememberIntroVideo, YoutubeThumbnail } from "../components/IntroVideo";
import { INTRO_VIDEO_TITLE_MAX, INTRO_VIDEO_URL_MAX, parseYoutubeUrl } from "../types";
import type { Appearance, Attempt, IntroVideo, Participant, QuizConfig, QuizQuestion } from "../types";

type TimeGrouping = "hour" | "weekday";

// Thứ trong tuần theo múi giờ trình duyệt, bắt đầu từ Thứ 2 (JS getDay(): 0 = Chủ nhật).
const weekdayLabels = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const weekdayNames = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ Nhật"];

function groupParticipantsByTime(participants: Participant[], grouping: TimeGrouping): ChartPoint[] {
  if (grouping === "hour") {
    const counts = new Array<number>(24).fill(0);
    participants.forEach((participant) => {
      counts[new Date(participant.createdAt).getHours()] += 1;
    });
    return counts.map((value, hour) => ({
      label: `${hour}h`,
      detail: `${String(hour).padStart(2, "0")}:00 – ${String(hour).padStart(2, "0")}:59`,
      value,
    }));
  }

  const counts = new Array<number>(7).fill(0);
  participants.forEach((participant) => {
    counts[(new Date(participant.createdAt).getDay() + 6) % 7] += 1;
  });
  return counts.map((value, index) => ({ label: weekdayLabels[index], detail: weekdayNames[index], value }));
}

// Trục điểm 1..N (N = số câu lớn nhất từng thi, tối thiểu 10); thêm cột 0 khi thực sự có lượt 0 điểm.
function groupAttemptsByScore(attempts: Attempt[]): ChartPoint[] {
  const maxScore = Math.max(10, ...attempts.map((attempt) => attempt.totalQuestions));
  const counts = new Array<number>(maxScore + 1).fill(0);
  attempts.forEach((attempt) => {
    counts[Math.min(maxScore, Math.max(0, attempt.score))] += 1;
  });
  const firstScore = counts[0] > 0 ? 0 : 1;
  return counts
    .map((value, score) => ({ label: String(score), detail: `${score} điểm`, value }))
    .slice(firstScore);
}

// Chọn chủ đề là xem trước ngay trên màn hình admin; chỉ khi bấm Lưu mới áp dụng cho mọi người chơi.
function AppearanceSettingsCard() {
  const { savedAppearance, previewAppearance, setSavedAppearance } = useAppearance();
  const [draft, setDraft] = useState<Appearance | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const current = draft ?? savedAppearance;
  const dirty =
    draft !== null && (draft.theme !== savedAppearance.theme || draft.effects !== savedAppearance.effects);

  // Rời trang khi chưa lưu thì bỏ bản xem trước, quay về giao diện đã lưu.
  useEffect(() => () => previewAppearance(null), [previewAppearance]);

  function updateDraft(next: Appearance) {
    setDraft(next);
    previewAppearance(next);
    setMessage("");
  }

  function discardDraft() {
    setDraft(null);
    previewAppearance(null);
    setMessage("");
  }

  async function saveAppearance() {
    setSaving(true);
    try {
      const saved = await saveAdminAppearance(current);
      setSavedAppearance(saved);
      setDraft(null);
      previewAppearance(null);
      const label = SEASONAL_THEMES.find((theme) => theme.id === saved.theme)?.label ?? saved.theme;
      setMessage(`Đã áp dụng giao diện “${label}” cho mọi người chơi (hiệu ứng động: ${saved.effects ? "bật" : "tắt"}).`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không lưu được giao diện.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="content-card quiz-config-card appearance-card">
      <div>
        <p className="eyebrow">Giao Diện & Hiệu Ứng</p>
        <h3>Chủ đề theo mùa lễ hội</h3>
        <p className="appearance-card-text">
          Áp dụng cho trang chủ, màn làm bài và bảng xếp hạng. Chọn một chủ đề để xem trước ngay trên màn hình này, bấm
          Lưu để áp dụng cho mọi người chơi. Màn hình đang mở sẵn sẽ đổi sau khi tải lại trang.
        </p>
      </div>
      <div className="quiz-config-form appearance-form">
        <div className="appearance-options" role="radiogroup" aria-label="Chủ đề giao diện">
          {SEASONAL_THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={current.theme === theme.id}
              className={`appearance-option ${current.theme === theme.id ? "appearance-option-active" : ""}`}
              onClick={() => updateDraft({ ...current, theme: theme.id })}
            >
              <span className={`appearance-swatch appearance-swatch-${theme.id}`} aria-hidden="true" />
              <strong>{theme.label}</strong>
              <span className="appearance-option-text">{theme.description}</span>
            </button>
          ))}
        </div>
        <label className="admin-check-row config-toggle">
          <input
            type="checkbox"
            checked={current.effects}
            onChange={(event) => updateDraft({ ...current, effects: event.target.checked })}
          />
          <span>Hiệu ứng động (tuyết rơi, đèn nhấp nháy)</span>
        </label>
        <div className="appearance-actions">
          <button
            type="button"
            className="button button-primary"
            disabled={!dirty || saving}
            onClick={() => void saveAppearance()}
          >
            {saving ? "Đang lưu..." : "Lưu giao diện"}
          </button>
          {dirty && (
            <button type="button" className="button button-ghost" disabled={saving} onClick={discardDraft}>
              Hoàn tác
            </button>
          )}
        </div>
        {dirty && (
          <span className="quiz-config-message quiz-config-warning">
            Đang xem trước trên màn hình của bạn — người chơi chưa thấy thay đổi cho tới khi bấm Lưu.
          </span>
        )}
        {message && <span className="quiz-config-message">{message}</span>}
      </div>
    </div>
  );
}

// Video YouTube giới thiệu ở góc phải dưới trang chủ: bật/tắt, đổi link, đổi tiêu đề, xem thử trước khi lưu.
function IntroVideoSettingsCard() {
  const [saved, setSaved] = useState<IntroVideo | null>(null);
  const [draft, setDraft] = useState<IntroVideo | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    let active = true;
    getRemoteIntroVideo()
      .then((value) => {
        if (active) {
          setSaved(value);
        }
      })
      .catch((error) => {
        if (active) {
          setLoadError(error instanceof Error ? error.message : "Không tải được cài đặt video giới thiệu.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  if (!saved) {
    return (
      <div className="content-card quiz-config-card intro-video-settings">
        <div>
          <p className="eyebrow">Video Giới Thiệu</p>
          <h3>Video YouTube trên trang chủ</h3>
          <p className="appearance-card-text">{loadError || "Đang tải cài đặt..."}</p>
        </div>
      </div>
    );
  }

  const current = draft ?? saved;
  const parsed = parseYoutubeUrl(current.url);
  const urlProblem = current.url.trim()
    ? parsed
      ? ""
      : "Link chưa đúng định dạng YouTube (youtu.be/..., youtube.com/watch?v=..., /shorts/...)."
    : current.enabled
      ? "Cần nhập link YouTube để bật hiển thị."
      : "";
  const dirty =
    draft !== null &&
    (draft.enabled !== saved.enabled ||
      draft.url.trim() !== saved.url ||
      draft.title.replace(/\s+/g, " ").trim() !== saved.title);
  const previewVideo = parsed
    ? { ...parsed, title: current.title.replace(/\s+/g, " ").trim() || "Bấm để xem video" }
    : null;

  function updateDraft(next: IntroVideo) {
    setDraft(next);
    setMessage("");
  }

  async function saveIntroVideo() {
    setSaving(true);
    try {
      const next = await saveAdminIntroVideo(current);
      rememberIntroVideo(next);
      setSaved(next);
      setDraft(null);
      setMessage(
        next.enabled
          ? "Đã lưu. Trang chủ đang hiện video giới thiệu ở góc phải dưới."
          : "Đã lưu. Video giới thiệu đang ẩn khỏi trang chủ.",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không lưu được video giới thiệu.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="content-card quiz-config-card intro-video-settings">
      <div>
        <p className="eyebrow">Video Giới Thiệu</p>
        <h3>Video YouTube trên trang chủ</h3>
        <p className="appearance-card-text">
          Hiện ảnh xem trước ở góc phải dưới trang chủ; người chơi bấm vào để xem video trong cửa sổ nổi. Khung tự chọn
          cỡ vừa phần trống (rộng 240–400px) để không che tiêu đề, video và nút “Bắt đầu thử thách”. Màn hình không đủ
          chỗ (điện thoại, cửa sổ nhỏ) sẽ hiện nút “Xem video giới thiệu” cạnh nút bắt đầu.
        </p>
      </div>
      <div className="quiz-config-form intro-video-form">
        <label className="admin-check-row config-toggle">
          <input
            type="checkbox"
            checked={current.enabled}
            onChange={(event) => updateDraft({ ...current, enabled: event.target.checked })}
          />
          <span>Hiện video giới thiệu trên trang chủ</span>
        </label>
        <label className="intro-video-field">
          Link YouTube
          <input
            type="url"
            inputMode="url"
            placeholder="https://youtu.be/..."
            maxLength={INTRO_VIDEO_URL_MAX}
            value={current.url}
            aria-invalid={urlProblem ? true : undefined}
            onChange={(event) => updateDraft({ ...current, url: event.target.value })}
          />
        </label>
        <label className="intro-video-field">
          Tiêu đề hiển thị
          <input
            type="text"
            placeholder="Hướng dẫn trải nghiệm"
            maxLength={INTRO_VIDEO_TITLE_MAX}
            value={current.title}
            onChange={(event) => updateDraft({ ...current, title: event.target.value })}
          />
        </label>
        {urlProblem && <span className="quiz-config-message quiz-config-warning">{urlProblem}</span>}
        {previewVideo && (
          <div className="intro-video-admin-preview">
            <button
              type="button"
              className="intro-video-admin-thumb"
              onClick={() => setPreviewing(true)}
              aria-label="Xem thử video"
            >
              <YoutubeThumbnail videoId={previewVideo.videoId} />
              <span className="intro-video-play" aria-hidden="true">
                <PlayIcon />
              </span>
            </button>
            <div className="intro-video-admin-meta">
              <strong>{previewVideo.title}</strong>
              <span>
                Mã video {previewVideo.videoId}
                {previewVideo.start > 0 &&
                  ` · bắt đầu từ ${Math.floor(previewVideo.start / 60)}:${String(previewVideo.start % 60).padStart(2, "0")}`}
              </span>
              <button type="button" className="button button-small" onClick={() => setPreviewing(true)}>
                Xem thử
              </button>
            </div>
          </div>
        )}
        <div className="appearance-actions">
          <button
            type="button"
            className="button button-primary"
            disabled={!dirty || saving || Boolean(urlProblem)}
            onClick={() => void saveIntroVideo()}
          >
            {saving ? "Đang lưu..." : "Lưu video giới thiệu"}
          </button>
          {dirty && (
            <button
              type="button"
              className="button button-ghost"
              disabled={saving}
              onClick={() => {
                setDraft(null);
                setMessage("");
              }}
            >
              Hoàn tác
            </button>
          )}
        </div>
        {dirty && !urlProblem && (
          <span className="quiz-config-message quiz-config-warning">Có thay đổi chưa lưu — bấm Lưu để áp dụng.</span>
        )}
        {message && <span className="quiz-config-message">{message}</span>}
      </div>
      {previewing && previewVideo && <IntroVideoLightbox video={previewVideo} onClose={() => setPreviewing(false)} />}
    </div>
  );
}

export function AdminDashboardPage() {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [activeQuestions, setActiveQuestions] = useState<QuizQuestion[]>([]);
  const [quizConfig, setQuizConfig] = useState<QuizConfig>({
    questionCount: 10,
    passScore: 4,
    phishingCount: 5,
    singleAttemptPerEmail: false,
    requireParticipantInfo: false,
    requireTeamSelection: true,
    updatedAt: new Date(0).toISOString(),
  });
  const [questionCountInput, setQuestionCountInput] = useState(String(quizConfig.questionCount));
  const [passScoreInput, setPassScoreInput] = useState(String(quizConfig.passScore));
  const [phishingCountInput, setPhishingCountInput] = useState(String(quizConfig.phishingCount));
  const [singleAttemptInput, setSingleAttemptInput] = useState(quizConfig.singleAttemptPerEmail);
  const [requireParticipantInfoInput, setRequireParticipantInfoInput] = useState(quizConfig.requireParticipantInfo);
  const [requireTeamSelectionInput, setRequireTeamSelectionInput] = useState(quizConfig.requireTeamSelection);
  const [answerBreakdown, setAnswerBreakdown] = useState<AnswerBreakdown | null>(null);
  const [configMessage, setConfigMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [timeGrouping, setTimeGrouping] = useState<TimeGrouping>("hour");
  const participantsOverTime = useMemo(
    () => groupParticipantsByTime(participants, timeGrouping),
    [participants, timeGrouping],
  );
  const scoreDistribution = useMemo(() => groupAttemptsByScore(attempts), [attempts]);
  const fastestAttempt = attempts.length
    ? Math.min(...attempts.map((attempt) => attempt.durationSeconds))
    : 0;
  const bestAttempt = attempts.length
    ? attempts.reduce((best, attempt) => {
        if (!best) {
          return attempt;
        }
        if (attempt.score > best.score) {
          return attempt;
        }
        if (attempt.score === best.score && attempt.durationSeconds < best.durationSeconds) {
          return attempt;
        }
        return best;
      }, attempts[0])
    : null;
  const averageScore =
    attempts.length === 0
      ? 0
      : (
          attempts.reduce((total, attempt) => total + attempt.score, 0) / attempts.length
        ).toFixed(1);
  const averageAccuracy =
    attempts.length === 0
      ? 0
      : Math.round(
          (attempts.reduce(
            (total, attempt) => total + attempt.score / attempt.totalQuestions,
            0,
          ) /
            attempts.length) *
            100,
        );

  useEffect(() => {
    let active = true;
    Promise.all([
      getRemoteAttempts(),
      getRemoteParticipants(),
      getRemoteLeaderboard(),
      getRemoteQuestions(),
      getRemoteQuizConfig(),
    ])
      .then(([remoteAttempts, remoteParticipants, remoteLeaderboard, remoteQuestions, remoteQuizConfig]) => {
        if (active) {
          setAttempts(remoteAttempts);
          setParticipants(remoteParticipants);
          setLeaderboard(remoteLeaderboard);
          setActiveQuestions(remoteQuestions);
          setQuizConfig(remoteQuizConfig);
          setQuestionCountInput(String(remoteQuizConfig.questionCount));
          setPassScoreInput(String(remoteQuizConfig.passScore));
          setPhishingCountInput(String(remoteQuizConfig.phishingCount));
          setSingleAttemptInput(remoteQuizConfig.singleAttemptPerEmail);
          setRequireParticipantInfoInput(remoteQuizConfig.requireParticipantInfo);
          setRequireTeamSelectionInput(remoteQuizConfig.requireTeamSelection);
          setAnswerBreakdown(remoteQuizConfig.answerBreakdown ?? null);
        }
      })
      .catch((error) => {
        setLoadError(error instanceof Error ? error.message : "Không tải được dữ liệu dashboard.");
      });
    return () => {
      active = false;
    };
  }, []);

  async function saveQuestionCount(event: FormEvent) {
    event.preventDefault();
    const parsedQuestionCount = Number(questionCountInput);
    const parsedPassScore = Number(passScoreInput);
    const parsedPhishingCount = Number(phishingCountInput);
    if (parsedPassScore > parsedQuestionCount) {
      setConfigMessage("Số câu cần đúng không được lớn hơn số câu mỗi lượt thi.");
      return;
    }
    if (parsedPhishingCount > parsedQuestionCount) {
      setConfigMessage("Số câu Phishing không được lớn hơn số câu mỗi lượt thi.");
      return;
    }
    try {
      const nextConfig = await saveRemoteQuizConfig(
        parsedQuestionCount,
        parsedPassScore,
        parsedPhishingCount,
        singleAttemptInput,
        requireParticipantInfoInput,
        requireTeamSelectionInput,
      );
      setQuizConfig(nextConfig);
      setQuestionCountInput(String(nextConfig.questionCount));
      setPassScoreInput(String(nextConfig.passScore));
      setPhishingCountInput(String(nextConfig.phishingCount));
      setSingleAttemptInput(nextConfig.singleAttemptPerEmail);
      setRequireParticipantInfoInput(nextConfig.requireParticipantInfo);
      setRequireTeamSelectionInput(nextConfig.requireTeamSelection);
      setConfigMessage(
        `Đã lưu: ${nextConfig.questionCount} câu mỗi lượt (${nextConfig.phishingCount} Phishing / ${nextConfig.questionCount - nextConfig.phishingCount} An toàn), cần đúng ít nhất ${nextConfig.passScore} câu. Mỗi email 1 lần: ${nextConfig.singleAttemptPerEmail ? "bật" : "tắt"}. Chọn đội liên minh: ${nextConfig.requireTeamSelection ? "bật" : "tắt"}. Yêu cầu thông tin người tham gia: ${nextConfig.requireParticipantInfo ? "bật" : "tắt"}.`,
      );
    } catch (error) {
      setConfigMessage(error instanceof Error ? error.message : "Không lưu được cấu hình bài thi.");
    }
  }

  return (
    <section className="stack admin-dashboard-stack">
      <div className="admin-page-heading-sticky">
        <div>
          <p className="eyebrow">Bảng Điều Khiển</p>
          <h2>Toàn cảnh hoạt động của Thợ săn Phishing</h2>
        </div>
      </div>
      <div className="content-card admin-hero-card">
        <div className="fish-school" aria-hidden="true">
          <span className="fish fish-one" />
          <span className="fish fish-two" />
          <span className="fish fish-three" />
          <span className="fish fish-four" />
          <span className="fish fish-five" />
        </div>
        <img
          src="/assets/illustrations/shield-scan.svg"
          alt="Minh họa bảng điều khiển"
          className="admin-hero-illustration"
        />
      </div>
      {loadError && <div className="notice notice-error">{loadError}</div>}
      <div className="content-card quiz-config-card">
        <div>
          <p className="eyebrow">Cấu Hình Bài Thi</p>
          <h3>Số câu hỏi và ngưỡng hoàn thành</h3>
        </div>
        <form className="quiz-config-form" onSubmit={saveQuestionCount}>
          <label>
            Số câu mỗi lượt
            <input
              type="number"
              min={1}
              max={Math.max(activeQuestions.length, 1)}
              value={questionCountInput}
              onChange={(event) => {
                setQuestionCountInput(event.target.value);
                setConfigMessage("");
              }}
            />
          </label>
          <label>
            Số câu cần đúng
            <input
              type="number"
              min={1}
              max={Math.max(Number(questionCountInput) || 1, 1)}
              value={passScoreInput}
              onChange={(event) => {
                setPassScoreInput(event.target.value);
                setConfigMessage("");
              }}
            />
          </label>
          <label>
            Số câu Phishing
            <input
              type="number"
              min={0}
              max={Math.max(Number(questionCountInput) || 1, 1)}
              value={phishingCountInput}
              onChange={(event) => {
                setPhishingCountInput(event.target.value);
                setConfigMessage("");
              }}
            />
          </label>
          <label className="admin-check-row config-toggle">
            <input
              type="checkbox"
              checked={singleAttemptInput}
              onChange={(event) => {
                setSingleAttemptInput(event.target.checked);
                setConfigMessage("");
              }}
            />
            <span>Mỗi email chỉ được làm bài 1 lần</span>
          </label>
          <label className="admin-check-row config-toggle">
            <input
              type="checkbox"
              checked={requireTeamSelectionInput}
              onChange={(event) => {
                setRequireTeamSelectionInput(event.target.checked);
                setConfigMessage("");
              }}
            />
            <span>Người chơi chọn đội liên minh trước khi vào bài</span>
          </label>
          <label className="admin-check-row config-toggle">
            <input
              type="checkbox"
              checked={requireParticipantInfoInput}
              onChange={(event) => {
                setRequireParticipantInfoInput(event.target.checked);
                setConfigMessage("");
              }}
            />
            <span>Yêu cầu người chơi điền email & thông tin cá nhân</span>
          </label>
          <button type="submit" className="button button-primary">
            Lưu cấu hình
          </button>
          <span className="quiz-config-hint">
            Mỗi đề: {quizConfig.phishingCount} câu Phishing / {quizConfig.questionCount - quizConfig.phishingCount} câu
            An toàn, cần đúng {quizConfig.passScore}/{quizConfig.questionCount}.
            {answerBreakdown && (
              <>
                {" "}
                Ngân hàng đang bật: {answerBreakdown.phishing} Phishing, {answerBreakdown.legitimate} An toàn.
              </>
            )}
          </span>
          {answerBreakdown &&
            (answerBreakdown.phishing < quizConfig.phishingCount ||
              answerBreakdown.legitimate < quizConfig.questionCount - quizConfig.phishingCount) && (
              <span className="quiz-config-message quiz-config-warning">
                Ngân hàng không đủ câu cho tỉ lệ này — phần thiếu sẽ được bù bằng loại câu còn lại.
              </span>
            )}
          {!requireTeamSelectionInput && (
            <span className="quiz-config-message quiz-config-warning">
              {requireParticipantInfoInput
                ? "Tắt chọn đội: người chơi chỉ điền tên, email rồi vào bài."
                : "Tắt chọn đội: bấm “Bắt đầu thử thách” là vào bài ngay."}{" "}
              Lượt thi không có đội sẽ không được tính trên bảng xếp hạng đội.
            </span>
          )}
          {configMessage && <span className="quiz-config-message">{configMessage}</span>}
        </form>
      </div>
      <AppearanceSettingsCard />
      <IntroVideoSettingsCard />
      <div className="dashboard-grid">
        <article className="content-card dashboard-metric-card">
          <span>Tổng lượt thi</span>
          <strong>{attempts.length}</strong>
        </article>
        <article className="content-card dashboard-metric-card">
          <span>Số người tham gia</span>
          <strong>{participants.length}</strong>
        </article>
        <article className="content-card dashboard-metric-card">
          <span>Điểm trung bình</span>
          <strong>{averageScore}</strong>
        </article>
        <article className="content-card dashboard-metric-card">
          <span>Người dẫn đầu</span>
          <strong>{leaderboard[0]?.participant?.fullName ?? "Chưa có dữ liệu"}</strong>
        </article>
      </div>
      <div className="dashboard-charts-grid">
        <article className="content-card chart-card">
          <div className="chart-card-heading">
            <div>
              <p className="eyebrow">Người Tham Gia</p>
              <h3>Số người tham gia theo thời gian</h3>
            </div>
            <div className="segmented-control" role="group" aria-label="Nhóm theo">
              <button
                type="button"
                aria-pressed={timeGrouping === "hour"}
                onClick={() => setTimeGrouping("hour")}
              >
                Giờ trong ngày
              </button>
              <button
                type="button"
                aria-pressed={timeGrouping === "weekday"}
                onClick={() => setTimeGrouping("weekday")}
              >
                Ngày trong tuần
              </button>
            </div>
          </div>
          <LineChart
            points={participantsOverTime}
            unit="người"
            labelHeader={timeGrouping === "hour" ? "Khung giờ" : "Thứ"}
            ariaLabel={`Biểu đồ đường số người tham gia theo ${timeGrouping === "hour" ? "giờ trong ngày" : "ngày trong tuần"}`}
          />
        </article>
        <article className="content-card chart-card">
          <div className="chart-card-heading">
            <div>
              <p className="eyebrow">Kết Quả</p>
              <h3>Phân bố kết quả theo điểm</h3>
            </div>
          </div>
          <BarChart
            points={scoreDistribution}
            unit="lượt thi"
            labelHeader="Điểm"
            ariaLabel="Biểu đồ cột phân bố số lượt thi theo điểm"
          />
        </article>
      </div>
      <div className="admin-insight-grid">
        <article className="content-card admin-insight-card">
          <p className="eyebrow">Insight Nhanh</p>
          <h3>Tỷ lệ nhận diện trung bình</h3>
          <strong className="admin-highlight">{averageAccuracy}%</strong>
        </article>
        <article className="content-card admin-insight-card">
          <p className="eyebrow">Tốc Độ Tốt Nhất</p>
          <h3>Lượt thi nhanh nhất</h3>
          <strong className="admin-highlight">
            {fastestAttempt ? `${fastestAttempt}s` : "Chưa có dữ liệu"}
          </strong>
        </article>
        <article className="content-card admin-insight-card">
          <p className="eyebrow">Mức Điểm Cao Nhất</p>
          <h3>Điểm tốt nhất</h3>
          <strong className="admin-highlight">
            {bestAttempt ? `${bestAttempt.score}/${bestAttempt.totalQuestions}` : "Chưa có dữ liệu"}
          </strong>
        </article>
      </div>
    </section>
  );
}
