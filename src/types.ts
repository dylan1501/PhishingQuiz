export type AnswerOption = "phishing" | "legitimate";
export type DifficultyLevel = "none" | "low" | "medium" | "high" | "very_high";

export interface Participant {
  id: string;
  fullName: string;
  /** Đội liên minh người chơi chọn ở màn bắt đầu. */
  team?: string | null;
  email: string;
  consent: boolean;
  createdAt: string;
}

export interface QuizQuestion {
  id: string;
  title: string;
  category: string;
  scenarioIntro: string;
  scenarioContent: string;
  scenarioHtml: string;
  correctAnswer: AnswerOption;
  explanation: string;
  indicators: string[];
  active: boolean;
  alwaysIncluded: boolean;
  orderIndex: number;
  /** Thời gian tối đa cho câu hỏi (giây), chỉ tính tới lúc chọn đáp án. */
  timeLimitSeconds: number;
  /** Mức độ khó: none (chưa có), low, medium, high, very_high. */
  difficulty: DifficultyLevel;
  /** ISO; không có với dữ liệu seed trong bộ nhớ dev. */
  createdAt?: string;
  updatedAt?: string;
}

export interface AttemptAnswer {
  questionId: string;
  selectedAnswer: AnswerOption;
  isCorrect: boolean;
  answeredAt: string;
}

export interface Attempt {
  id: string;
  participantId: string;
  score: number;
  totalQuestions: number;
  durationSeconds: number;
  startedAt: string;
  completedAt: string;
  answers: AttemptAnswer[];
}

export interface QuizSession {
  id?: string;
  remote?: boolean;
  participantId: string;
  startedAt: string;
  /** Hết hạn nếu không có hoạt động; server tự chốt kết quả và xóa phiên sau mốc này. */
  expiresAt?: string;
  questionIds: string[];
  answers: AttemptAnswer[];
}

export interface QuizConfig {
  questionCount: number;
  /** Số câu đúng tối thiểu để lượt thi được tính là hoàn thành. */
  passScore: number;
  /** Số câu có đáp án "Phishing" trong mỗi đề; phần còn lại là "An toàn". */
  phishingCount: number;
  /** Bật thì mỗi email chỉ được làm bài một lần. */
  singleAttemptPerEmail: boolean;
  /** Bắt buộc người chơi điền email và thông tin cá nhân. */
  requireParticipantInfo: boolean;
  /** Bắt buộc người chơi chọn đội liên minh; tắt (và không yêu cầu thông tin) thì vào bài ngay. */
  requireTeamSelection: boolean;
  updatedAt: string;
}

/** Chủ đề giao diện theo mùa lễ hội; "none" = giao diện mặc định. */
export const SEASONAL_THEME_IDS = ["none", "christmas"] as const;
export type SeasonalThemeId = (typeof SEASONAL_THEME_IDS)[number];

/** Cài đặt giao diện toàn site do admin chọn (lưu ở app_settings, key "appearance"). */
export type Appearance = {
  theme: SeasonalThemeId;
  /** Bật hiệu ứng động của chủ đề: tuyết rơi, đèn nhấp nháy. */
  effects: boolean;
};

export const defaultAppearance: Appearance = { theme: "none", effects: true };

/** Đọc giá trị bất kỳ (JSON trong DB, body request) thành Appearance hợp lệ, thiếu/sai thì dùng mặc định. */
export function normalizeAppearance(value: unknown): Appearance {
  const input = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const theme = SEASONAL_THEME_IDS.find((id) => id === input.theme) ?? defaultAppearance.theme;
  return {
    theme,
    effects: typeof input.effects === "boolean" ? input.effects : defaultAppearance.effects,
  };
}

/** Video YouTube giới thiệu ở góc phải dưới trang chủ (lưu ở app_settings, key "introVideo"). */
export type IntroVideo = {
  /** Bật thì trang chủ hiện khung xem trước video. */
  enabled: boolean;
  /** Link YouTube admin dán vào (youtu.be, watch?v=, shorts, embed...). */
  url: string;
  /** Tiêu đề hiện dưới ảnh xem trước; rỗng thì dùng nhãn mặc định. */
  title: string;
};

export const INTRO_VIDEO_URL_MAX = 300;
export const INTRO_VIDEO_TITLE_MAX = 80;

export const defaultIntroVideo: IntroVideo = {
  enabled: true,
  url: "https://youtu.be/p33OcLkKNEo",
  title: "Hướng dẫn trải nghiệm",
};

/** Đọc giá trị bất kỳ (JSON trong DB, body request) thành IntroVideo, thiếu/sai kiểu thì dùng mặc định. */
export function normalizeIntroVideo(value: unknown): IntroVideo {
  const input = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    enabled: typeof input.enabled === "boolean" ? input.enabled : defaultIntroVideo.enabled,
    url: typeof input.url === "string" ? input.url.trim().slice(0, INTRO_VIDEO_URL_MAX) : defaultIntroVideo.url,
    title:
      typeof input.title === "string"
        ? input.title.replace(/\s+/g, " ").trim().slice(0, INTRO_VIDEO_TITLE_MAX)
        : defaultIntroVideo.title,
  };
}

const youtubeIdPattern = /^[A-Za-z0-9_-]{11}$/;

/** "90", "90s", "1m30s", "1h2m3s" → số giây; không đọc được thì 0. */
function parseYoutubeStart(value: string | null) {
  if (!value) {
    return 0;
  }
  if (/^\d+$/.test(value)) {
    return Number(value);
  }
  const match = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (!match) {
    return 0;
  }
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

/**
 * Lấy mã video (11 ký tự) và giây bắt đầu từ link YouTube. Nhận youtu.be/ID, youtube.com/watch?v=ID,
 * /shorts/ID, /embed/ID, /live/ID (www., m., youtube-nocookie.com) hoặc chỉ mã video; còn lại trả về null.
 * Trang chỉ nhúng theo mã đã kiểm tra này, không bao giờ nhúng nguyên link admin nhập.
 */
export function parseYoutubeUrl(input: string): { videoId: string; start: number } | null {
  const raw = input.trim();
  if (!raw) {
    return null;
  }
  if (youtubeIdPattern.test(raw)) {
    return { videoId: raw, start: 0 };
  }
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, "");
  const segments = url.pathname.split("/").filter(Boolean);
  let videoId: string | null = null;
  if (host === "youtu.be") {
    videoId = segments[0] ?? null;
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (segments[0] === "watch") {
      videoId = url.searchParams.get("v");
    } else if (["embed", "shorts", "live", "v"].includes(segments[0] ?? "")) {
      videoId = segments[1] ?? null;
    }
  }
  if (!videoId || !youtubeIdPattern.test(videoId)) {
    return null;
  }
  return { videoId, start: parseYoutubeStart(url.searchParams.get("t") ?? url.searchParams.get("start")) };
}

/** Dữ liệu trả về khi khởi tạo hoặc tải một phiên làm bài. */
export interface QuizSessionPayload {
  session: QuizSession;
  questions: QuizQuestion[];
  passScore: number;
}
