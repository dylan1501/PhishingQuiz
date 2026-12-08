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

/** Dữ liệu trả về khi khởi tạo hoặc tải một phiên làm bài. */
export interface QuizSessionPayload {
  session: QuizSession;
  questions: QuizQuestion[];
  passScore: number;
}
