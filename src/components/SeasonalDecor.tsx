import { useEffect, useRef } from "react";

type Flake = {
  x: number;
  y: number;
  radius: number;
  speed: number;
  sway: number;
  phase: number;
  angle: number;
  spin: number;
  opacity: number;
  /** Hạt lớn vẽ thành bông tuyết 6 cánh, hạt nhỏ chỉ là chấm tròn. */
  crystal: boolean;
};

// Nền sáng gần như trắng nên tuyết trắng sẽ "tàng hình" → dùng xanh băng nhạt cho theme sáng.
const SNOW_RGB = {
  dark: "255, 255, 255",
  light: "122, 160, 204",
} as const;

function createFlake(width: number, height: number, anywhere: boolean): Flake {
  // Bình phương để phần lớn là hạt nhỏ, chỉ lác đác vài bông lớn.
  const radius = 0.8 + Math.random() ** 2 * 3.2;
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -radius * 4,
    radius,
    speed: 0.25 + radius * 0.22 + Math.random() * 0.25,
    sway: 0.3 + Math.random() * 0.9,
    phase: Math.random() * Math.PI * 2,
    angle: Math.random() * Math.PI,
    spin: (Math.random() - 0.5) * 0.02,
    opacity: 0.35 + Math.random() * 0.5,
    crystal: radius > 2.6,
  };
}

function drawCrystal(context: CanvasRenderingContext2D, flake: Flake) {
  const arm = flake.radius * 2.2;
  context.save();
  context.translate(flake.x, flake.y);
  context.rotate(flake.angle);
  context.beginPath();
  for (let index = 0; index < 6; index += 1) {
    context.rotate(Math.PI / 3);
    context.moveTo(0, 0);
    context.lineTo(0, -arm);
    context.moveTo(0, -arm * 0.55);
    context.lineTo(arm * 0.25, -arm * 0.78);
    context.moveTo(0, -arm * 0.55);
    context.lineTo(-arm * 0.25, -arm * 0.78);
  }
  context.stroke();
  context.restore();
}

/** Tuyết rơi trên một canvas cố định nằm SAU nội dung (z-index âm) nên không che câu hỏi hay nút bấm. */
export function Snowfall({ tone }: { tone: "dark" | "light" }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const colorRef = useRef<string>(SNOW_RGB[tone]);

  useEffect(() => {
    colorRef.current = SNOW_RGB[tone];
  }, [tone]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    let width = 0;
    let height = 0;
    let frameId = 0;
    let lastTime = 0;
    const flakes: Flake[] = [];

    const resize = () => {
      // Giới hạn mật độ điểm ảnh 2x để màn hình 4K không tốn GPU vô ích.
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.lineCap = "round";
      context.lineWidth = 1;
      // Số hạt theo diện tích màn hình: điện thoại ~40, laptop ~100, tối đa 140.
      const target = Math.round(Math.min(140, Math.max(36, (width * height) / 14000)));
      while (flakes.length < target) {
        flakes.push(createFlake(width, height, true));
      }
      flakes.length = target;
    };

    const step = (time: number) => {
      const delta = lastTime ? Math.min(48, time - lastTime) / 16.67 : 1;
      lastTime = time;
      const wind = Math.sin(time / 4200) * 0.35;
      context.clearRect(0, 0, width, height);
      context.fillStyle = `rgb(${colorRef.current})`;
      context.strokeStyle = `rgb(${colorRef.current})`;

      for (const flake of flakes) {
        flake.phase += 0.012 * delta;
        flake.y += flake.speed * delta;
        flake.x += (Math.sin(flake.phase) * flake.sway * 0.35 + wind) * delta;
        flake.angle += flake.spin * delta;
        if (flake.y - flake.radius * 3 > height) {
          Object.assign(flake, createFlake(width, height, false));
        }
        if (flake.x < -12) {
          flake.x = width + 12;
        } else if (flake.x > width + 12) {
          flake.x = -12;
        }

        context.globalAlpha = flake.opacity;
        if (flake.crystal) {
          drawCrystal(context, flake);
        } else {
          context.beginPath();
          context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
          context.fill();
        }
      }
      context.globalAlpha = 1;
      frameId = window.requestAnimationFrame(step);
    };

    // Tab ẩn thì dừng hẳn vòng vẽ, quay lại thì chạy tiếp (không "dồn" thời gian).
    const handleVisibility = () => {
      window.cancelAnimationFrame(frameId);
      if (document.visibilityState === "visible") {
        lastTime = 0;
        frameId = window.requestAnimationFrame(step);
      }
    };

    resize();
    frameId = window.requestAnimationFrame(step);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className="snowfall-canvas" aria-hidden="true" />;
}

const LIGHT_COUNT = 36;

/** Dây đèn treo dưới header: mỗi ô vẽ một đoạn dây võng + một bóng đèn, các ô nối nhau thành dây dài. */
export function ChristmasLights({ animated }: { animated: boolean }) {
  return (
    <div className={`xmas-lights ${animated ? "xmas-lights-animated" : ""}`} aria-hidden="true">
      {Array.from({ length: LIGHT_COUNT }, (_, index) => (
        <span key={index} className="xmas-light" />
      ))}
    </div>
  );
}
