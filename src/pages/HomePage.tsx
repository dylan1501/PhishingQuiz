import { useRef } from "react";
import { Link } from "react-router-dom";
import { useAppearance } from "../appearance";
import { useIntroVideoCorner } from "../components/IntroVideo";

export function HomePage() {
  const { appearance } = useAppearance();
  const christmas = appearance.theme === "christmas";
  const heroRef = useRef<HTMLElement>(null);
  // Video YouTube giới thiệu (admin bật/tắt): khung nổi ở góc phải dưới, hoặc nút cạnh CTA nếu không đủ chỗ.
  const introVideo = useIntroVideoCorner(heroRef, appearance.theme);

  return (
    <section className="hero hero-intro" ref={heroRef}>
      <div className="hero-video-frame">
        <video
          className="hero-video"
          src="/assets/videos/intro-hero.webm"
          autoPlay
          muted
          loop
          playsInline
          aria-label="Minh họa các bẫy lừa đảo phishing"
        />
      </div>
      <p className="hero-terminal">
        <span className="hero-prompt">phishing_quiz:~$</span> run --mode={christmas ? "xmas-training" : "training"}
        <span className="hero-caret" aria-hidden="true" />
      </p>
      <h1>
        Bạn có đủ tỉnh táo để <span className="hero-accent">nhận diện lừa đảo</span>?
      </h1>
      <p className="hero-text">AI đang khiến phishing ngày càng tinh vi, cá nhân hóa và phổ biến hơn.</p>
      <p className="hero-text">Bạn nghĩ mình phân biệt được thật và giả?</p>
      {christmas && (
        <p className="season-note">
          <span aria-hidden="true">🎁</span> Mùa lễ hội cũng là mùa cao điểm lừa đảo: quà tặng, voucher, đơn hàng
          “trúng thưởng”… Hãy kiểm tra kỹ trước khi bấm.
        </p>
      )}
      <div className="hero-actions">
        <Link to="/quiz/start" className="button button-primary hero-cta">
          Bắt đầu thử thách
        </Link>
        {introVideo.inline}
      </div>
      {introVideo.overlay}
    </section>
  );
}
