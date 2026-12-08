import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  appendEffect,
  effectCommand,
  insertEffect,
  matchingEffects,
} from "../src/projects/effect-commands.ts";
import { cursorLeadIn, cursorPosition } from "../src/video/cursor-path.ts";
import {
  type Action,
  type EditablePlan,
  planIssue,
} from "../src/video/project-plan.ts";
import { editablePlanSchema } from "../src/video/project-schema.ts";

test("a cursor moves over the path at a constant speed in image pixels", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
  ];
  assert.deepEqual(cursorPosition(points, 0, 2), { x: 0, y: 0 });
  assert.deepEqual(cursorPosition(points, 0.5, 2), { x: 0.75, y: 0 });
  assert.deepEqual(cursorPosition(points, 5 / 6, 2), { x: 1, y: 0.5 });
  assert.deepEqual(cursorPosition(points, 1, 2), { x: 1, y: 1 });
  assert.deepEqual(cursorPosition([...points, points[2]], 1, 2), {
    x: 1,
    y: 1,
  });
});

test("a click inherits the endpoint and color only from an adjacent enabled route", () => {
  const endpoint = { x: 0.65, y: 0.4 };
  const route: Action = {
    kind: "move_cursor",
    startFrame: 0,
    endFrame: 24,
    enabled: true,
    area: null,
    text: null,
    count: null,
    path: [{ x: 0.2, y: 0.2 }, endpoint],
    cursorColor: "#26a269",
  };
  assert.deepEqual(cursorLeadIn([route], 24), {
    position: endpoint,
    color: "#26a269",
  });
  assert.equal(cursorLeadIn([route], 25), undefined);
  assert.equal(cursorLeadIn([{ ...route, enabled: false }], 24), undefined);
});

test("cursor routes require valid points and time without requiring paths on older effects", () => {
  const ids = ["one", "two"];
  const plan: EditablePlan = {
    scenes: [
      {
        materialId: ids[0],
        durationInFrames: 90,
        actions: [
          {
            kind: "move_cursor",
            startFrame: 0,
            endFrame: 30,
            enabled: true,
            area: null,
            text: null,
            count: null,
            path: [
              { x: 0, y: 0 },
              { x: 1, y: 1 },
            ],
          },
          {
            kind: "fade_in",
            startFrame: 0,
            endFrame: 12,
            enabled: true,
            area: null,
            text: null,
            count: null,
          },
        ],
      },
      { materialId: ids[1], durationInFrames: 210, actions: [] },
    ],
  };
  assert.equal(editablePlanSchema.safeParse(plan).success, true);
  assert.equal(planIssue(plan, ids, true), null);
  const route = plan.scenes[0].actions[0];
  route.endFrame = 91;
  assert.match(planIssue(plan, ids, true) ?? "", /время эффекта/);
  route.endFrame = 30;
  route.path = [{ x: 0.2, y: 0.2 }];
  assert.match(planIssue(plan, ids, true) ?? "", /две точки/);
  route.path = [
    { x: 0.2, y: 0.2 },
    { x: 0.2, y: 0.2 },
  ];
  assert.match(planIssue(plan, ids, true) ?? "", /разные точки/);
  route.path = [
    { x: -0.1, y: 0 },
    { x: 1, y: 1 },
  ];
  assert.equal(editablePlanSchema.safeParse(plan).success, false);
  route.path = [
    { x: 0, y: 0 },
    { x: 0.5, y: 0.8 },
  ];
  route.cursorColor = "#26a269";
  assert.equal(
    editablePlanSchema.parse(plan).scenes[0].actions[0].cursorColor,
    "#26a269",
  );
  route.cursorColor = "url(https://example.test)";
  assert.equal(editablePlanSchema.safeParse(plan).success, false);
});

test("slash commands filter effects and replace a word without eating the rest of the brief", () => {
  const text = "До /печать. После";
  const command = effectCommand(text, "До /печ".length);
  assert.ok(command);
  const [match] = matchingEffects(command.query);
  assert.equal(match.kind, "type_text");
  const replacement = insertEffect(text, command, match.label);
  assert.deepEqual(replacement, {
    value: "До печать. После",
    caret: "До печать".length,
  });
  assert.equal(
    effectCommand(
      "https://example.test/path",
      "https://example.test/path".length,
    ),
    null,
  );
  assert.equal(effectCommand("Текст\n/", 7)?.query, "");
  assert.ok(matchingEffects("кур").some((item) => item.kind === "move_cursor"));
});

test("catalog insertion lowercases the effect and leaves the existing text intact", () => {
  assert.equal(
    appendEffect("Заголовок ", "Клик курсором"),
    "Заголовок клик курсором",
  );
  const full = "a".repeat(2000);
  assert.equal(appendEffect(full, "Печать"), full);
});
