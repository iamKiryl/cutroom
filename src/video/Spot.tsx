import { AbsoluteFill, interpolate, Series, useCurrentFrame } from "remotion";
import { editPlan, type SceneId } from "./edit-plan";
import "./spot.css";

function Record({ angle = 0 }: { angle?: number }) {
  return (
    <div className="vinyl" style={{ transform: `rotate(${angle}deg)` }}>
      <div className="label">
        <i />
        <i />
        <i />
        <b />
      </div>
    </div>
  );
}

function Cover() {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill className="shot cover">
      <div className="imprint">
        <span>STEREO</span>
        <span>33⅓ RPM</span>
      </div>
      <div className="artist">MIRA VALE</div>
      <div className="album">
        After
        <br />
        <em>Hours</em>
      </div>
      <div className="sleeve">
        <Record angle={frame * 0.25} />
      </div>
      <div className="foot">
        <span>MV — 001</span>
        <span>Audio Player</span>
      </div>
    </AbsoluteFill>
  );
}

function Playback() {
  const frame = useCurrentFrame();
  const playing = frame >= 18;
  const progress = interpolate(frame, [18, 115], [0.16, 0.76], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <AbsoluteFill className="shot playback">
      <div className="imprint">
        <span>Audio Player</span>
        <span>● STEREO</span>
      </div>
      <div className="small-record">
        <Record angle={Math.max(0, frame - 18) * 0.9} />
      </div>
      <section className="track">
        <div className="artist">MIRA VALE</div>
        <strong>After Hours</strong>
        <div className="wave">
          {Array.from({ length: 52 }, (_, i) => (
            <i
              key={String(i)}
              style={{
                height: `${22 + 68 * Math.abs(Math.sin(i * 1.4) * Math.cos(i / 7))}%`,
                background: i / 52 < progress ? "#ff643d" : "#526360",
              }}
            />
          ))}
        </div>
        <div className="transport">
          <span>{playing ? "Воспроизведение" : "Начать трек"}</span>
          <b>{playing ? "Ⅱ" : "▶"}</b>
        </div>
      </section>
    </AbsoluteFill>
  );
}

function CallToAction() {
  return (
    <AbsoluteFill className="shot cta">
      <div className="imprint">
        <span>Audio Player</span>
        <span>↗</span>
      </div>
      <div className="cta-mark">
        <i />
        <i />
        <i />
      </div>
      <div className="call">
        Открыть
        <br />
        <em>плеер ↗</em>
      </div>
    </AbsoluteFill>
  );
}

const scenes = {
  cover: Cover,
  playback: Playback,
  cta: CallToAction,
} satisfies Record<SceneId, () => React.JSX.Element>;
export function AudioPlayerSpot() {
  return (
    <Series>
      {editPlan.map(({ id, durationInFrames }) => {
        const Scene = scenes[id];
        return (
          <Series.Sequence key={id} durationInFrames={durationInFrames}>
            <Scene />
          </Series.Sequence>
        );
      })}
    </Series>
  );
}
