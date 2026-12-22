import {
  accents,
  expressions,
  type Layer,
  layerNames,
  motions,
  skins,
  transitionCurves,
} from "../video/layers.ts";
import { effectCatalog, effectKinds } from "../video/project-effects.ts";
export const en = {
  layerNames: {
    text: "Text",
    rect: "Rectangle",
    circle: "Circle",
    line: "Line",
    icon: "Icon",
    image: "Image",
    chat: "Conversation",
    player: "Retro player",
    face: "Emoji",
    record: "Vinyl record",
  },
  motions: {
    none: "No motion",
    move: "Move",
    grow: "Scale",
    rotate: "Rotate",
    pulse: "Pulse",
    type: "Type",
    float: "Float",
    swing: "Swing",
  },
  transitionCurves: { linear: "Linear", smooth: "Smooth", soft: "Ease out" },
  expressions: {
    smile: "Smile",
    wink: "Wink",
    love: "Heart eyes",
    wow: "Surprised",
    cool: "Sunglasses",
    laugh: "Laughing",
    sad: "Sad",
    sleep: "Sleepy",
  },
  accents: {
    none: "None",
    sparkles: "Sparkles",
    rays: "Rays",
    halo: "Ripples",
  },
  skins: { silver: "Silver", night: "Graphite", berry: "Lilac" },
  examples: {
    outline: "Outline the main button in the first screenshot.",
    zoom: "Zoom in smoothly on the button.",
    type_text: "Type the text into the Bio field.",
    click: "Move the cursor to the link and click before the cut.",
    move_cursor:
      "Move the cursor from the input to the button along a curved path.",
    reveal:
      "Reveal the existing GitHub elements in sequence with a green accent.",
    fade_in: "Start the second scene with a short fade.",
  },
};
export const ru = {
  layerNames,
  motions,
  transitionCurves,
  expressions,
  accents,
  skins,
  examples: Object.fromEntries(
    effectKinds.map((k) => [k, effectCatalog[k].example]),
  ),
};
export function displayLayer(layer: Layer, language: string) {
  return !layer.name || layer.name === layerNames[layer.kind]
    ? (language === "en" ? en.layerNames : layerNames)[layer.kind]
    : layer.name;
}
