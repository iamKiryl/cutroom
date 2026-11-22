import { Composition, registerRoot } from "remotion";
import { video } from "./edit-plan";
import { AudioPlayerSpot } from "./Spot";

registerRoot(() => (
  <Composition id="AudioPlayer" component={AudioPlayerSpot} {...video} />
));
