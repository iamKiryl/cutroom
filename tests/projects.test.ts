import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import type { ProjectCard, Workspace } from "../src/projects/types.ts";
import { createApp } from "../src/server/app.ts";
import { addUser } from "../src/server/auth.ts";
import { openStore } from "../src/server/store.ts";

const password = "test-fixture-password";
const origin = "http://127.0.0.1:5173";
const json = (body: object) => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

async function listen(db: ReturnType<typeof openStore>) {
  const server = createApp(db, origin).listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api`;
  const request = (path: string, init: RequestInit = {}, cookie = "") => {
    const headers = new Headers(init.headers);
    if (!headers.has("Origin")) headers.set("Origin", origin);
    if (cookie) headers.set("Cookie", cookie);
    return fetch(`${base}${path}`, { ...init, headers });
  };
  return { server, request };
}

const close = (server: Server) =>
  new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );

test("gallery, persistent drafts, and editor authorization", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "cutroom-test-"));
  const path = join(directory, "projects.sqlite");
  let db = openStore(path);
  let http = await listen(db);
  t.after(async () => {
    await close(http.server);
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });

  addUser(db, "owner@example.test", "Owner", password, "user");
  addUser(db, "reader@example.test", "Reader", password, "user");
  addUser(db, "admin@example.test", "Admin", password, "admin");
  async function login(name: string) {
    const res = await http.request("/session", {
      method: "POST",
      ...json({ email: `${name}@example.test`, password }),
    });
    assert.equal(res.status, 204);
    const cookie = res.headers.get("Set-Cookie");
    assert.ok(cookie);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    return cookie.split(";")[0];
  }

  await t.test("guest sees only public metadata and the demo", async () => {
    const listing = (await (
      await http.request("/projects")
    ).json()) as ProjectCard[];
    assert.deepEqual(
      listing.map(({ id }) => id),
      ["audio-player"],
    );
    const demo = await (await http.request("/projects/audio-player")).json();
    assert.deepEqual(Object.keys(demo).sort(), [
      "author",
      "coverUrl",
      "id",
      "preview",
      "title",
    ]);
    assert.equal(demo.preview, "audio-player");
    assert.equal((await http.request("/projects?filter=mine")).status, 401);
    assert.equal(
      (
        await http.request("/projects", {
          method: "POST",
          ...json({ title: "Draft" }),
        })
      ).status,
      401,
    );
  });

  const owner = await login("owner");
  const reader = await login("reader");
  const admin = await login("admin");
  const create = await http.request(
    "/projects",
    { method: "POST", ...json({ title: "Draft" }) },
    owner,
  );
  assert.equal(create.status, 201);
  const { id } = (await create.json()) as { id: string };
  const workspace = `/workspace/${id}`;
  let materialPath = "";

  await t.test(
    "the owner uploads two images and still sees the draft after restart",
    async () => {
      const png = await sharp({
        create: { width: 2, height: 2, channels: 3, background: "red" },
      })
        .png()
        .toBuffer();
      const image = new Blob([Uint8Array.from(png)], { type: "image/png" });
      const wrong = new FormData();
      wrong.append("images", image, "good.png");
      wrong.append("images", new Blob(["wrong"]), "bad.png");
      assert.equal(
        (
          await http.request(
            `${workspace}/materials`,
            { method: "POST", body: wrong },
            owner,
          )
        ).status,
        415,
      );
      const rejected = (await (
        await http.request(workspace, {}, owner)
      ).json()) as Workspace;
      assert.deepEqual(rejected.materials, []);
      const images = new FormData();
      images.append("images", image, "phone.png");
      images.append("images", image, "desktop.png");
      assert.equal(
        (
          await http.request(
            `${workspace}/materials`,
            { method: "POST", body: images },
            owner,
          )
        ).status,
        201,
      );

      await close(http.server);
      db.close();
      db = openStore(path);
      http = await listen(db);
      const all = (await (
        await http.request("/projects", {}, owner)
      ).json()) as ProjectCard[];
      const mine = (await (
        await http.request("/projects?filter=mine", {}, owner)
      ).json()) as ProjectCard[];
      assert.deepEqual(
        all.map((item) => item.id),
        ["audio-player"],
      );
      assert.deepEqual(
        mine.map((item) => item.id),
        [id],
      );
      const state = (await (
        await http.request(workspace, {}, owner)
      ).json()) as Workspace;
      assert.deepEqual(
        state.materials.map((item) => item.name),
        ["phone.png", "desktop.png"],
      );
      materialPath = state.materials[0].url.slice(4);
      const file = await http.request(materialPath, {}, owner);
      assert.equal(file.headers.get("Content-Type"), "image/png");
      assert.equal(file.headers.get("Cache-Control"), "no-store");
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
    },
  );

  await t.test(
    "another user can watch the demo but cannot modify or read private projects",
    async () => {
      const patch = { method: "PATCH", ...json({ title: "Rejected" }) };
      const demo = await http.request("/projects/audio-player", {}, reader);
      assert.equal(demo.status, 200);
      assert.equal(
        (await http.request("/workspace/audio-player", patch, reader)).status,
        403,
      );
      assert.equal((await http.request(workspace, {}, reader)).status, 404);
      assert.equal((await http.request(workspace, patch, reader)).status, 404);
      assert.equal(
        (
          await http.request(
            `${workspace}/materials`,
            { method: "POST" },
            reader,
          )
        ).status,
        404,
      );
      assert.equal(
        (await http.request(`/projects/${id}`, {}, reader)).status,
        404,
      );
      assert.equal((await http.request(materialPath, {}, reader)).status, 404);
    },
  );

  await t.test(
    "administrator edits the draft and cross-origin writes still fail",
    async () => {
      assert.equal((await http.request(workspace, {}, admin)).status, 200);
      assert.equal(
        (
          await http.request(
            workspace,
            { method: "PATCH", ...json({ title: "Updated" }) },
            admin,
          )
        ).status,
        204,
      );
      const state = (await (
        await http.request(workspace, {}, owner)
      ).json()) as Workspace;
      assert.equal(state.title, "Updated");

      const crossOrigin = json({ title: "Rejected" });
      const headers = {
        ...crossOrigin.headers,
        Origin: "https://example.test",
      };
      assert.equal(
        (
          await http.request(
            workspace,
            { method: "PATCH", ...crossOrigin, headers },
            admin,
          )
        ).status,
        403,
      );
      assert.equal(
        (await http.request("/session", { method: "DELETE" }, admin)).status,
        204,
      );
      assert.equal((await http.request(workspace, {}, admin)).status, 401);
    },
  );
});
