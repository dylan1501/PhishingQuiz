import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { getRemoteIntroVideo } from "../apiClient";
import { parseYoutubeUrl, type IntroVideo } from "../types";

const fallbackTitle = "Bấm để xem video";

/** Video đã kiểm tra: chỉ mã video 11 ký tự và giây bắt đầu, không giữ nguyên link admin nhập. */
export type ResolvedIntroVideo = { videoId: string; start: number; title: string };

export function resolveIntroVideo(setting: IntroVideo | null): ResolvedIntroVideo | null {
  if (!setting?.enabled) {
    return null;
  }
  const parsed = parseYoutubeUrl(setting.url);
  return parsed ? { ...parsed, title: setting.title || fallbackTitle } : null;
}

function youtubeEmbedUrl(videoId: string, start: number) {
  // youtube-nocookie: YouTube chỉ đặt cookie khi người xem bấm phát.
  return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1${start ? `&start=${start}` : ""}`;
}

// Giữ cài đặt đã tải trong bộ nhớ của tab (không dùng storage) để quay lại trang chủ không bị nháy.
let cachedIntroVideo: IntroVideo | null = null;
// Người chơi bấm × thì ẩn khung tới khi tải lại trang.
let dismissedUntilReload = false;

/** Admin vừa lưu thì cập nhật bản nhớ để trang chủ hiện đúng ngay, không chờ tải lại. */
export function rememberIntroVideo(value: IntroVideo) {
  cachedIntroVideo = value;
}

function useRemoteIntroVideo() {
  const [value, setValue] = useState<IntroVideo | null>(cachedIntroVideo);

  useEffect(() => {
    let active = true;
    getRemoteIntroVideo()
      .then((remote) => {
        cachedIntroVideo = remote;
        if (active) {
          setValue(remote);
        }
      })
      // Không tải được thì trang chủ chỉ không có video giới thiệu, không báo lỗi cho người chơi.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  return value;
}

/** Ảnh xem trước của YouTube: thử bản 1280x720, video không có thì lùi về bản 480x360 (luôn có). */
export function YoutubeThumbnail({ videoId }: { videoId: string }) {
  const [quality, setQuality] = useState<"maxresdefault" | "hqdefault">("maxresdefault");

  useEffect(() => setQuality("maxresdefault"), [videoId]);

  return (
    <img
      src={`https://i.ytimg.com/vi/${videoId}/${quality}.jpg`}
      alt=""
      decoding="async"
      draggable={false}
      onLoad={(event) => {
        // YouTube trả ảnh xám 120x90 khi video không có bản maxres.
        if (quality === "maxresdefault" && event.currentTarget.naturalWidth <= 120) {
          setQuality("hqdefault");
        }
      }}
      onError={() => {
        if (quality === "maxresdefault") {
          setQuality("hqdefault");
        }
      }}
    />
  );
}

export function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.4-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5Z" />
    </svg>
  );
}

/** Cửa sổ phát video: đóng bằng nút ×, phím Esc hoặc bấm ra ngoài; đóng xong trả focus về nút đã mở. */
export function IntroVideoLightbox({ video, onClose }: { video: ResolvedIntroVideo; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);

  return createPortal(
    <div
      className="intro-video-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={video.title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="intro-video-lightbox-panel">
        <div className="intro-video-lightbox-head">
          <div className="intro-video-lightbox-heading">
            <span className="intro-video-kicker">Video giới thiệu</span>
            <strong>{video.title}</strong>
          </div>
          <a
            className="intro-video-youtube-link"
            href={`https://www.youtube.com/watch?v=${video.videoId}${video.start ? `&t=${video.start}s` : ""}`}
            target="_blank"
            rel="noreferrer"
          >
            Mở trên YouTube ↗
          </a>
          <button ref={closeRef} type="button" className="intro-video-lightbox-close" onClick={onClose} aria-label="Đóng video">
            ×
          </button>
        </div>
        <div className="intro-video-player">
          <iframe
            src={youtubeEmbedUrl(video.videoId, video.start)}
            title={video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- Khung nổi ở góc phải dưới trang chủ ----------

type Placement = { mode: "measure" } | { mode: "float"; width: number; margin: number } | { mode: "inline" };

const cardMinWidth = 240;
const cardMaxWidth = 400;
// Khoảng trống tối thiểu giữa khung video và nội dung gần nhất.
const contentGap = 16;
// Lúc đo, khung được dựng ẩn ở bề rộng này để lấy phần viền + chú thích (không đổi theo bề rộng).
const measureWidth = 320;

/**
 * Vùng đang có nội dung trên trang chủ: header và từng phần tử của hero. Với các dòng chữ canh giữa
 * lấy đúng phần có chữ (Range) thay vì cả khung rộng của thẻ p/h1, để khung video được nằm sát hơn.
 */
function collectContentRects(hero: HTMLElement) {
  const rects: DOMRect[] = [];
  const header = document.querySelector(".top-sticky");
  if (header) {
    rects.push(header.getBoundingClientRect());
  }
  const range = document.createRange();
  for (const child of Array.from(hero.children)) {
    if (child.matches(".hero-actions")) {
      Array.from(child.children).forEach((item) => rects.push(item.getBoundingClientRect()));
    } else if (child.matches("h1, .hero-text, .hero-terminal")) {
      range.selectNodeContents(child);
      rects.push(...Array.from(range.getClientRects()));
    } else {
      rects.push(child.getBoundingClientRect());
    }
  }
  return rects.filter((rect) => rect.width > 0 && rect.height > 0);
}

/**
 * Chọn bề rộng lớn nhất (240–400px, khoảng 22% bề ngang màn hình) để khung ở góc phải dưới không chạm
 * nội dung nào. Không có bề rộng nào vừa (màn hình hẹp/thấp) hoặc trang phải cuộn → dùng nút trong trang.
 */
function measurePlacement(hero: HTMLElement, card: HTMLElement, thumb: HTMLElement): Placement {
  const root = document.documentElement;
  const viewportWidth = root.clientWidth;
  const viewportHeight = root.clientHeight;
  // Trang phải cuộn thì khung cố định sẽ che nội dung đi qua bên dưới nó.
  if (root.scrollHeight > viewportHeight + 1) {
    return { mode: "inline" };
  }
  const margin = viewportWidth < 720 ? 12 : 20;
  const chromeX = card.offsetWidth - thumb.offsetWidth;
  const chromeY = card.offsetHeight - thumb.offsetHeight;
  const obstacles = collectContentRects(hero);
  const maxWidth = Math.floor(
    Math.min(cardMaxWidth, Math.max(cardMinWidth, viewportWidth * 0.22), viewportWidth - margin * 2),
  );
  for (let width = maxWidth; width >= cardMinWidth; width -= 8) {
    const height = ((width - chromeX) * 9) / 16 + chromeY;
    const left = viewportWidth - margin - width - contentGap;
    const top = viewportHeight - margin - height - contentGap;
    const blocked = obstacles.some((rect) => rect.right > left && rect.bottom > top);
    if (!blocked) {
      return { mode: "float", width, margin };
    }
  }
  return { mode: "inline" };
}

/**
 * Video giới thiệu trên trang chủ. Trả về hai phần để trang chủ đặt vào đúng chỗ:
 * - inline: nút "Xem video giới thiệu" đặt cạnh nút Bắt đầu, chỉ có khi góc màn hình không đủ chỗ;
 * - overlay: khung nổi ở góc phải dưới + cửa sổ phát video (render vào body).
 * layoutKey: đổi khi nội dung hero đổi (vd. bật chủ đề có thêm lời nhắc) để đo lại.
 */
export function useIntroVideoCorner(heroRef: RefObject<HTMLElement | null>, layoutKey: string) {
  const video = resolveIntroVideo(useRemoteIntroVideo());
  const active = video !== null;
  const [placement, setPlacement] = useState<Placement>({ mode: "measure" });
  const [dismissed, setDismissed] = useState(dismissedUntilReload);
  const [playing, setPlaying] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const showCard = active && !dismissed;

  // Đo trước khi vẽ (useLayoutEffect) nên người xem không thấy bước dựng ẩn để đo.
  useLayoutEffect(() => {
    if (!showCard || placement.mode !== "measure") {
      return;
    }
    const hero = heroRef.current;
    const card = cardRef.current;
    const thumb = thumbRef.current;
    setPlacement(hero && card && thumb ? measurePlacement(hero, card, thumb) : { mode: "inline" });
  }, [heroRef, showCard, placement]);

  // Đo lại khi bố cục có thể đổi: đổi cỡ cửa sổ, font tải xong, nội dung hero đổi.
  useLayoutEffect(() => {
    setPlacement((current) => (current.mode === "measure" ? current : { mode: "measure" }));
  }, [layoutKey, video?.title]);

  useEffect(() => {
    if (!showCard) {
      return;
    }
    let frame = 0;
    let cancelled = false;
    const remeasure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setPlacement({ mode: "measure" }));
    };
    window.addEventListener("resize", remeasure);
    void document.fonts?.ready.then(() => {
      if (!cancelled) {
        remeasure();
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", remeasure);
    };
  }, [showCard]);

  // Khi đang nổi, khung không chiếm chỗ trong bố cục nên có thể theo dõi kích thước hero để đo lại
  // mà không tự kích hoạt chính mình. (Ở chế độ nút trong trang thì không theo dõi: thêm/bớt nút làm
  // hero đổi cỡ → đo lại → lặp vô hạn.)
  const floating = placement.mode === "float";
  useEffect(() => {
    const hero = heroRef.current;
    if (!showCard || !floating || !hero || typeof ResizeObserver === "undefined") {
      return;
    }
    let initial = true;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      // Lần gọi đầu tiên chỉ báo kích thước hiện tại, không phải thay đổi.
      if (initial) {
        initial = false;
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setPlacement({ mode: "measure" }));
    });
    observer.observe(hero);
    Array.from(hero.children).forEach((child) => observer.observe(child));
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [heroRef, showCard, floating]);

  if (!video) {
    return { inline: null, overlay: null };
  }

  const open = () => setPlaying(true);
  const inline: ReactNode =
    placement.mode === "inline" ? (
      <button type="button" className="button intro-video-inline" onClick={open} title={video.title}>
        <span className="intro-video-inline-thumb" aria-hidden="true">
          <YoutubeThumbnail videoId={video.videoId} />
          <span className="intro-video-play">
            <PlayIcon />
          </span>
        </span>
        <span>Xem video giới thiệu</span>
      </button>
    ) : null;

  const card =
    showCard && placement.mode !== "inline"
      ? createPortal(
          <aside
            ref={cardRef}
            className={`intro-video-card ${placement.mode === "measure" ? "intro-video-card-measuring" : ""}`}
            style={
              placement.mode === "float"
                ? { width: placement.width, right: placement.margin, bottom: placement.margin }
                : { width: measureWidth }
            }
            aria-label="Video giới thiệu"
          >
            <button type="button" className="intro-video-card-open" onClick={open} aria-label={`Xem video: ${video.title}`}>
              <span ref={thumbRef} className="intro-video-thumb">
                <YoutubeThumbnail videoId={video.videoId} />
                <span className="intro-video-play" aria-hidden="true">
                  <PlayIcon />
                </span>
              </span>
              <span className="intro-video-caption">
                <span className="intro-video-kicker">Video giới thiệu</span>
                <span className="intro-video-title">{video.title}</span>
              </span>
            </button>
            <button
              type="button"
              className="intro-video-dismiss"
              aria-label="Ẩn video giới thiệu"
              title="Ẩn video giới thiệu"
              onClick={() => {
                dismissedUntilReload = true;
                setDismissed(true);
              }}
            >
              ×
            </button>
          </aside>,
          document.body,
        )
      : null;

  return {
    inline,
    overlay: (
      <>
        {card}
        {playing && <IntroVideoLightbox video={video} onClose={() => setPlaying(false)} />}
      </>
    ),
  };
}
