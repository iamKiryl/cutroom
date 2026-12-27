import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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
import { createLayer } from "../src/video/layers.ts";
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
  const server = createApp(db, origin, false, {
    exportDirectory: join(directory, "exports"),
    ...options,
  }).listen(0, "127.0.0.1");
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
    extraHeaders?: Record<string, string>,
  ) {
    return fetch(`http://127.0.0.1:${port}/api${path}`, {
      method,
      headers: {
        ...extraHeaders,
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
    versions: [],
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
    plan: {
      scenes: proposal.scenes.map((scene) => ({
        ...scene,
        actions: scene.actions.map((a) =>
          a.kind === "type_text" ? { ...a, typingStyle: {} } : a,
        ),
      })),
    },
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
  assert.equal(state.attempts[0].failure?.code, "limit");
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
  const draft = editPlan(structuredClone(state.video.plan));
  assert.equal(planDuration(draft), 300);
  const path = "/workspace/project/video";
  const payload = { videoId: first.submissionId, revision: 0, plan: draft };
  assert.equal((await f.request(path, f.other, payload, "PATCH")).status, 404);
  draft.scenes[0].durationInFrames = 60;
  const invalidEdit = await f.request(path, f.owner, payload, "PATCH");
  assert.equal(invalidEdit.status, 400);
  assert.deepEqual((await invalidEdit.json()).validation, {
    code: "effectTime",
    params: { number: 1 },
  });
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
  assert.deepEqual(JSON.parse(String(original?.plan)), state.video.plan);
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

test("migration preserves generated plans and legacy edits in their original order", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "cutroom-legacy-versions-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "cutroom.sqlite");
  const legacy = new DatabaseSync(path);
  legacy.exec(`
    CREATE TABLE video_attempts (
      project_id TEXT, submission_id TEXT, brief TEXT, material_ids TEXT, status TEXT, deadline INTEGER, error TEXT, plan TEXT
    );
    CREATE TABLE video_edits (project_id TEXT, submission_id TEXT, revision INTEGER, plan TEXT);
  `);
  const ids = [randomUUID(), randomUUID()] as const;
  const original = plan(...ids);
  const recent = plan(ids[1], ids[0]);
  const edited = editPlan(original);
  edited.scenes[0].durationInFrames = 100;
  const [originalId, recentId] = [randomUUID(), randomUUID()];
  const seed = legacy.prepare(
    "INSERT INTO video_attempts VALUES ('audio-player', ?, 'Test', ?, 'succeeded', 0, NULL, ?)",
  );
  seed.run(originalId, JSON.stringify(ids), JSON.stringify(original));
  seed.run(recentId, JSON.stringify(ids), JSON.stringify(recent));
  legacy
    .prepare("INSERT INTO video_edits VALUES ('audio-player', ?, 4, ?)")
    .run(originalId, JSON.stringify(edited));
  legacy.close();
  const upgraded = openStore(path);
  const { video, versions } = readVideoState(upgraded, "audio-player");
  assert.equal(video?.id, recentId);
  assert.deepEqual(
    versions.map(({ plan }) => plan),
    [recent, edited, original],
  );
  assert.equal(versions[1].parentId, originalId);
  assert.equal(versions[1].revision, 4);
  upgraded.close();
  const reopened = openStore(path);
  assert.deepEqual(readVideoState(reopened, "audio-player").versions, versions);
  reopened.close();
});

test("MCP revisions use the selected base, keep it immutable and preserve it on failure", async (t) => {
  const answer = deferred<unknown>();
  const received = deferred<unknown>();
  let calls = 0;
  const f = await fixture(t, {
    planner: async (_brief, images, _signal, base) => {
      if (!calls++) return plan(...f.materialIds);
      assert.deepEqual(
        images.map(({ id }) => id),
        f.materialIds,
      );
      received.resolve(base);
      if (calls === 2) return answer.promise;
      return { scenes: [] };
    },
  });
  const first = f.input();
  assert.equal((await f.submit(first)).status, 202);
  const original = (await f.completed()).video;
  assert.ok(original);
  const path = "/workspace/project/chat";
  const input = {
    brief: "Поменяй порядок",
    submissionId: randomUUID(),
    baseVersionId: original.id,
  };
  assert.equal((await f.request(path, f.other, input)).status, 404);
  assert.equal(
    (await f.request(path, f.owner, { ...input, baseVersionId: randomUUID() }))
      .status,
    404,
  );
  assert.equal((await f.request(path, f.admin, input)).status, 202);
  assert.deepEqual(await received.promise, original.plan);
  assert.equal((await f.workspace()).video?.id, original.id);
  answer.resolve(plan(f.materialIds[1], f.materialIds[0]));
  const revised = await f.completed();
  assert.equal(revised.versions[0].source, "revision");
  assert.equal(revised.versions[0].parentId, original.id);
  assert.deepEqual(revised.versions[1].plan, original.plan);
  assert.equal(
    (await f.request(path, f.owner, { ...input, submissionId: randomUUID() }))
      .status,
    202,
  );
  const failed = await f.completed();
  assert.equal(failed.attempts.at(-1)?.status, "failed");
  assert.equal(failed.video?.id, revised.video?.id);
  const reopened = openStore(f.path);
  const attempts = readVideoState(reopened, "project").attempts;
  assert.equal(attempts[0].baseVersionId, null);
  assert.equal(attempts[0].canRetry, true);
  assert.equal(attempts.at(-1)?.baseVersionId, original.id);
  assert.equal(attempts.at(-1)?.canRetry, true);
  reopened.close();
  const restore = await f.request(
    `/workspace/project/versions/${original.id}/restore`,
    f.owner,
    {},
  );
  assert.equal(restore.status, 201);
  const restored = await f.workspace();
  assert.notEqual(restored.video?.id, original.id);
  assert.deepEqual(restored.video?.plan, original.plan);
  assert.equal(restored.versions[0].source, "restored");
});

test("exports retry after failure, deduplicate and publish only the selected immutable version", async (t) => {
  let calls = 0;
  const f = await fixture(t, {
    planner: async () => plan(...f.materialIds),
    renderer: async (draft, images, output) => {
      assert.deepEqual(
        images.map(({ id }) => id),
        f.materialIds,
      );
      if (++calls === 1) throw new Error("simulated renderer failure");
      writeFileSync(join(output, "video.mp4"), JSON.stringify(draft));
      writeFileSync(join(output, "poster.jpg"), "cover");
    },
  });
  assert.equal((await f.submit(f.input())).status, 202);
  const video = (await f.completed()).video;
  assert.ok(video);
  const path = `/workspace/project/versions/${video.id}`;
  assert.equal((await f.request("/projects/project", "")).status, 404);
  assert.equal((await f.request(`${path}/publish`, f.owner, {})).status, 409);
  assert.equal((await f.request(`${path}/export`, f.other, {})).status, 404);
  const wait = async (id: string, status: string) => {
    for (let i = 0; i < 50; i++) {
      if (
        (await f.workspace()).exports.find(({ versionId }) => versionId === id)
          ?.status === status
      )
        return;
      await sleep(20);
    }
    assert.fail(`Export did not become ${status}`);
  };
  assert.equal((await f.request(`${path}/export`, f.owner, {})).status, 202);
  await wait(video.id, "failed");
  const starts = await Promise.all([
    f.request(`${path}/export`, f.owner, {}),
    f.request(`${path}/export`, f.owner, {}),
  ]);
  assert.ok(starts.every((response) => [200, 202].includes(response.status)));
  await wait(video.id, "ready");
  assert.equal((await f.request(`${path}/export`, f.owner, {})).status, 200);
  assert.equal(calls, 2);
  const download = await f.request(`${path}/video.mp4`, f.owner);
  assert.equal(download.status, 200);
  const publishedBytes = await download.text();
  assert.equal(
    (await f.request("/projects/project/video.mp4", "")).status,
    404,
  );
  assert.equal((await f.request(`${path}/publish`, f.admin, {})).status, 204);
  const card = await (await f.request("/projects/project", "")).json();
  assert.deepEqual(Object.keys(card).sort(), [
    "author",
    "coverUrl",
    "id",
    "preview",
    "title",
    "videoUrl",
  ]);
  assert.equal(
    await (await f.request(card.coverUrl.slice(4), "")).text(),
    "cover",
  );
  assert.equal(
    (await f.request("/projects/project/video.mp4", "")).status,
    200,
  );

  for (const [url, user] of [
    [`${path}/video.mp4`, f.owner],
    ["/projects/project/video.mp4", ""],
  ]) {
    const partial = await f.request(url, user, undefined, "GET", {
      Range: "bytes=0-3",
    });
    assert.equal(partial.status, 206);
    assert.equal(await partial.text(), publishedBytes.slice(0, 4));
    const empty = await f.request(url, user, undefined, "GET", {
      Range: "bytes=999999-",
    });
    assert.equal(empty.status, 416);
    assert.equal(
      empty.headers.get("Content-Range"),
      `bytes */${Buffer.byteLength(publishedBytes)}`,
    );
  }

  const broken = f.db
    .prepare("SELECT job_id FROM video_exports WHERE version_id = ?")
    .get(video.id);
  assert.ok(broken);
  rmSync(join(dirname(f.path), "exports", String(broken.job_id), "poster.jpg"));
  assert.equal((await f.workspace()).exports[0].status, "failed");
  assert.equal((await f.request(`${path}/publish`, f.owner, {})).status, 409);
  assert.equal((await f.request(`${path}/video.mp4`, f.owner)).status, 404);
  assert.equal((await f.request(`${path}/export`, f.owner, {})).status, 202);
  await wait(video.id, "ready");
  assert.equal(calls, 3);
  assert.equal(
    await (await f.request("/projects/project/video.mp4", "")).text(),
    publishedBytes,
  );

  assert.equal((await f.request(`${path}/publish`, f.other, {})).status, 403);
  assert.equal((await f.request("/workspace/project", f.other)).status, 403);
  assert.equal((await f.request(`${path}/video.mp4`, "")).status, 401);
  const draft = editPlan(video.plan);
  draft.scenes[0].durationInFrames += 20;
  const saved = await f.request(
    "/workspace/project/video",
    f.owner,
    { videoId: video.id, revision: video.revision, plan: draft },
    "PATCH",
  );
  assert.equal(saved.status, 200);
  const latest = await saved.json();
  const next = `/workspace/project/versions/${latest.id}`;
  assert.equal((await f.request(`${next}/export`, f.owner, {})).status, 202);
  await wait(latest.id, "ready");
  assert.equal(
    await (await f.request("/projects/project/video.mp4", "")).text(),
    publishedBytes,
  );
  assert.equal((await f.request(`${next}/publish`, f.owner, {})).status, 204);
  assert.deepEqual(
    await (await f.request("/projects/project/video.mp4", "")).json(),
    draft,
  );
  assert.equal(
    (await f.request("/workspace/project", f.admin, undefined, "DELETE"))
      .status,
    204,
  );
  assert.equal(
    (await f.request("/projects/project/video.mp4", "")).status,
    404,
  );
});

test("a Gemini 503 retries within the same submission and preserves the revision settings through MCP", async (t) => {
  let modelCalls = 0;
  const delays: number[] = [];
  const f = await fixture(t, {
    planner: createGeminiPlanner({
      apiKey: "fixture",
      model: "gemini-demo",
      wait: async (delay) => {
        delays.push(delay);
      },
      request: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        const actions =
          body.generationConfig.responseJsonSchema.properties.scenes.items
            .properties.actions.items;
        if (++modelCalls === 1) {
          assert.match(
            body.systemInstruction.parts[0].text,
            /Set enabled: true/u,
          );
          return geminiPlanResponse(timedPlan(f.materialIds));
        }
        assert.match(
          body.systemInstruction.parts[0].text,
          /Preserve all unrelated effect settings/u,
        );
        assert.ok(actions.required.includes("cursorColor"));
        assert.equal(actions.properties.typingStyle, undefined);
        assert.doesNotMatch(
          JSON.stringify(body),
          /typingStyle|#173456|#dfac12/,
        );
        const original: EditablePlan = JSON.parse(
          body.contents[0].parts[0].text.slice("Selected plan: ".length),
        );
        assert.ok(
          Buffer.byteLength(JSON.stringify(original)) <
            Buffer.byteLength(JSON.stringify(base)),
        );
        if (modelCalls === 2)
          return new Response("Temporarily unavailable", {
            status: 503,
            headers: { "Retry-After": "1" },
          });
        return geminiPlanResponse({
          scenes: [...original.scenes].reverse().map((scene) => ({
            ...scene,
            actions: scene.actions.map((action) => ({
              ...action,
              cursorColor: action.cursorColor ?? null,
            })),
          })),
        });
      },
    }),
  });
  assert.equal((await f.submit(f.input())).status, 202);
  const { video } = await f.completed();
  assert.ok(video);
  const base = editPlan(video.plan);
  const first = base.scenes[0];
  first.actions[0] = {
    ...first.actions[0],
    typingStyle: {
      font: "mono",
      scale: 145,
      background: "#173456",
      foreground: "#dfac12",
    },
    enabled: false,
    area: null,
    text: null,
  };
  first.actions.push({
    kind: "move_cursor",
    startFrame: 0,
    endFrame: 20,
    enabled: true,
    area: null,
    text: null,
    count: null,
    cursorColor: "#ef7392",
    path: [
      { x: 0.2, y: 0.3 },
      { x: 0.8, y: 0.4 },
    ],
  });
  const saved = await f.request(
    "/workspace/project/video",
    f.owner,
    {
      videoId: video.id,
      revision: video.revision,
      plan: base,
    },
    "PATCH",
  );
  assert.equal(saved.status, 200);
  const { id } = await saved.json();
  const submissionId = randomUUID();
  assert.equal(
    (
      await f.request("/workspace/project/chat", f.owner, {
        brief: "Поменяй сцены местами",
        submissionId,
        baseVersionId: id,
      })
    ).status,
    202,
  );
  const state = await f.completed();
  assert.equal(state.attempts.length, 2);
  assert.equal(state.attempts.at(-1)?.status, "succeeded");
  assert.equal(state.video?.id, submissionId);
  assert.deepEqual(state.video?.plan.scenes, [...base.scenes].reverse());
  assert.equal(modelCalls, 3);
  assert.equal(delays.length, 1);
  assert.ok(delays[0] >= 1000);
});

function geminiPlanResponse(plan: unknown) {
  return Response.json({
    candidates: [
      {
        finishReason: "STOP",
        content: { parts: [{ text: JSON.stringify(plan) }] },
      },
    ],
  });
}

test("Gemini stops after two 503 retries and honors cancellation in backoff", async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    return new Response("Temporarily unavailable", { status: 503 });
  };
  const planner = createGeminiPlanner({
    apiKey: "fixture",
    request,
    wait: async () => {},
  });
  await assert.rejects(
    planner("Test", [], new AbortController().signal),
    /HTTP 503/,
  );
  assert.equal(calls, 3);
  const controller = new AbortController();
  const cancelled = createGeminiPlanner({
    apiKey: "fixture",
    request,
    wait: async (_delay, signal) => {
      controller.abort();
      signal.throwIfAborted();
    },
  });
  await assert.rejects(cancelled("Test", [], controller.signal), {
    name: "AbortError",
  });
  assert.equal(calls, 4);
});

test("Gemini can call an MCP effect while creating and revising a video", async (t) => {
  let calls = 0;
  let completedRounds = 0;
  const f = await fixture(t, {
    planner: createGeminiPlanner({
      apiKey: "fixture",
      model: "gemini-3.5-flash-lite",
      request: async (_url, init) => {
        calls++;
        const body = JSON.parse(String(init?.body));
        assert.equal(body.tools[0].functionDeclarations.length, 7);
        if (body.contents.length === 1) {
          return Response.json({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: "effect_fade_in",
                        id: "fade-1",
                        args: {
                          materialId: f.materialIds[1],
                          durationInFrames: 200,
                          startFrame: 0,
                          endFrame: 10,
                        },
                      },
                      thoughtSignature: "c2lnbmF0dXJl",
                    },
                  ],
                },
              },
            ],
          });
        }
        assert.equal(body.contents.length, 3);
        assert.equal(body.toolConfig.functionCallingConfig.mode, "NONE");
        assert.equal(
          body.contents[1].parts[0].thoughtSignature,
          "c2lnbmF0dXJl",
        );
        const result = body.contents[2].parts[0].functionResponse;
        assert.equal(result.id, "fade-1");
        assert.equal(result.response.action.kind, "fade_in");
        completedRounds++;
        return geminiPlanResponse({
          scenes: [
            {
              materialId: f.materialIds[0],
              durationInFrames: 100,
              actions: [],
            },
            {
              materialId: f.materialIds[1],
              durationInFrames: 200,
              actions: [
                {
                  ...result.response.action,
                  ...(completedRounds === 2 ? { cursorColor: null } : {}),
                },
              ],
            },
          ],
        });
      },
    }),
  });
  assert.equal((await f.submit(f.input())).status, 202);
  const initial = await f.completed();
  assert.ok(initial.video, initial.attempts.at(-1)?.error ?? undefined);
  assert.equal(initial.attempts.at(-1)?.status, "succeeded");
  assert.equal(
    (
      await f.request("/workspace/project/chat", f.owner, {
        brief: "Короткое затемнение",
        submissionId: randomUUID(),
        baseVersionId: initial.video.id,
      })
    ).status,
    202,
  );
  const revised = await f.completed();
  assert.equal(revised.attempts.at(-1)?.status, "succeeded");
  assert.notEqual(revised.video?.id, initial.video.id);
  assert.deepEqual(revised.video?.plan, initial.video.plan);
  assert.equal(calls, 4);
  assert.equal(completedRounds, 2);
});

function titleScene(title: string, durationInFrames: number) {
  return {
    id: randomUUID(),
    materialId: null,
    durationInFrames,
    actions: [],
    graphic: {
      template: "title" as const,
      title,
      subtitle: "",
      background: "#142527",
      placement: "center" as const,
    },
  };
}

test("a first manual graphic version needs no Gemini or materials and can be revised in chat", async (t) => {
  const opening = titleScene("Открытие", 100);
  const closing = titleScene("Финал", 200);
  let calls = 0;
  const f = await fixture(t, {
    planner: async (_brief, images, _signal, base, tools, format) => {
      calls++;
      assert.deepEqual(images, []);
      assert.equal(format, "1:1");
      assert.deepEqual(base?.scenes, [closing, opening]);
      assert.ok(tools);
      const effect = await tools.call("effect_fade_in", {
        sceneId: closing.id,
        startFrame: 0,
        endFrame: 20,
        durationInFrames: 200,
      });
      assert.equal((effect.action as { kind: string }).kind, "fade_in");
      return { scenes: [{ ...closing, actions: [effect.action] }, opening] };
    },
  });
  const path = "/workspace/project";
  const send = (body: object, user = f.owner) =>
    f.request(`${path}/video`, user, body, "PATCH");
  const initial = {
    videoId: null,
    revision: 0,
    plan: { format: "16:9", scenes: [opening, closing] },
  };
  assert.equal((await send(initial, f.other)).status, 404);
  assert.equal(
    (
      await send({
        ...initial,
        plan: { ...initial.plan, scenes: [opening, opening] },
      })
    ).status,
    400,
  );
  const manual = await send(initial);
  assert.equal(manual.status, 200);
  assert.equal((await send(initial)).status, 409);
  const first = await manual.json();
  const next = await send({
    videoId: first.id,
    revision: first.revision,
    plan: { format: "1:1", scenes: [closing, opening] },
  });
  assert.equal(next.status, 200);
  assert.equal(calls, 0);
  assert.deepEqual((await f.workspace()).attempts, []);
  const second = await next.json();
  const revision = {
    brief: "Затемни начало",
    submissionId: randomUUID(),
    baseVersionId: second.id,
  };
  assert.equal(
    (await f.request(`${path}/chat`, f.owner, revision)).status,
    202,
  );
  const state = await f.completed();
  assert.equal(state.attempts.at(-1)?.status, "succeeded");
  assert.equal(state.versions[0].plan.format, "1:1");
  assert.deepEqual(state.versions[0].materialIds, []);
  assert.equal(state.versions[0].parentId, second.id);
  assert.deepEqual(state.versions.at(-1)?.plan, initial.plan);
  assert.equal(calls, 1);
});

test("text brief uses existing Gemini adapter without inline images and deduplicates through MCP", async (t) => {
  const { materialId: _, ...scene } = titleScene("Текстовый ролик", 300);
  let calls = 0;
  const planner = createGeminiPlanner({
    apiKey: "test",
    model: "gemini-2.5-flash",
    request: async (_url, init) => {
      calls++;
      const body = JSON.parse(String(init?.body));
      assert.equal(body.contents[0].parts.length, 1);
      assert.match(body.systemInstruction.parts[0].text, /16:9/);
      return geminiPlanResponse({ scenes: [scene] });
    },
  });
  const f = await fixture(t, { planner });
  const input = {
    brief: "Сделай видео без изображений",
    format: "16:9",
    submissionId: randomUUID(),
  };
  const responses = await Promise.all(
    [input, input].map((body) =>
      f.request("/workspace/project/chat", f.owner, body),
    ),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 202]);
  const state = await f.completed();
  assert.equal(calls, 1);
  assert.equal(state.versions.length, 1);
  assert.equal(state.attempts[0].format, "16:9");
  assert.deepEqual(state.versions[0].plan, {
    format: "16:9",
    scenes: [{ ...scene, materialId: null }],
  });
});

test("graphic image layers require a local asset and protect it in version history", async (t) => {
  const f = await fixture(t, {});
  const scene = titleScene("Фото", 90);
  const save = (assetId: string) =>
    f.request(
      "/workspace/project/video",
      f.owner,
      {
        videoId: null,
        revision: 0,
        plan: {
          scenes: [
            {
              ...scene,
              graphic: {
                ...scene.graphic,
                layers: [createLayer("image", assetId)],
              },
            },
          ],
        },
      },
      "PATCH",
    );
  assert.equal((await save(f.foreignId)).status, 400);
  assert.equal((await save(f.materialIds[0])).status, 200);
  const workspace = await f.workspace();
  assert.equal(
    workspace.materials.find((m) => m.id === f.materialIds[0])?.usage,
    "saved",
  );
  assert.equal(
    (
      await f.request(
        `/workspace/project/materials/${f.materialIds[0]}`,
        f.owner,
        undefined,
        "DELETE",
      )
    ).status,
    409,
  );
});

for (const [create, revise, kind] of [
  ["Сделай ретроплеер", "Поменяй цвет на жёлтый", "player"],
  ["Make a retro player", "Make it yellow", "player"],
  ["Сделай вращающуюся виниловую пластинку", "Поменяй цвет этикетки", "record"],
  ["Create a winking emoji", "Make it yellow", "face"],
  ["Сделай переписку на польском", "Поменяй цвет на жёлтый", "chat"],
] as const) {
  test(`MCP creation and revision: ${create}`, async (t) => {
    const { materialId: _, ...scene } = titleScene("Mix", 300);
    let objectId = "";
    const f = await fixture(t, {
      planner: createGeminiPlanner({
        apiKey: "fixture",
        model: "gemini-3.5-flash-lite",
        request: async (_url, init) => {
          const body = JSON.parse(String(init?.body));
          const revising = !!objectId;
          const instruction = body.systemInstruction.parts[0].text;
          assert.match(instruction, /explicitly requested video language/);
          assert.doesNotMatch(instruction, /[а-яё]/i);
          assert.ok(
            body.contents[0].parts
              .at(-1)
              .text.includes(revising ? revise : create),
          );

          assert.equal(body.contents.length, 1);
          const [declaration] = body.tools[0].functionDeclarations;
          assert.equal(declaration.name, "edit_object");
          const fields = declaration.parametersJsonSchema.properties;
          assert.deepEqual(fields.operation.enum, [
            revising ? "update" : "add",
          ]);
          if (revising) assert.deepEqual(fields.objectId.enum, [objectId]);
          else assert.deepEqual(fields.kind.enum, [kind]);
          assert.equal("bars" in fields.changes.properties, kind === "player");

          if (revising)
            assert.ok(body.contents[0].parts.at(-1).text.includes(objectId));
          const args = {
            sceneId: scene.id,
            ...(revising
              ? {
                  operation: "update",
                  objectId,
                  changes: { color: "#fade00" },
                }
              : {
                  operation: "add",
                  kind,
                  changes:
                    kind === "chat"
                      ? {
                          statusLanguage: "pl",
                          dialogue: "Ja: Cześć!\nMira: Hej!",
                        }
                      : kind === "player"
                        ? { text: "Sunlight" }
                        : kind === "record"
                          ? { motion: "rotate", repeat: 4 }
                          : { expression: "wink" },
                }),
          };
          return Response.json({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  parts: [{ functionCall: { name: "edit_object", args } }],
                },
              },
            ],
          });
        },
      }),
    });
    const send = (params: object) =>
      f.request("/workspace/project/chat", f.owner, {
        brief: objectId ? revise : create,
        submissionId: randomUUID(),
        ...params,
      });
    assert.equal((await send({ format: "1:1" })).status, 202);
    const first = await f.completed();
    assert.equal(
      first.attempts.at(-1)?.status,
      "succeeded",
      first.attempts.at(-1)?.error ?? "",
    );
    const saved = editPlan(first.versions[0].plan).scenes[0];
    assert.equal(saved.durationInFrames, 300);
    objectId = saved.graphic?.layers?.[0].id ?? "";
    assert.ok(objectId);
    const baseVersionId = first.video?.id;
    assert.equal(
      (
        await send({
          baseVersionId,
          focus: { sceneId: scene.id, objectId: randomUUID() },
        })
      ).status,
      400,
    );
    assert.equal(
      (await send({ baseVersionId, focus: { sceneId: scene.id, objectId } }))
        .status,
      202,
    );
    const state = await f.completed();
    assert.equal(state.versions.length, 2);
    const [next, old] = state.versions.map(
      (v) => editPlan(v.plan).scenes[0].graphic?.layers?.[0],
    );
    assert.equal(old?.kind, kind);
    if (kind === "chat") {
      assert.equal(old?.dialogue, "Ja: Cześć!\nMira: Hej!");
      assert.equal(old?.statusLanguage, "pl");
    } else if (kind === "player") assert.equal(old?.text, "Sunlight");
    else if (kind === "record") assert.equal(old?.repeat, 4);
    else assert.equal(old?.expression, "wink");
    assert.equal(next?.id, objectId);
    assert.deepEqual(next, { ...old, color: "#fade00" });
  });
}
test("a title cannot silently satisfy a player request", async (t) => {
  const { materialId: _, ...scene } = titleScene("Плеер", 300);
  const f = await fixture(t, {
    planner: createGeminiPlanner({
      apiKey: "fixture",
      model: "gemini-3.5-flash-lite",
      request: async () => geminiPlanResponse({ scenes: [scene] }),
    }),
  });
  await f.request("/workspace/project/chat", f.owner, {
    brief: "Добавь плеер",
    format: "9:16",
    submissionId: randomUUID(),
  });
  const state = await f.completed();
  assert.match(state.attempts[0].error ?? "", /Плеер не создан/);
  assert.equal(state.versions.length, 0);
});

test("new graphics bind Gemini's invalid scene UUIDs consistently and repair only failed layers", async (t) => {
  const key = "b2c3d4e5-f6a7-8b9c-0d1e-2f3a4b5c6d7e";
  const other = "closing-scene";
  const invented = randomUUID();
  const { materialId: _, ...scene } = titleScene("Mix", 150);
  let rounds = 0;
  const f = await fixture(t, {
    planner: createGeminiPlanner({
      apiKey: "fixture",
      model: "gemini-3.5-flash-lite",
      request: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        const call = (sceneId: string, kind: string, changes: object) => ({
          functionCall: {
            name: "edit_object",
            args: {
              operation: "add",
              sceneId,
              kind,
              changes,
              objectId: invented,
            },
          },
        });
        const reply = (...parts: object[]) =>
          Response.json({
            candidates: [{ finishReason: "STOP", content: { parts } }],
          });
        rounds++;
        if (rounds === 1) {
          assert.deepEqual(
            body.toolConfig.functionCallingConfig.allowedFunctionNames,
            ["edit_object"],
          );
          return reply(
            call(key, "face", { expression: "wink", motion: "pulse" }),
            call(other, "text", { motion: "typing", text: "Привет" }),
          );
        }
        if (rounds === 2) {
          const responses = body.contents[2].parts;
          assert.equal(responses[0].functionResponse.response.layers.length, 1);
          assert.ok(responses[1].functionResponse.response.error);
          assert.equal(
            body.contents[1].parts[0].functionCall.args.sceneId,
            key,
          );
          assert.deepEqual(
            body.toolConfig.functionCallingConfig.allowedFunctionNames,
            ["edit_object"],
          );
          return reply(call(other, "text", { motion: "type", text: "Привет" }));
        }
        assert.equal(body.toolConfig.functionCallingConfig.mode, "NONE");
        if (rounds === 3)
          return geminiPlanResponse({ scenes: [{ ...scene, id: key }] });
        assert.match(body.contents.at(-1).parts.at(-1).text, /scene IDs/);
        return geminiPlanResponse({
          scenes: [
            { ...scene, id: key },
            { ...scene, id: other },
          ],
        });
      },
    }),
  });
  await f.request("/workspace/project/chat", f.owner, {
    brief: "Смайлики под бит и чтобы напечаталось в конце",
    format: "9:16",
    submissionId: randomUUID(),
  });
  const state = await f.completed();
  assert.equal(
    state.attempts.at(-1)?.status,
    "succeeded",
    state.attempts.at(-1)?.error ?? "",
  );
  assert.equal(rounds, 4);
  assert.ok(state.video);
  const [first, last] = editPlan(state.video.plan).scenes;
  assert.notEqual(first.id, last.id);
  assert.notEqual(first.id, key);
  assert.equal(first.graphic?.layers?.length, 1);
  assert.notEqual(first.graphic?.layers?.[0].id, invented);
  assert.equal(first.graphic?.layers?.[0].expression, "wink");
  assert.equal(last.graphic?.layers?.[0].motion, "type");
});
test("an unsuccessful repair cannot save a partial or misdirected graphic plan", async (t) => {
  let rounds = 0;
  const sceneId = randomUUID();
  const f = await fixture(t, {
    planner: createGeminiPlanner({
      apiKey: "fixture",
      model: "gemini-3.5-flash-lite",
      request: async () => {
        rounds++;
        const args = {
          operation: "add",
          kind: "face",
          sceneId: rounds === 1 ? sceneId : randomUUID(),
          changes: { repeat: rounds === 1 ? 0 : 1 },
        };
        return Response.json({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [{ functionCall: { name: "edit_object", args } }],
              },
            },
          ],
        });
      },
    }),
  });
  await f.request("/workspace/project/chat", f.owner, {
    brief: "Добавь смайлик",
    format: "9:16",
    submissionId: randomUUID(),
  });
  const state = await f.completed();
  assert.equal(rounds, 2);
  assert.equal(state.versions.length, 0);
  assert.match(state.attempts.at(-1)?.error ?? "", /параметры слоя/);
});

for (const repair of [true, false]) {
  test(
    repair
      ? "conversation brief repairs a face-only result directly"
      : "an empty plan cannot satisfy a conversation request",
    async (t) => {
      const { materialId: _, ...scene } = titleScene("", 300);
      const blank = {
        ...scene,
        graphic: {
          ...scene.graphic,
          template: "blank",
          title: "",
          subtitle: "",
        },
      };
      let round = 0;
      const f = await fixture(t, {
        planner: createGeminiPlanner({
          apiKey: "fixture",
          model: "gemini-3.5-flash-lite",
          request: async (_url, init) => {
            const body = JSON.parse(String(init?.body));
            round++;
            if (round <= 2) {
              assert.deepEqual(
                body.toolConfig.functionCallingConfig.allowedFunctionNames,
                ["edit_object"],
              );
              const [tool] = body.tools[0].functionDeclarations;
              assert.deepEqual(tool.parametersJsonSchema.properties.kind.enum, [
                "chat",
              ]);
              assert.ok(
                tool.parametersJsonSchema.properties.changes.required.includes(
                  "dialogue",
                ),
              );
              if (!repair) return geminiPlanResponse({ scenes: [blank] });
              const args = {
                operation: "add",
                sceneId: scene.id,
                ...(round === 1
                  ? { kind: "face" }
                  : {
                      kind: "chat",
                      changes: {
                        dialogue: "Ola: Cześć! 🙂\\nJan: Hej! 🚀",
                        typing: true,
                        emojiMotion: true,
                        statusLanguage: "pl",
                      },
                    }),
              };
              return Response.json({
                candidates: [
                  {
                    finishReason: "STOP",
                    content: {
                      parts: [{ functionCall: { name: "edit_object", args } }],
                    },
                  },
                ],
              });
            }
            assert.fail("Unexpected plan reconstruction");
          },
        }),
      });
      await f.request("/workspace/project/chat", f.owner, {
        brief: repair
          ? "Создай анимированную переписку двух друзей на польском языке. Добавь эмодзи и эффект набора текста."
          : "Create a conversation with emoji",
        format: "9:16",
        submissionId: randomUUID(),
      });
      const state = await f.completed();
      if (!repair) {
        assert.equal(state.attempts[0].failure?.code, "conversation");
        assert.equal(state.versions.length, 0);
        assert.equal(round, 2);
        return;
      }
      assert.equal(
        state.attempts[0].status,
        "succeeded",
        state.attempts[0].error ?? "",
      );
      const { scenes } = editPlan(state.versions[0].plan);
      assert.equal(scenes.length, 1);
      assert.equal(
        scenes[0].graphic?.layers?.find((layer) => layer.kind === "chat")
          ?.statusLanguage,
        "pl",
      );
      assert.equal(round, 2);
    },
  );
}

test("uploaded audio stays private, separate from images and referenced by saved versions", async (t) => {
  const { pcmWav } = await import("../src/video/uploaded-audio.ts");
  const f = await fixture(t, {});
  const root = "/workspace/project";
  const form = new FormData();
  form.append(
    "audio",
    new Blob([pcmWav([new Float32Array(44100 * 2)])], { type: "audio/wav" }),
    "sample.wav",
  );
  form.append("name", "Test.wav");
  assert.equal((await f.request(`${root}/audio`, f.other, form)).status, 404);
  const response = await f.request(`${root}/audio`, f.owner, form);
  assert.equal(response.status, 201);
  const asset = await response.json();
  assert.equal(asset.durationFrames, 60);
  const range = await f.request(
    `${root}/materials/${asset.id}`,
    f.owner,
    undefined,
    "GET",
    { Range: "bytes=0-43" },
  );
  assert.equal(range.status, 206);
  assert.equal((await range.arrayBuffer()).byteLength, 44);
  assert.equal(range.headers.get("content-range"), "bytes 0-43/176444");
  assert.equal(
    (
      await f.request(
        `${root}/materials/${asset.id}`,
        f.owner,
        undefined,
        "GET",
        { Range: "bytes=999999-" },
      )
    ).status,
    416,
  );
  const project = await f.workspace();
  assert.equal(project.audioAssets?.[0].id, asset.id);
  assert.ok(!project.materials.some((m) => m.id === asset.id));
  const plan = {
    scenes: [titleScene("Audio", 30)],
    audio: {
      style: "upload",
      assetId: asset.id,
      durationFrames: 60,
      startFrame: 15,
      firstBeatFrame: 3,
      bpm: 120,
      volume: 50,
      sync: true,
    },
  };
  const save = (plan: object) =>
    f.request(
      `${root}/video`,
      f.owner,
      { videoId: null, revision: 0, plan },
      "PATCH",
    );
  assert.equal(
    (await save({ ...plan, audio: { ...plan.audio, durationFrames: 59 } }))
      .status,
    400,
  );
  assert.equal((await save(plan)).status, 200);
  assert.deepEqual((await f.workspace()).video?.plan.audio, plan.audio);
  assert.equal(
    (await f.request(`${root}/materials/${asset.id}`, f.other)).status,
    404,
  );
  assert.equal(
    (
      await f.request(
        `${root}/materials/${asset.id}`,
        f.owner,
        undefined,
        "DELETE",
      )
    ).status,
    409,
  );
});
