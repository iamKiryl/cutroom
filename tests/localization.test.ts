import assert from "node:assert/strict";
import test from "node:test";
import { detectLanguage, resources } from "../src/i18n/resources.ts";

test("the saved language takes priority over supported browser preferences with English fallback", () => {
  assert.equal(detectLanguage("ru", ["en-US"]), "ru");
  assert.equal(detectLanguage("en", ["ru-RU"]), "en");
  assert.equal(detectLanguage(null, ["pl", "ru-RU"]), "ru");
  assert.equal(detectLanguage("unknown", ["PL"]), "en");
  assert.equal(detectLanguage(null, []), "en");
});

test("English and Russian dictionaries have matching keys and interpolation parameters", () => {
  function entries(dict: object, path = ""): string[] {
    return Object.entries(dict)
      .flatMap(([key, value]): string[] => {
        const id = `${path}.${key}`;
        if (typeof value !== "string") return entries(value, id);
        assert.ok(value.trim(), id);
        return [id + JSON.stringify((value.match(/{{[^}]+}}/g) ?? []).sort())];
      })
      .sort();
  }
  assert.deepEqual(entries(resources.ru), entries(resources.en));
});

test("slash commands accept either language and return the active locale", async () => {
  const { matchingEffects } = await import(
    "../src/projects/effect-commands.ts"
  );
  assert.equal(matchingEffects("приб", "en")[0].label, "Zoom");
  assert.equal(matchingEffects("zoom", "ru")[0].label, "Приближение");
  assert.equal(matchingEffects("type_text", "en")[0].label, "Typing");
});
test("layer display names preserve user text and saved chat status language", async () => {
  const { createLayer, layerSchema } = await import("../src/video/layers.ts");
  const { displayLayer } = await import("../src/i18n/catalog.ts");
  const chat = createLayer("chat");
  assert.equal(displayLayer(chat, "en"), "Conversation");
  assert.equal(
    displayLayer({ ...chat, name: "Моя переписка" }, "en"),
    "Моя переписка",
  );
  assert.equal(chat.statusLanguage, undefined);
  const copy = layerSchema.parse({ ...chat, statusLanguage: "en" });
  assert.equal(displayLayer(copy, "ru"), "Переписка");
  assert.equal(copy.statusLanguage, "en");
  assert.equal(copy.dialogue, chat.dialogue);
});
test("dialogue errors use the UI locale independently of video text", async () => {
  const { parseDialogue } = await import("../src/video/dialogue.ts");
  const result = parseDialogue("Alex: hi\ninvalid", (key, params) =>
    resources.en.validation[key].replace("{{number}}", String(params?.number)),
  );
  assert.equal(result.error, "Line 2 — use “Name: message”.");
});
