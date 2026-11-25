import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import type { Workspace } from "../src/projects/types.ts";
import { createApp } from "../src/server/app.ts";
import { startSession } from "../src/server/auth.ts";
import { createGeminiPlanner } from "../src/server/gemini.ts";
import { displayMaterialName } from "../src/server/materials.ts";
import { openStore } from "../src/server/store.ts";
import { readVideoState } from "../src/server/video-store.ts";
import {
  type EditablePlan,
  editPlan,
  planDuration,
} from "../src/video/project-plan.ts";

const origin = "http://127.0.0.1:5173";
type VideoOptions = NonNullable<Parameters<typeof createApp>[3]>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

function plan(first: string, second: string) {
  return {
    scenes: [
      {
        materialId: first,
        durationInFrames: 90,
        zoom: true,
        highlight: { x: 0.2, y: 0.5, width: 0.4, height: 0.3 },
        fadeIn: false,
      },
      {
        materialId: second,
        durationInFrames: 210,
        zoom: false,
        highlight: null,
        fadeIn: true,
      },
    ],
  };
}

async function fixture(t: TestContext, options: VideoOptions) {
  const directory = mkdtempSync(join(tmpdir(), "cutroom-video-"));
  const path = join(directory, "cutroom.sqlite");
  const db = openStore(path);
  const server = createApp(db, origin, false, options).listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const { port } = addr;
  const insertUser = db.prepare(
    "INSERT INTO users(id, name, role) VALUES (?, ?, ?)",
  );
  const cookie = (id: string) =>
    `cutroom_session=${startSession(db, id).token}`;
  insertUser.run("owner", "Owner", "user");
  insertUser.run("other", "Other", "user");
  insertUser.run("admin", "Admin", "admin");
  const owner = cookie("owner");
  const other = cookie("other");
  const admin = cookie("admin");
  const insertProject = db.prepare("INSERT INTO projects VALUES (?, ?, ?, ?)");
  insertProject.run("project", "owner", "Own project", 0);
  insertProject.run("foreign", "other", "Foreign project", 0);
  const materialIds: [string, string] = [randomUUID(), randomUUID()];
  const foreignId = randomUUID();
  const insertImage = db.prepare(
    "INSERT INTO materials VALUES (?, ?, ?, ?, ?)",
  );
  for (const [project, id, background] of [
    ["project", materialIds[0], "red"],
    ["project", materialIds[1], "blue"],
    ["foreign", foreignId, "green"],
  ]) {
    const bytes = await sharp({
      create: { width: 8, height: 8, channels: 3, background },
    })
      .png()
      .toBuffer();
    insertImage.run(id, project, `${background}.png`, "image/png", bytes);
  }
  function request(
    path: string,
    user: string,
    body?: object,
    method = body ? "POST" : "GET",
  ) {
    return fetch(`http://127.0.0.1:${port}/api${path}`, {
      method,
      headers: {
        Origin: origin,
        Cookie: user,
        ...(body && !(body instanceof FormData)
          ? { "Content-Type": "application/json" }
          : {}),
      },
      body:
        body instanceof FormData
          ? body
          : body
            ? JSON.stringify(body)
            : undefined,
    });
  }
  const input = (ids = materialIds) => ({
    brief: "Подсвети кнопку Next",
    submissionId: randomUUID(),
    materialIds: ids,
  });
  const submit = (body: ReturnType<typeof input>, user = owner) =>
    request("/workspace/project/chat", user, body);
  async function workspace(user = owner): Promise<Workspace> {
    const result = await request("/workspace/project", user);
    assert.equal(result.status, 200);
    return result.json();
  }
  async function completed(user = owner) {
    for (let poll = 0; poll < 50; poll++) {
      const state = await workspace(user);
      if (state.attempts.at(-1)?.status !== "pending") return state;
      await sleep(20);
    }
    assert.fail("The attempt did not finish");
  }
  return {
    db,
    path,
    owner,
    other,
    admin,
    materialIds,
    foreignId,
    request,
    input,
    submit,
    workspace,
    completed,
  };
}

test("opens an existing database with the new schema and preserves project data", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "cutroom-legacy-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "cutroom.sqlite");
  const legacy = openStore(path);
  legacy.exec(
    "DROP TABLE video_attempts; UPDATE projects SET title = 'Existing demo' WHERE id = 'audio-player';",
  );
  legacy.close();
  const upgraded = openStore(path);
  assert.equal(
    upgraded
      .prepare("SELECT title FROM projects WHERE id = 'audio-player'")
      .get()?.title,
    "Existing demo",
  );
  assert.deepEqual(readVideoState(upgraded, "audio-player"), {
    attempts: [],
    video: null,
  });
  upgraded.close();
});

test("two concurrent submissions call Gemini once and persist one video through MCP", async (t) => {
  const ready = deferred<Response>();
  const sent = deferred<{ url: string; init?: RequestInit }>();
  let calls = 0;
  const request: typeof fetch = async (url, init) => {
    calls++;
    sent.resolve({ url: String(url), init });
    return ready.promise;
  };
  const f = await fixture(t, {
    planner: createGeminiPlanner({
      request,
      apiKey: "fixture",
      model: "gemini-demo",
    }),
  });
  const input = f.input();
  const proposal = timedPlan(f.materialIds);
  proposal.scenes[0].actions.push({
    kind: "move_cursor",
    startFrame: 60,
    endFrame: 75,
    area: null,
    text: null,
    count: null,
    enabled: true,
    path: [
      { x: 0.2, y: 0.3 },
      { x: 0.6, y: 0.3 },
      { x: 0.6, y: 0.7 },
    ],
  });
  const replies = await Promise.all([f.submit(input), f.submit(input)]);
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 202]);
  for (const reply of replies) {
    const result = await reply.json();
    assert.equal(result.submissionId, input.submissionId);
    assert.equal(result.status, "pending");
  }
  assert.equal((await f.submit(f.input())).status, 409);
  assert.equal((await f.workspace()).attempts.length, 1);

  const payload = await sent.promise;
  assert.match(payload.url, /gemini-demo:generateContent$/);
  const body = JSON.parse(String(payload.init?.body));
  const parts = body.contents[0].parts;
  assert.equal(parts[0].text, input.brief);
  assert.match(parts[1].text, new RegExp(f.materialIds[0]));
  assert.match(parts[3].text, new RegExp(f.materialIds[1]));
  const pixels = await Promise.all(
    [parts[2], parts[4]].map((part) =>
      sharp(Buffer.from(part.inlineData.data, "base64")).raw().toBuffer(),
    ),
  );
  assert.ok(pixels[0][0] > 200 && pixels[0][2] < 50);
  assert.ok(pixels[1][2] > 200 && pixels[1][0] < 50);
  assert.equal(body.generationConfig.responseMimeType, "application/json");
  assert.equal(body.generationConfig.responseJsonSchema.type, "object");
  const providerSchema = body.generationConfig.responseJsonSchema;
  const actions = providerSchema.properties.scenes.items.properties.actions;
  assert.equal(actions.items.properties.startFrame.type, "integer");
  assert.equal(actions.items.properties.path.items.properties.x.type, "number");
  assert.equal(actions.items.properties.cursorColor, undefined);
  assert.deepEqual(actions.items.properties.kind.enum, [
    "outline",
    "zoom",
    "type_text",
    "click",
    "move_cursor",
    "reveal",
    "fade_in",
  ]);
  assert.doesNotMatch(
    JSON.stringify(providerSchema),
    /"(?:minItems|maxItems|minimum|maximum|minLength|maxLength)":/,
  );
  assert.doesNotMatch(
    String(payload.init?.body),
    /cutroom_session|\/api\/workspace/,
  );

  ready.resolve(
    Response.json({
      candidates: [
        {
          finishReason: "STOP",
          content: { parts: [{ text: JSON.stringify(proposal) }] },
        },
      ],
    }),
  );
  const state = await f.completed();
  assert.equal(calls, 1);
  assert.deepEqual(state.video, {
    id: input.submissionId,
    revision: 0,
    plan: proposal,
  });
  assert.equal(state.attempts.length, 1);
  assert.equal((await (await f.submit(input)).json()).status, "succeeded");
  const reopened = openStore(f.path);
  assert.deepEqual(readVideoState(reopened, "project").video, state.video);
  reopened.close();
});

test("chat restricts access and expired sessions cannot save a plan", async (t) => {
  const started = deferred<void>();
  const proposal = deferred<unknown>();
  const f = await fixture(t, {
    planner: () => {
      started.resolve();
      return proposal.promise;
    },
  });
  assert.equal((await f.submit(f.input(), "")).status, 401);
  assert.equal((await f.submit(f.input(), f.other)).status, 404);
  assert.equal((await f.request("/workspace/project", f.other)).status, 404);
  assert.equal((await f.request("/projects/project", f.owner)).status, 404);
  assert.equal(
    (await f.submit(f.input([f.materialIds[0], f.foreignId]))).status,
    400,
  );
  assert.equal((await f.submit(f.input(), f.admin)).status, 202);
  await started.promise;
  f.db
    .prepare("UPDATE sessions SET expires_at = 0 WHERE user_id = 'admin'")
    .run();
  proposal.resolve(plan(...f.materialIds));
  const state = await f.completed();
  assert.equal(state.video, null);
  assert.match(state.attempts[0].error ?? "", /Доступ к проекту/);
  const demo = await (await f.request("/projects/audio-player", "")).json();
  assert.equal(demo.attempts, undefined);
  assert.equal(demo.video, undefined);
});

test("MCP rejects incorrect duration, foreign IDs and out-of-bounds highlights", async (t) => {
  let returned: unknown;
  const f = await fixture(t, { planner: async () => returned });
  const valid = plan(...f.materialIds);
  const invalid = [
    plan(f.materialIds[0], f.foreignId),
    { scenes: [{ ...valid.scenes[0], durationInFrames: 89 }, valid.scenes[1]] },
    {
      scenes: [
        {
          ...valid.scenes[0],
          highlight: { x: 0.8, y: 0.5, width: 0.4, height: 0.3 },
        },
        valid.scenes[1],
      ],
    },
  ];
  for (const bad of invalid) {
    returned = bad;
    assert.equal((await f.submit(f.input())).status, 202);
    const state = await f.completed();
    assert.equal(state.video, null);
    assert.equal(state.attempts.at(-1)?.status, "failed");
    assert.match(state.attempts.at(-1)?.error ?? "", /неверный монтажный план/);
  }
});

test("expires pending attempts after restart and discards a late response", async (t) => {
  const delayed = deferred<unknown>();
  let calls = 0;
  const f = await fixture(t, {
    planner: () => {
      calls++;
      return calls === 1
        ? delayed.promise
        : Promise.resolve(plan(...f.materialIds));
    },
  });
  const old = f.input();
  assert.equal((await f.submit(old)).status, 202);
  f.db
    .prepare("UPDATE video_attempts SET deadline = 0 WHERE submission_id = ?")
    .run(old.submissionId);
  const restarted = openStore(f.path);
  const expired = readVideoState(restarted, "project").attempts[0];
  assert.equal(expired.status, "failed");
  assert.match(expired.error ?? "", /Время ожидания/);
  restarted.close();
  const retry = f.input();
  assert.equal((await f.submit(retry)).status, 202);
  delayed.resolve(plan(...f.materialIds));
  const state = await f.completed();
  assert.equal(state.video?.id, retry.submissionId);
  assert.deepEqual(
    state.attempts.map(({ status }) => status),
    ["failed", "succeeded"],
  );
});

test("records a timeout when an upstream request is still running", async (t) => {
  const f = await fixture(t, {
    timeoutMs: 100,
    planner: (_brief, _images, signal) => sleep(10_000, null, { signal }),
  });
  assert.equal((await f.submit(f.input())).status, 202);
  const state = await f.completed();
  assert.equal(state.video, null);
  assert.match(state.attempts[0].error ?? "", /Время ожидания/);
});

test("quota exhaustion is displayed as a failed attempt and makes no video", async (t) => {
  const request: typeof fetch = async () => new Response(null, { status: 429 });
  const f = await fixture(t, {
    planner: createGeminiPlanner({ apiKey: "fixture", request }),
  });
  assert.equal((await f.submit(f.input())).status, 202);
  const state = await f.completed();
  assert.equal(state.video, null);
  assert.match(state.attempts[0].error ?? "", /лимит Gemini/);
});

test("Gemini distinguishes a rejected request, invalid credentials and a missing model", async () => {
  const cases = [
    { status: 400, details: [], message: /отклонил формат запроса/ },
    {
      status: 400,
      details: [{ reason: "API_KEY_INVALID" }],
      message: /отклонил ключ/,
    },
    { status: 404, details: [], message: /Модель gemini-demo недоступна/ },
  ];
  for (const { status, details, message } of cases) {
    const request: typeof fetch = async () =>
      Response.json({ error: { details } }, { status });
    const planner = createGeminiPlanner({
      apiKey: "fixture",
      model: "gemini-demo",
      request,
    });
    await assert.rejects(
      planner("Test request", [], AbortSignal.timeout(1000)),
      message,
    );
  }
});

function timedPlan(ids: [string, string]): EditablePlan {
  const target = { x: 0.22, y: 0.22, width: 0.5, height: 0.13 };
  return {
    scenes: [
      {
        materialId: ids[0],
        durationInFrames: 90,
        actions: [
          {
            kind: "type_text",
            startFrame: 0,
            endFrame: 75,
            area: target,
            text: "Hi, I build software.",
            count: null,
            enabled: true,
          },
          {
            kind: "click",
            startFrame: 75,
            endFrame: 90,
            area: { ...target, y: 0.48 },
            text: null,
            count: null,
            enabled: true,
          },
        ],
      },
      {
        materialId: ids[1],
        durationInFrames: 210,
        actions: [
          {
            kind: "reveal",
            startFrame: 10,
            endFrame: 130,
            area: { ...target, height: 0.5 },
            text: null,
            count: 5,
            enabled: true,
          },
        ],
      },
    ],
  };
}

test("a hand edit saves independently of the generated plan and rejects stale or invalid edits", async (t) => {
  const f = await fixture(t, { planner: async () => timedPlan(f.materialIds) });
  const first = f.input();
  assert.equal((await f.submit(first)).status, 202);
  const state = await f.completed();
  assert.ok(state.video);
  assert.equal(state.video.revision, 0);
  const draft = editPlan(state.video.plan);
  assert.equal(planDuration(draft), 300);
  const path = "/workspace/project/video";
  const payload = { videoId: first.submissionId, revision: 0, plan: draft };
  assert.equal((await f.request(path, f.other, payload, "PATCH")).status, 404);
  draft.scenes[0].durationInFrames = 60;
  assert.equal((await f.request(path, f.owner, payload, "PATCH")).status, 400);
  draft.scenes[0].durationInFrames = 120;
  draft.scenes[0].actions[1].startFrame = 103;
  draft.scenes[0].actions[1].endFrame = 120;
  const saved = await f.request(path, f.owner, payload, "PATCH");
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).revision, 1);
  assert.equal((await f.request(path, f.owner, payload, "PATCH")).status, 409);
  const refreshed = (await f.workspace()).video;
  assert.ok(refreshed);
  assert.equal(planDuration(refreshed.plan), 330);
  assert.deepEqual(refreshed.plan, draft);
  const original = f.db
    .prepare("SELECT plan FROM video_attempts WHERE submission_id = ?")
    .get(first.submissionId);
  assert.deepEqual(
    JSON.parse(String(original?.plan)),
    timedPlan(f.materialIds),
  );
  assert.equal(
    (await f.request("/workspace/project", f.admin, undefined, "DELETE"))
      .status,
    204,
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) AS count FROM video_edits").get()?.count,
    0,
  );
});

test("a new generation retains the old draft until a new attempt succeeds", async (t) => {
  const next = deferred<unknown>();
  const retry = deferred<unknown>();
  let calls = 0;
  const f = await fixture(t, {
    planner: async () => {
      calls++;
      if (calls === 1) return plan(...f.materialIds);
      if (calls === 2) return next.promise;
      return retry.promise;
    },
  });
  const first = f.input();
  assert.equal((await f.submit(first)).status, 202);
  const original = (await f.completed()).video;
  assert.ok(original);
  assert.equal(planDuration(editPlan(original.plan)), 300);

  const second = f.input();
  const statuses = await Promise.all([f.submit(second), f.submit(second)]).then(
    (results) => results.map((response) => response.status).sort(),
  );
  assert.deepEqual(statuses, [200, 202]);
  assert.equal((await f.workspace()).video?.id, first.submissionId);
  next.resolve({});
  assert.equal((await f.completed()).video?.id, first.submissionId);
  assert.equal(calls, 2);

  const third = f.input();
  assert.equal((await f.submit(third)).status, 202);
  retry.resolve(timedPlan(f.materialIds));
  const finished = await f.completed();
  assert.equal(finished.video?.id, third.submissionId);
  assert.equal(
    finished.attempts.filter((attempt) => attempt.status === "succeeded")
      .length,
    2,
  );
});

test("materials show readable names and deletion protects pending and saved videos", async (t) => {
  const response = deferred<unknown>();
  const f = await fixture(t, { planner: () => response.promise });
  const name = "Снимок экрана.png";
  assert.equal(
    displayMaterialName(Buffer.from(name, "utf8").toString("latin1")),
    name,
  );
  assert.equal(displayMaterialName("Café.png"), "Café.png");
  const raster = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "orange" },
  })
    .png()
    .toBuffer();
  const upload = new FormData();
  upload.append(
    "images",
    new Blob([new Uint8Array(raster)], { type: "image/png" }),
    name,
  );
  const workspacePath = "/workspace/project";
  assert.equal(
    (await f.request(`${workspacePath}/materials`, f.owner, upload)).status,
    201,
  );
  const state = await f.workspace();
  const unused = state.materials.find((item) => item.name === name);
  assert.ok(unused);
  assert.equal(unused.usage, null);
  const usedPath = `${workspacePath}/materials/${f.materialIds[0]}`;
  const unusedPath = `${workspacePath}/materials/${unused.id}`;
  assert.equal(
    (await f.request(unusedPath, f.other, undefined, "DELETE")).status,
    404,
  );
  assert.equal(
    (await f.request(unusedPath, f.admin, undefined, "DELETE")).status,
    204,
  );
  assert.equal((await f.request(unusedPath, f.owner)).status, 404);
  assert.equal((await f.submit(f.input())).status, 202);
  assert.equal((await f.workspace()).materials[0].usage, "pending");
  assert.equal(
    (await f.request(usedPath, f.owner, undefined, "DELETE")).status,
    409,
  );
  assert.equal(
    (await f.request(workspacePath, f.owner, undefined, "DELETE")).status,
    409,
  );
  response.resolve(timedPlan(f.materialIds));
  const saved = await f.completed();
  assert.equal(saved.materials[0].usage, "saved");
  assert.equal(
    (await f.request(usedPath, f.admin, undefined, "DELETE")).status,
    409,
  );
  assert.equal(
    (await f.request("/workspace/audio-player", f.admin, undefined, "DELETE"))
      .status,
    409,
  );
  assert.equal(
    (await f.request(workspacePath, f.other, undefined, "DELETE")).status,
    404,
  );
  assert.equal(
    (await f.request(workspacePath, f.owner, undefined, "DELETE")).status,
    204,
  );
  assert.equal((await f.request(workspacePath, f.owner)).status, 404);
  assert.equal(
    f.db
      .prepare(
        "SELECT COUNT(*) AS count FROM materials WHERE project_id = 'project'",
      )
      .get()?.count,
    0,
  );
  assert.equal(
    f.db
      .prepare(
        "SELECT COUNT(*) AS count FROM video_attempts WHERE project_id = 'project'",
      )
      .get()?.count,
    0,
  );
});

test("removes the old one-video index without discarding a saved draft", async (t) => {
  const f = await fixture(t, { planner: async () => plan(...f.materialIds) });
  const first = f.input();
  assert.equal((await f.submit(first)).status, 202);
  await f.completed();
  f.db.exec(`
    DROP INDEX project_pending_video;
    CREATE UNIQUE INDEX project_active_video ON video_attempts(project_id)
    WHERE status IN ('pending', 'succeeded');
  `);
  const reopened = openStore(f.path);
  assert.equal(
    readVideoState(reopened, "project").video?.id,
    first.submissionId,
  );
  reopened.close();
  const next = f.input();
  assert.equal((await f.submit(next)).status, 202);
  assert.equal((await f.completed()).video?.id, next.submissionId);
});
