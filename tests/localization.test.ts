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
