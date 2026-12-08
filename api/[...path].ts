import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { AnswerOption, QuizSessionPayload } from "../src/types.js";
import {
  INTRO_VIDEO_TITLE_MAX,
  INTRO_VIDEO_URL_MAX,
  normalizeAppearance,
  normalizeIntroVideo,
  parseYoutubeUrl,
  SEASONAL_THEME_IDS,
} from "../src/types.js";
import {
  clearAdminCookie,
  getAdminStatus,
  loginAdmin,
  requireAdmin,
  setupAdmin,
} from "./_adminAuth.js";
import {
  devClearAdminCookie,
  devCreateQuestion,
  devDeleteAllAttempts,
  devDeleteParticipants,
  devDeleteQuestion,
  devEnsureDefaultQuiz,
  devExpireStaleSessions,
  devFinishQuizSession,
  devGetActiveAnswerBreakdown,
  devGetAdminStatus,
  devGetAppearance,
  devGetAttemptById,
  devGetIntroVideo,
  devGetLeaderboard,
  devGetQuizConfig,
  devGetQuizSession,
  devListAttempts,
  devListParticipants,
  devListQuestions,
  devLoginAdmin,
  devRequireAdmin,
  devSaveAppearance,
  devSaveIntroVideo,
  devSaveQuizConfig,
  devSaveSessionAnswer,
  devSetupAdmin,
  devStartQuizForParticipant,
  devStartQuizForTeam,
  devStartQuizSession,
  devTouchQuizSession,
  devUpdateQuestion,
  devUpdateQuestionState,
  devUpdateQuestionTimeLimit,
  devUpsertParticipant,
} from "./_devStore.js";
import {
  createQuestion,
  deleteAllAttempts,
  deleteParticipants,
  deleteQuestion,
  ensureDefaultQuiz,
  expireStaleSessions,
  finishQuizSession,
  getActiveAnswerBreakdown,
  getAppearance,
  getAttemptById,
  getIntroVideo,
  getLeaderboard,
  getQuizConfig,
  getQuizSession,
  listAttempts,
  listParticipants,
  listQuestions,
  saveAppearance,
  saveIntroVideo,
  saveSessionAnswer,
  saveQuizConfig,
  startQuizForParticipant,
  startQuizForTeam,
  TEAM_OPTIONS,
  startQuizSession,
  touchQuizSession,
  updateQuestion,
  updateQuestionState,
  updateQuestionTimeLimit,
  upsertParticipant,
} from "./_quizRepository.js";

function getPathSegments(request: VercelRequest) {
  const path = request.query.path;
  if (Array.isArray(path)) {
    return path.flatMap((segment) => segment.split("/")).filter(Boolean);
  }
  if (path) {
    return path.split("/").filter(Boolean);
  }

  const requestUrl = request.url ?? "";
  const url = new URL(requestUrl, "http://localhost");
  const pathFromQuery = url.searchParams.getAll("path");
  if (pathFromQuery.length > 0) {
    return pathFromQuery.flatMap((segment) => segment.split("/")).filter(Boolean);
  }

  return url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
}

function readBody<T>(request: VercelRequest): T {
  if (!request.body) {
    return {} as T;
  }
  if (typeof request.body === "string") {
    return JSON.parse(request.body) as T;
  }
  return request.body as T;
}

function sendOk(response: VercelResponse, data: unknown) {
  response.status(200).json({ data });
}

function sendCreated(response: VercelResponse, data: unknown) {
  response.status(201).json({ data });
}

function sendError(response: VercelResponse, status: number, message: string) {
  response.status(status).json({ error: message });
}

function requireMethod(request: VercelRequest, response: VercelResponse, method: string) {
  if (request.method !== method) {
    sendError(response, 405, `Method ${request.method} không được hỗ trợ.`);
    return false;
  }
  return true;
}

function isAnswerOption(value: unknown): value is AnswerOption {
  return value === "phishing" || value === "legitimate";
}

function canUseDevFallback(error: unknown) {
  if (process.env.NODE_ENV === "production" || process.env.DISABLE_DEV_API_FALLBACK === "true") {
    return false;
  }

  const message = error instanceof Error ? error.message : String(error);
  return [
    "DATABASE_URL",
    "Can't reach database server",
    "P1001",
    "ECONNREFUSED",
    "ENOTFOUND",
    "getaddrinfo",
    "connect ECONNREFUSED",
    // pg pool báo hết giờ kết nối bằng thông điệp riêng, vẫn là 'không với tới được DB'
    "timeout exceeded when trying to connect",
    "Connection terminated due to connection timeout",
    "Connection terminated unexpectedly",
    "ETIMEDOUT",
  ].some((pattern) => message.includes(pattern));
}

function canUseDevAuthFallback() {
  return process.env.NODE_ENV !== "production" && process.env.DISABLE_DEV_API_FALLBACK !== "true";
}

function warnDevFallback(error: unknown) {
  console.warn(
    "[dev-api-fallback] Không kết nối được PostgreSQL, dùng bộ nhớ tạm phía server cho môi trường dev.",
    error instanceof Error ? error.message : error,
  );
}

async function withDevFallback<T>(databaseAction: () => Promise<T>, devAction: () => Promise<T>) {
  try {
    return await databaseAction();
  } catch (error) {
    if (!canUseDevFallback(error)) {
      throw error;
    }
    warnDevFallback(error);
    return devAction();
  }
}

async function getResolvedAdminStatus(request: VercelRequest) {
  const status = await withDevFallback<{ hasAdmin: boolean; authenticated: boolean }>(
    () => getAdminStatus(request),
    () => devGetAdminStatus(request),
  );

  if (status.authenticated || !canUseDevAuthFallback()) {
    return status;
  }

  const devStatus = await devGetAdminStatus(request);
  return {
    hasAdmin: status.hasAdmin || devStatus.hasAdmin,
    authenticated: devStatus.authenticated,
  };
}

async function requireResolvedAdmin(request: VercelRequest) {
  try {
    const admin = await requireAdmin(request);
    if (admin || !canUseDevAuthFallback()) {
      return admin;
    }
    return devRequireAdmin(request);
  } catch (error) {
    if (!canUseDevFallback(error)) {
      throw error;
    }
    warnDevFallback(error);
    return devRequireAdmin(request);
  }
}

function isAdminResource(resource: string | undefined) {
  return resource === "admin";
}

// Không có worker nền trên Vercel nên quét phiên quá hạn theo kiểu lazy: tối đa 30s/lần trên mỗi
// instance, chạy trước các request public. Lỗi quét không được làm hỏng request chính.
const sessionSweepIntervalMs = 30 * 1000;
const globalForSweep = globalThis as typeof globalThis & { phishingQuizLastSessionSweepAt?: number };

async function sweepStaleSessions() {
  const now = Date.now();
  if (now - (globalForSweep.phishingQuizLastSessionSweepAt ?? 0) < sessionSweepIntervalMs) {
    return;
  }
  globalForSweep.phishingQuizLastSessionSweepAt = now;
  try {
    const result = await withDevFallback(
      () => expireStaleSessions(),
      () => devExpireStaleSessions(),
    );
    if (result.scanned > 0) {
      console.log(`[session-expiry] Chốt ${result.finalized} phiên, xóa ${result.deleted}/${result.scanned} phiên quá hạn.`);
    }
  } catch (error) {
    console.warn("[session-expiry] Không quét được phiên quá hạn:", error instanceof Error ? error.message : error);
  }
}

function readQuestionBody(request: VercelRequest) {
  const body = readBody<{
    title?: string;
    category?: string;
    scenarioIntro?: string;
    scenarioContent?: string;
    scenarioHtml?: string;
    correctAnswer?: unknown;
    explanation?: string;
    indicators?: unknown;
    alwaysIncluded?: boolean;
    timeLimitSeconds?: number;
    difficulty?: string;
  }>(request);

  if (!body.title?.trim() || !body.category?.trim() || !isAnswerOption(body.correctAnswer)) {
    throw new Error("Dữ liệu câu hỏi không hợp lệ.");
  }

  const validDifficulties: string[] = ["none", "low", "medium", "high", "very_high"];
  const difficulty = (validDifficulties.includes(body.difficulty) ? body.difficulty : "none") as any;

  return {
    title: body.title.trim(),
    category: body.category.trim(),
    scenarioIntro: body.scenarioIntro?.trim() ?? "",
    scenarioContent: body.scenarioContent?.trim() ?? "",
    scenarioHtml: body.scenarioHtml?.trim() ?? "",
    correctAnswer: body.correctAnswer,
    explanation: body.explanation?.trim() ?? "",
    indicators: Array.isArray(body.indicators)
      ? body.indicators.map(String).map((value) => value.trim()).filter(Boolean)
      : [],
    alwaysIncluded: Boolean(body.alwaysIncluded),
    timeLimitSeconds: Number(body.timeLimitSeconds ?? 30),
    difficulty,
  };
}

export default async function handler(request: VercelRequest, response: VercelResponse) {
  if (request.method === "OPTIONS") {
    response.status(204).end();
    return;
  }

  const [resource, resourceId, action] = getPathSegments(request);

  try {
    if (isAdminResource(resource)) {
      if (resourceId === "status") {
        if (!requireMethod(request, response, "GET")) {
          return;
        }
        sendOk(response, await getResolvedAdminStatus(request));
        return;
      }

      if (resourceId === "setup") {
        if (!requireMethod(request, response, "POST")) {
          return;
        }
        const body = readBody<{ email?: string; password?: string }>(request);
        if (!body.email || !body.password || body.password.length < 10) {
          sendError(response, 400, "Email hoặc mật khẩu quản trị không hợp lệ.");
          return;
        }
        sendCreated(
          response,
          await withDevFallback(
            () => setupAdmin(body.email, body.password, response),
            () => devSetupAdmin(body.email, body.password, response),
          ),
        );
        return;
      }

      if (resourceId === "login") {
        if (!requireMethod(request, response, "POST")) {
          return;
        }
        const body = readBody<{ email?: string; password?: string }>(request);
        if (!body.email || !body.password) {
          sendError(response, 400, "Thiếu email hoặc mật khẩu.");
          return;
        }
        const valid = await withDevFallback(
          () => loginAdmin(body.email, body.password, response),
          () => devLoginAdmin(body.email, body.password, response),
        );
        if (!valid) {
          sendError(response, 401, "Thông tin đăng nhập quản trị không đúng.");
          return;
        }
        sendOk(response, { authenticated: true });
        return;
      }

      if (resourceId === "logout") {
        if (!requireMethod(request, response, "POST")) {
          return;
        }
        if (process.env.NODE_ENV === "production") {
          clearAdminCookie(response);
        } else {
          devClearAdminCookie(response);
        }
        sendOk(response, { authenticated: false });
        return;
      }

      const admin = await requireResolvedAdmin(request);
      if (!admin) {
        sendError(response, 401, "Bạn cần đăng nhập quản trị.");
        return;
      }

      if (resourceId === "questions") {
        if (request.method === "GET") {
          sendOk(
            response,
            await withDevFallback(
              () => listQuestions(true),
              () => devListQuestions(true),
            ),
          );
          return;
        }
        if (request.method === "POST") {
          const questionBody = readQuestionBody(request);
          sendCreated(
            response,
            await withDevFallback(
              () => createQuestion(questionBody),
              () => devCreateQuestion(questionBody),
            ),
          );
          return;
        }
      }

      if (resourceId === "questions" && action) {
        if (request.method === "PUT") {
          const questionBody = readQuestionBody(request);
          sendOk(
            response,
            await withDevFallback(
              () => updateQuestion(action, questionBody),
              () => devUpdateQuestion(action, questionBody),
            ),
          );
          return;
        }
        if (request.method === "PATCH") {
          const body = readBody<{ active?: boolean; alwaysIncluded?: boolean; timeLimitSeconds?: number }>(request);
          if (typeof body.timeLimitSeconds === "number") {
            const timeLimitSeconds = body.timeLimitSeconds;
            sendOk(
              response,
              await withDevFallback(
                () => updateQuestionTimeLimit(action, timeLimitSeconds),
                () => devUpdateQuestionTimeLimit(action, timeLimitSeconds),
              ),
            );
            return;
          }
          sendOk(
            response,
            await withDevFallback(
              () => updateQuestionState(action, body),
              () => devUpdateQuestionState(action, body),
            ),
          );
          return;
        }
        if (request.method === "DELETE") {
          sendOk(
            response,
            await withDevFallback(
              () => deleteQuestion(action),
              () => devDeleteQuestion(action),
            ),
          );
          return;
        }
      }

      if (resourceId === "participants" && request.method === "DELETE") {
        const body = readBody<{ ids?: unknown }>(request);
        const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];
        if (ids.length === 0) {
          sendError(response, 400, "Chưa chọn người tham gia nào để xóa.");
          return;
        }
        sendOk(
          response,
          await withDevFallback(
            () => deleteParticipants(ids),
            () => devDeleteParticipants(ids),
          ),
        );
        return;
      }

      if (resourceId === "appearance") {
        if (!requireMethod(request, response, "PUT")) {
          return;
        }
        const body = readBody<{ theme?: unknown; effects?: unknown }>(request);
        if (!SEASONAL_THEME_IDS.some((id) => id === body.theme)) {
          sendError(response, 400, "Chủ đề giao diện không hợp lệ.");
          return;
        }
        const appearance = normalizeAppearance(body);
        sendOk(
          response,
          await withDevFallback(
            () => saveAppearance(appearance),
            () => devSaveAppearance(appearance),
          ),
        );
        return;
      }

      if (resourceId === "intro-video") {
        if (!requireMethod(request, response, "PUT")) {
          return;
        }
        const body = readBody<{ enabled?: unknown; url?: unknown; title?: unknown }>(request);
        if (
          typeof body.enabled !== "boolean" ||
          typeof body.url !== "string" ||
          (body.title !== undefined && typeof body.title !== "string")
        ) {
          sendError(response, 400, "Dữ liệu video giới thiệu không hợp lệ.");
          return;
        }
        if (body.url.trim().length > INTRO_VIDEO_URL_MAX) {
          sendError(response, 400, `Link YouTube quá dài (tối đa ${INTRO_VIDEO_URL_MAX} ký tự).`);
          return;
        }
        if (typeof body.title === "string" && body.title.trim().length > INTRO_VIDEO_TITLE_MAX) {
          sendError(response, 400, `Tiêu đề quá dài (tối đa ${INTRO_VIDEO_TITLE_MAX} ký tự).`);
          return;
        }
        const introVideo = normalizeIntroVideo({ ...body, title: body.title ?? "" });
        if (introVideo.url && !parseYoutubeUrl(introVideo.url)) {
          sendError(
            response,
            400,
            "Link YouTube không hợp lệ. Hãy dán link dạng https://youtu.be/... hoặc https://www.youtube.com/watch?v=...",
          );
          return;
        }
        if (introVideo.enabled && !introVideo.url) {
          sendError(response, 400, "Cần nhập link YouTube trước khi bật hiển thị video giới thiệu.");
          return;
        }
        sendOk(
          response,
          await withDevFallback(
            () => saveIntroVideo(introVideo),
            () => devSaveIntroVideo(introVideo),
          ),
        );
        return;
      }

      if (resourceId === "attempts" && request.method === "DELETE") {
        sendOk(
          response,
          await withDevFallback(
            () => deleteAllAttempts(),
            () => devDeleteAllAttempts(),
          ),
        );
        return;
      }

      sendError(response, 404, "Không tìm thấy API quản trị.");
      return;
    }

    // Chỉ quét phiên quá hạn ở các route đọc danh sách / mở phiên mới — không chèn thêm độ trễ
    // vào đường nóng làm bài (trả lời, hoàn thành, tải phiên).
    const isListRoute =
      request.method === "GET" && (resource === "attempts" || resource === "leaderboard" || resource === "participants");
    if (isListRoute) {
      await sweepStaleSessions();
    }

    // Mọi trang (kể cả của người chơi) cần biết chủ đề để trang trí nên đọc công khai; ghi qua admin/appearance.
    if (resource === "appearance") {
      if (!requireMethod(request, response, "GET")) {
        return;
      }
      sendOk(
        response,
        await withDevFallback(
          () => getAppearance(),
          () => devGetAppearance(),
        ),
      );
      return;
    }

    // Trang chủ đọc công khai để hiện video giới thiệu; ghi qua admin/intro-video.
    if (resource === "intro-video") {
      if (!requireMethod(request, response, "GET")) {
        return;
      }
      sendOk(
        response,
        await withDevFallback(
          () => getIntroVideo(),
          () => devGetIntroVideo(),
        ),
      );
      return;
    }

    if (resource === "health") {
      await withDevFallback(
        () => ensureDefaultQuiz(),
        () => devEnsureDefaultQuiz(),
      );
      sendOk(response, { ok: true });
      return;
    }

    if (resource === "questions") {
      if (!requireMethod(request, response, "GET")) {
        return;
      }
      sendOk(
        response,
        await withDevFallback(
          () => listQuestions(request.query.all === "true"),
          () => devListQuestions(request.query.all === "true"),
        ),
      );
      return;
    }

    if (resource === "participants") {
      if (request.method === "GET") {
        sendOk(
          response,
          await withDevFallback(
            () => listParticipants(),
            () => devListParticipants(),
          ),
        );
        return;
      }
      if (!requireMethod(request, response, "POST")) {
        return;
      }
      const body = readBody<{ fullName?: string; email?: string; consent?: boolean }>(request);
      if (!body.fullName || body.fullName.trim().length < 2) {
        sendError(response, 400, "Họ tên phải có ít nhất 2 ký tự.");
        return;
      }
      if (!body.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
        sendError(response, 400, "Email không hợp lệ.");
        return;
      }
      sendCreated(
        response,
        await withDevFallback(
          () =>
            upsertParticipant({
              fullName: body.fullName,
              email: body.email,
              consent: Boolean(body.consent),
            }),
          () =>
            devUpsertParticipant({
              fullName: body.fullName,
              email: body.email,
              consent: Boolean(body.consent),
            }),
        ),
      );
      return;
    }

    if (resource === "quiz-sessions" && !resourceId) {
      if (!requireMethod(request, response, "POST")) {
        return;
      }
      const body = readBody<{
        participantId?: string;
        team?: string;
        fullName?: string;
        email?: string;
        consent?: boolean;
      }>(request);

      // Luồng mới: người chơi chỉ chọn đội, hệ thống tự tạo "Người chơi N".
      if (typeof body.team === "string" && body.team.trim()) {
        const team = body.team.trim();
        if (!TEAM_OPTIONS.includes(team)) {
          sendError(response, 400, "Đội liên minh không hợp lệ.");
          return;
        }
        sendCreated(
          response,
          await withDevFallback(
            () => startQuizForTeam(team),
            () => devStartQuizForTeam(team),
          ),
        );
        return;
      }

      // Admin tắt bước chọn đội và không yêu cầu thông tin cá nhân: vào bài ngay với "Người chơi N"
      // không thuộc đội nào. Kiểm tra lại cấu hình ở server để không bỏ qua được bước chọn đội bằng request tay.
      const hasParticipantInfo = Boolean(body.fullName?.trim() || body.email?.trim());
      if (!body.participantId && !hasParticipantInfo) {
        const config = await withDevFallback(
          () => getQuizConfig(),
          () => devGetQuizConfig(),
        );
        if (config.requireTeamSelection) {
          sendError(response, 400, "Vui lòng chọn đội liên minh.");
          return;
        }
        if (config.requireParticipantInfo) {
          sendError(response, 400, "Vui lòng nhập tên và email.");
          return;
        }
        sendCreated(
          response,
          await withDevFallback(
            () => startQuizForTeam(null),
            () => devStartQuizForTeam(null),
          ),
        );
        return;
      }

      // Đường nhanh: gửi thẳng thông tin người tham gia → 1 request tạo participant + mở phiên.
      if (!body.participantId) {
        if (!body.fullName || body.fullName.trim().length < 2) {
          sendError(response, 400, "Họ tên phải có ít nhất 2 ký tự.");
          return;
        }
        if (!body.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
          sendError(response, 400, "Email không hợp lệ.");
          return;
        }
        const participantInput = {
          fullName: body.fullName.trim(),
          email: body.email.trim(),
          consent: body.consent ?? true,
        };
        sendCreated(
          response,
          await withDevFallback(
            () => startQuizForParticipant(participantInput),
            () => devStartQuizForParticipant(participantInput),
          ),
        );
        return;
      }

      const participantId = body.participantId;
      sendCreated(
        response,
        await withDevFallback(
          () => startQuizSession(participantId),
          () => devStartQuizSession(participantId),
        ),
      );
      return;
    }

    if (resource === "quiz-sessions" && resourceId && !action) {
      if (!requireMethod(request, response, "GET")) {
        return;
      }
      const session = await withDevFallback<QuizSessionPayload | null>(
        () => getQuizSession(resourceId),
        () => devGetQuizSession(resourceId),
      );
      if (!session) {
        sendError(response, 404, "Phiên làm bài không tồn tại hoặc đã hết hạn (quá 20 phút không hoạt động).");
        return;
      }
      sendOk(response, session);
      return;
    }

    if (resource === "quiz-sessions" && resourceId && action === "answers") {
      if (!requireMethod(request, response, "POST")) {
        return;
      }
      const body = readBody<{ questionId?: string; selectedAnswer?: unknown }>(request);
      if (!body.questionId || !isAnswerOption(body.selectedAnswer)) {
        sendError(response, 400, "Dữ liệu câu trả lời không hợp lệ.");
        return;
      }
      const selectedAnswer = body.selectedAnswer;
      sendOk(
        response,
        await withDevFallback(
          () =>
            saveSessionAnswer({
              sessionId: resourceId,
              questionId: body.questionId,
              selectedAnswer,
            }),
          () =>
            devSaveSessionAnswer({
              sessionId: resourceId,
              questionId: body.questionId,
              selectedAnswer,
            }),
        ),
      );
      return;
    }

    if (resource === "quiz-sessions" && resourceId && action === "touch") {
      if (!requireMethod(request, response, "POST")) {
        return;
      }
      sendOk(
        response,
        await withDevFallback(
          () => touchQuizSession(resourceId),
          () => devTouchQuizSession(resourceId),
        ),
      );
      return;
    }

    if (resource === "quiz-sessions" && resourceId && action === "finish") {
      if (!requireMethod(request, response, "POST")) {
        return;
      }
      sendOk(
        response,
        await withDevFallback(
          () => finishQuizSession(resourceId),
          () => devFinishQuizSession(resourceId),
        ),
      );
      return;
    }

    if (resource === "attempts") {
      if (!requireMethod(request, response, "GET")) {
        return;
      }
      const attemptId = typeof request.query.attemptId === "string" ? request.query.attemptId : "";
      if (attemptId) {
        const attempt = await withDevFallback(
          () => getAttemptById(attemptId),
          () => devGetAttemptById(attemptId),
        );
        if (!attempt) {
          sendError(response, 404, "Không tìm thấy lượt thi.");
          return;
        }
        sendOk(response, attempt);
        return;
      }
      sendOk(
        response,
        await withDevFallback(
          () => listAttempts(),
          () => devListAttempts(),
        ),
      );
      return;
    }

    if (resource === "leaderboard") {
      if (!requireMethod(request, response, "GET")) {
        return;
      }
      sendOk(
        response,
        await withDevFallback(
          () => getLeaderboard(),
          () => devGetLeaderboard(),
        ),
      );
      return;
    }

    if (resource === "quiz-config") {
      if (request.method === "GET") {
        const [config, answerBreakdown] = await Promise.all([
          withDevFallback(
            () => getQuizConfig(),
            () => devGetQuizConfig(),
          ),
          withDevFallback(
            () => getActiveAnswerBreakdown(),
            () => devGetActiveAnswerBreakdown(),
          ),
        ]);
        sendOk(response, { ...config, answerBreakdown });
        return;
      }
      if (!requireMethod(request, response, "PUT")) {
        return;
      }
      const body = readBody<{
        questionCount?: number;
        passScore?: number;
        phishingCount?: number;
        singleAttemptPerEmail?: boolean;
        requireParticipantInfo?: boolean;
        requireTeamSelection?: boolean;
      }>(request);
      const singleAttemptPerEmail = Boolean(body.singleAttemptPerEmail);
      const requireParticipantInfo = Boolean(body.requireParticipantInfo);
      // Không gửi trường này thì giữ nguyên cấu hình hiện tại (mặc định là bật chọn đội).
      const requireTeamSelection =
        typeof body.requireTeamSelection === "boolean" ? body.requireTeamSelection : undefined;
      sendOk(
        response,
        await withDevFallback(
          () =>
            saveQuizConfig(
              Number(body.questionCount),
              Number(body.passScore),
              Number(body.phishingCount),
              singleAttemptPerEmail,
              requireParticipantInfo,
              requireTeamSelection,
            ),
          () =>
            devSaveQuizConfig(
              Number(body.questionCount),
              Number(body.passScore),
              Number(body.phishingCount),
              singleAttemptPerEmail,
              requireParticipantInfo,
              requireTeamSelection,
            ),
        ),
      );
      return;
    }

    sendError(response, 404, "Không tìm thấy API.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Lỗi không xác định.";
    const status = message.includes("DATABASE_URL") ? 503 : 500;
    sendError(response, status, message);
  }
}
