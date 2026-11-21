import { Player } from "@remotion/player";
import { createRoot } from "react-dom/client";
import { video } from "./video/edit-plan";
import { AudioPlayerSpot } from "./video/Spot";
import "./screen.css";

function App() {
  return (
    <>
      <header>
        <b>◩ Cutroom</b>
        <span>Монтажная</span>
      </header>
      <main>
        <Player
          component={AudioPlayerSpot}
          compositionWidth={video.width}
          compositionHeight={video.height}
          fps={video.fps}
          durationInFrames={video.durationInFrames}
          controls
          style={{ width: "min(86vw, 38vh, 460px)" }}
        />
        <aside>
          <p>ПРЕДПРОСМОТР</p>
          <h1>Audio Player</h1>
          <div>After Hours · Mira Vale</div>
          <footer>
            9:16　 /　 {video.durationInFrames / video.fps} сек　 /　{" "}
            {video.fps} fps
          </footer>
        </aside>
      </main>
    </>
  );
}
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
