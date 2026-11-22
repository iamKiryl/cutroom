import { Player } from "@remotion/player";
import { video } from "./edit-plan";
import { AudioPlayerSpot } from "./Spot";

export default function DemoPlayer() {
  return (
    <div className="preview">
      <Player
        component={AudioPlayerSpot}
        compositionWidth={video.width}
        compositionHeight={video.height}
        fps={video.fps}
        durationInFrames={video.durationInFrames}
        controls
        style={{ width: "min(100%, 320px)" }}
      />
    </div>
  );
}
