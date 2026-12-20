import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import type { Layer } from "./layers";

export function Face({ layer }: { layer: Layer }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = (frame * (layer.speed ?? 1)) / fps;
  const expression = layer.expression ?? "smile";
  const blink = Math.max(0, 1 - Math.abs((time % 2.1) - 0.85) / 0.12);
  const glasses = expression === "cool",
    laugh = expression === "laugh",
    sad = expression === "sad",
    sleep = expression === "sleep";
  const wow = expression === "wow";
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        borderRadius: "50%",
        background: `radial-gradient(circle at 35% 22%,#ffffff66,transparent 55%),linear-gradient(transparent 62%,#8d370537),${layer.color}`,
        boxShadow: "inset 0 -0.02em .08em #843b0a30",
        color: "#391f27",
      }}
    >
      {glasses && (
        <div
          style={{
            position: "absolute",
            left: "5%",
            top: "31%",
            width: "90%",
            height: "4%",
            background: "currentColor",
          }}
        />
      )}
      {["left", "right"].map((side) => {
        if (glasses)
          return (
            <div
              key={side}
              style={{
                position: "absolute",
                [side]: "10%",
                top: "26%",
                width: "36%",
                height: "24%",
                borderRadius: "16% 16% 44% 44%",
                background:
                  "linear-gradient(125deg,#221d2b 30%,#605376 31% 40%,#221d2b 41%)",
                translate: `0 ${2 * Math.sin(time * 5)}%`,
              }}
            />
          );
        if (laugh || sleep)
          return (
            <div
              key={side}
              style={{
                position: "absolute",
                [side]: "18%",
                top: "32%",
                width: "22%",
                height: "11%",
                background: "currentColor",
                clipPath:
                  "polygon(0 100%, 12% 40%, 33% 10%,50% 0,67% 10%,88% 40%,100% 100%,72% 66%,50% 55%,28% 66%)",
                rotate: sleep ? "180deg" : "0deg",
              }}
            />
          );
        const wink = expression === "wink" && side === "right";
        const hearts = expression === "love";
        return (
          <div
            key={side}
            style={{
              position: "absolute",
              top: hearts ? "25%" : "30%",
              [side]: hearts ? "17%" : "25%",
              width: hearts ? "28%" : "11%",
              height: hearts ? "26%" : "19%",
              background: hearts ? "#e92c58" : "currentColor",
              borderRadius: hearts ? 0 : "50%",
              clipPath: hearts
                ? "polygon(50% 100%,4% 52%,0 28%,10% 9%,30% 4%,50% 20%,70% 4%,90% 9%,100% 28%,96% 52%)"
                : undefined,
              scale: hearts
                ? 1 + 0.07 * Math.sin(time * 6)
                : `1 ${1 - 0.9 * (wink ? Math.min(1, blink * 3) : expression === "wink" ? 0 : blink)}`,
            }}
          >
            {!hearts && (
              <div
                style={{
                  position: "absolute",
                  top: "15%",
                  left: "22%",
                  width: "37%",
                  height: "27%",
                  background: "white",
                  borderRadius: "50%",
                }}
              />
            )}
          </div>
        );
      })}
      {sad && (
        <div
          style={{
            position: "absolute",
            top: "50%",
            right: "24%",
            width: "11%",
            height: "14%",
            background: "#51bfff",
            borderRadius: "0 50% 50%",
            rotate: "45deg",
            translate: `0 ${(time % 1) * 85}%`,
            opacity: 1 - (time % 1),
          }}
        />
      )}
      <div
        style={{
          position: "absolute",
          rotate: sad ? "180deg" : "0deg",
          top: laugh ? "54%" : "61%",
          left: wow || sleep ? "39%" : "29%",
          width: wow || sleep ? "22%" : "42%",
          height: laugh ? "32%" : sad ? "11%" : sleep ? "14%" : "22%",
          background: "currentColor",
          overflow: "hidden",
          borderRadius:
            wow || sleep ? "50%" : "10% 10% 60% 60% / 15% 15% 100% 100%",
          scale: `1 ${1 + (sleep ? 0.3 : laugh ? 0.14 : 0.08) * Math.sin(time * (laugh ? 12 : 5))}`,
        }}
      >
        {!wow && !sad && !sleep && (
          <div
            style={{
              position: "absolute",
              background: "#ff7788",
              borderRadius: "50%",
              width: "72%",
              height: "70%",
              top: "52%",
              left: "14%",
            }}
          />
        )}
      </div>
    </div>
  );
}

export function RecordDisc({ color }: { color: string }) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        borderRadius: "50%",
        display: "grid",
        placeItems: "center",
        background:
          "conic-gradient(#ffffff04,#ffffff38,transparent 27%,transparent 50%,#ffffff38,transparent 77%),repeating-radial-gradient(circle,#11131d 0 2%,#282937 2.2% 2.7%)",
        boxShadow: "inset 0 0 0 3px #ffffff38",
      }}
    >
      <div
        style={{
          width: "40%",
          height: "40%",
          borderRadius: "50%",
          background: color,
          display: "grid",
          placeItems: "center",
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: "15%",
            width: "40%",
            height: "8%",
            borderRadius: 8,
            background: "#ffffffaa",
          }}
        />
        <div
          style={{
            width: "12%",
            height: "12%",
            borderRadius: "50%",
            background: "#16171c",
          }}
        />
      </div>
    </div>
  );
}

export function Surround({ layer }: { layer: Layer }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = (frame * (layer.speed ?? 1)) / fps;
  const amount = (layer.intensity ?? 60) / 100;
  const color = layer.accentColor ?? "#ffe18b";
  if (!layer.accent || layer.accent === "none" || !amount) return null;
  if (layer.accent === "halo")
    return (
      <>
        {[0, 0.5].map((offset) => {
          const t = (time * 0.7 + offset) % 1;
          return (
            <AbsoluteFill
              key={offset}
              style={{
                border: `5px solid ${color}`,
                borderRadius: ["circle", "face", "record"].includes(layer.kind)
                  ? "50%"
                  : "10%",
                opacity: (1 - t) * amount,
                scale: 1 + t * 0.38 * amount,
                pointerEvents: "none",
              }}
            />
          );
        })}
      </>
    );
  const rays = layer.accent === "rays";
  return (
    <AbsoluteFill style={{ color, pointerEvents: "none" }}>
      {Array.from({ length: 12 }, (_, i) => {
        const angle = ((i + 0.5) * Math.PI) / 6;
        const phase = (time * 0.75 + i * 0.381966) % 1;
        const radius = 54 + amount * phase * 18;
        const normal = Math.max(
          Math.abs(Math.cos(angle)),
          Math.abs(Math.sin(angle)),
        );
        return (
          <div
            key={angle}
            style={{
              position: "absolute",
              left: `${50 + (radius * Math.cos(angle)) / normal}%`,
              top: `${50 + (radius * Math.sin(angle)) / normal}%`,
              width: rays ? "2%" : "8%",
              aspectRatio: rays ? "1 / 5" : "1",
              background: "currentColor",
              borderRadius: rays ? 100 : 0,
              translate: "-50% -50%",
              rotate: `${angle + Math.PI / 2 + (rays ? 0 : time * 0.55)}rad`,
              opacity: Math.sin(phase * Math.PI) * Math.min(1, amount * 1.6),
              scale: 0.45 + amount * Math.sin(phase * Math.PI),
              clipPath: rays
                ? undefined
                : "polygon(50% 0,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0 50%,38% 38%)",
            }}
          />
        );
      })}
    </AbsoluteFill>
  );
}
