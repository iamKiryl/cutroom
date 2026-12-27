import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import express, { type ErrorRequestHandler, type Request } from "express";
import multer from "multer";
import sharp from "sharp";
import type { ErrorCode } from "../i18n/resources.ts";
import type {
  Material,
  ProjectCard,
  PublishedProject,
} from "../projects/types.ts";
import { maxAudioBytes, wavFrames } from "../video/uploaded-audio.ts";
import {
  allowLogin,
  authenticate,
  emailPattern,
  endSession,
  getViewer,
  sessionCookie,
  sessionOptions,
  startSession,
} from "./auth.ts";
import { displayMaterialName, materialUsage } from "./materials.ts";
import { writeTransaction } from "./transaction.ts";
import { createVideoChat } from "./video-chat.ts";
import { createVideoExports } from "./video-exports.ts";
import {
  expireAttempts,
  readVideoState,
  restoreVersion,
  saveVideoEdit,
} from "./video-store.ts";

class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;

  constructor(status: number, message: string, code: ErrorCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const missing = () => new HttpError(404, "Проект не найден.", "missingProject");
const forbidden = () =>
  new HttpError(403, "У вас нет доступа к редактированию.", "noAccess");
const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: 10 * 1024 * 1024, files: 2, fields: 0 },
});

function readTitle(body: unknown) {
  const title = (body as { title?: unknown } | null)?.title;
  if (typeof title !== "string" || !title.trim() || title.trim().length > 100) {
    throw new HttpError(
      400,
      "Введите название от 1 до 100 символов.",
      "titleLength",
    );
  }
  return title.trim();
}

async function readImage(file: Express.Multer.File) {
  const bytes = file.buffer;
  const png = bytes
    .subarray(0, 8)
    .equals(Buffer.from("89504e470d0a1a0a", "hex"));
  const jpeg = bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
  const webp =
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP";
  if (!png && !jpeg && !webp)
    throw new HttpError(
      415,
      "Загрузите изображение PNG, JPEG или WebP.",
      "imageType",
    );
  try {
    const image = sharp(bytes, {
      limitInputPixels: 16_000_000,
      failOn: "warning",
    });
    const { format, pages } = await image.metadata();
    if ((pages ?? 1) !== 1 || format !== (png ? "png" : jpeg ? "jpeg" : "webp"))
      throw new Error();
    await image.stats();
  } catch {
    throw new HttpError(
      415,
      "Файл должен быть статичным изображением до 16 мегапикселей.",
      "imageSize",
    );
  }
  return {
    id: randomUUID(),
    name: file.originalname.slice(0, 180),
    mime: png ? "image/png" : jpeg ? "image/jpeg" : "image/webp",
    bytes,
  };
}

export function createApp(
  db: DatabaseSync,
  origin: string,
  serveClient = false,
  videoOptions?: Parameters<typeof createVideoChat>[1] &
    Parameters<typeof createVideoExports>[1],
) {
  const app = express();
  const submitVideo = createVideoChat(db, videoOptions);
  const exports = createVideoExports(db, videoOptions);
  app.disable("x-powered-by");
  const cookies = sessionOptions(origin);
  app.use("/api", (req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (
      ["POST", "PATCH", "DELETE"].includes(req.method) &&
      req.get("origin") !== origin
    ) {
      return next(
        new HttpError(403, "Недопустимый источник запроса.", "invalid"),
      );
    }
    next();
  });
  app.use("/api/workspace/:id/video", express.json({ limit: "512kb" }));
  app.use("/api", express.json({ limit: "8kb" }));

  function requireViewer(req: Request) {
    const viewer = getViewer(db, req);
    if (!viewer)
      throw new HttpError(401, "Войдите в Cutroom.", "loginRequired");
    return viewer;
  }

  function requireEditor(req: Request, id: string) {
    const viewer = requireViewer(req);
    const row = db
      .prepare(`
      SELECT p.id, p.owner_id, p.title, u.name AS author, pub.preview, pub.cover_url AS coverUrl
      FROM projects p JOIN users u ON u.id = p.owner_id
      LEFT JOIN publications pub ON pub.project_id = p.id WHERE p.id = ?
    `)
      .get(id) as
      | (ProjectCard & {
          owner_id: string;
          preview: PublishedProject["preview"] | null;
        })
      | undefined;
    if (!row) throw missing();
    if (row.owner_id !== viewer.id && viewer.role !== "admin") {
      throw row.preview ? forbidden() : missing();
    }
    return row;
  }

  app.get("/api/session", (req, res) => {
    res.json({ viewer: getViewer(db, req) });
  });
  app.post("/api/session", (req, res) => {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";
    const password = req.body?.password;
    const invalid = () =>
      new HttpError(401, "Неверный email или пароль.", "credentials");
    if (
      email.length > 254 ||
      !emailPattern.test(email) ||
      typeof password !== "string" ||
      password.length > 256
    )
      throw invalid();
    if (!allowLogin(db, req.ip ?? "unknown", email))
      throw new HttpError(
        429,
        "Повторите попытку через 15 минут.",
        "rateLimit",
      );
    const id = authenticate(db, email, password);
    if (!id) throw invalid();
    endSession(db, req);
    const { token, maxAge } = startSession(db, id);
    res
      .cookie(sessionCookie, token, { ...cookies, maxAge })
      .status(204)
      .end();
  });
  app.delete("/api/session", (req, res) => {
    endSession(db, req);
    res.clearCookie(sessionCookie, cookies).status(204).end();
  });

  app.get("/api/projects", (req, res) => {
    if (req.query.filter === "mine") {
      const viewer = requireViewer(req);
      return res.json(
        db
          .prepare(`
        SELECT p.id, p.title, u.name AS author, pub.cover_url AS coverUrl
        FROM projects p JOIN users u ON p.owner_id = u.id
        LEFT JOIN publications pub ON pub.project_id = p.id
        WHERE p.owner_id = ? ORDER BY p.created_at DESC, p.id
      `)
          .all(viewer.id),
      );
    }
    res.json(
      db
        .prepare(`
      SELECT project_id AS id, title, author, cover_url AS coverUrl FROM publications ORDER BY title, id
    `)
        .all(),
    );
  });
  app.get("/api/projects/:id/:file", (req, res) => {
    const { id, file } = req.params;
    if (file !== "video.mp4" && file !== "poster.jpg") throw missing();
    const versionId = exports.published(id);
    const path = versionId && exports.artifact(id, versionId, file);
    if (!path) throw missing();
    res.sendFile(path);
  });
  app.get("/api/projects/:id", (req, res) => {
    const row = db
      .prepare(`
      SELECT project_id AS id, title, author, cover_url AS coverUrl, preview
      FROM publications WHERE project_id = ?
    `)
      .get(req.params.id);
    if (!row) throw missing();
    res.json({
      ...row,
      ...(exports.published(req.params.id)
        ? { videoUrl: `/api/projects/${req.params.id}/video.mp4` }
        : {}),
    });
  });
  app.post("/api/projects", (req, res) => {
    const viewer = requireViewer(req);
    const id = randomUUID();
    db.prepare("INSERT INTO projects VALUES (?, ?, ?, ?)").run(
      id,
      viewer.id,
      readTitle(req.body),
      Date.now(),
    );
    res.status(201).json({ id });
  });
  app.get("/api/workspace/:id", (req, res) => {
    const { id, title, author, coverUrl, preview } = requireEditor(
      req,
      req.params.id,
    );
    const videoState = readVideoState(db, id);
    const usage = materialUsage(db, id);
    const materials = (
      db
        .prepare(
          "SELECT id, name FROM materials WHERE project_id = ? AND mime LIKE 'image/%' ORDER BY rowid",
        )
        .all(id) as Pick<Material, "id" | "name">[]
    ).map((item) => ({
      ...item,
      name: displayMaterialName(item.name),
      usage: usage.get(item.id) ?? null,
      url: `/api/workspace/${id}/materials/${item.id}`,
    }));
    const audioAssets = (
      db
        .prepare(
          "SELECT id, name, substr(bytes,1,44) AS bytes, length(bytes) AS totalBytes FROM materials WHERE project_id=? AND mime='audio/wav' ORDER BY rowid",
        )
        .all(id) as {
        id: string;
        name: string;
        bytes: Uint8Array;
        totalBytes: number;
      }[]
    ).flatMap((asset) => {
      const durationFrames = wavFrames(asset.bytes, 30, asset.totalBytes);
      return durationFrames
        ? [
            {
              id: asset.id,
              name: asset.name,
              durationFrames,
              url: `/api/workspace/${id}/materials/${asset.id}`,
            },
          ]
        : [];
    });
    res.json({
      ...(audioAssets.length ? { audioAssets } : {}),
      id,
      title,
      author,
      coverUrl,
      preview,
      materials,
      ...videoState,
      exports: exports.list(id),
      publishedVersionId: exports.published(id),
    });
  });
  app.post("/api/workspace/:id/chat", (req, res) => {
    const projectId = req.params.id;
    const authorize = () => requireEditor(req, projectId);
    if (authorize().preview === "audio-player")
      throw new HttpError(
        409,
        "Создайте черновик, чтобы сгенерировать ролик.",
        "draftRequired",
      );
    const result = submitVideo(projectId, req.body, authorize);
    res.status(result.status).json(result.body);
  });
  app.patch("/api/workspace/:id/video", (req, res) => {
    const { id, preview } = requireEditor(req, req.params.id);
    if (preview === "audio-player")
      throw new HttpError(
        409,
        "Создайте черновик, чтобы сохранить монтаж.",
        "draftRequired",
      );
    const result = saveVideoEdit(db, id, req.body);
    res.status(result.status).json(result.body);
  });
  app.post("/api/workspace/:id/versions/:version/restore", (req, res) => {
    const { id } = requireEditor(req, req.params.id);
    const version = restoreVersion(db, id, req.params.version);
    if (!version) throw new HttpError(404, "Версия не найдена.", "version");
    res.status(201).json(version);
  });
  app.post("/api/workspace/:id/versions/:version/export", (req, res) => {
    const { id } = requireEditor(req, req.params.id);
    const asset = exports.start(id, req.params.version);
    if (!asset) throw new HttpError(404, "Версия не найдена.", "version");
    res.status(asset.status === "pending" ? 202 : 200).json(asset);
  });
  app.get("/api/workspace/:id/versions/:version/video.mp4", (req, res) => {
    const { id } = requireEditor(req, req.params.id);
    const path = exports.artifact(id, req.params.version, "video.mp4");
    if (!path) throw new HttpError(404, "Экспорт ещё не готов.", "notReady");
    res.download(path, "cutroom.mp4");
  });
  app.post("/api/workspace/:id/versions/:version/publish", (req, res) => {
    const { id, title, author } = requireEditor(req, req.params.id);
    if (!exports.publish(id, req.params.version, title, author))
      throw new HttpError(
        409,
        "Сначала экспортируйте выбранную версию.",
        "exportFirst",
      );
    res.status(204).end();
  });
  app.patch("/api/workspace/:id", (req, res) => {
    const { id } = requireEditor(req, req.params.id);
    db.prepare("UPDATE projects SET title = ? WHERE id = ?").run(
      readTitle(req.body),
      id,
    );
    res.status(204).end();
  });
  app.post<{ id: string }>(
    "/api/workspace/:id/materials",
    (req, _res, next) => {
      requireEditor(req, req.params.id);
      next();
    },
    upload.array("images", 2),
    async (req, res) => {
      const { id } = requireEditor(req, req.params.id);
      const files = req.files as Express.Multer.File[] | undefined;
      if (!files?.length)
        throw new HttpError(400, "Выберите изображения.", "selectImage");
      const images = await Promise.all(files.map(readImage));
      requireEditor(req, id);
      const insert = db.prepare("INSERT INTO materials VALUES (?, ?, ?, ?, ?)");
      db.exec("BEGIN");
      try {
        for (const image of images)
          insert.run(image.id, id, image.name, image.mime, image.bytes);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      res.status(201).json({ uploaded: images.length });
    },
  );
  app.post<{ id: string }>(
    "/api/workspace/:id/audio",
    (req, _res, next) => {
      requireEditor(req, req.params.id);
      next();
    },
    multer({
      storage: multer.memoryStorage(),
      defParamCharset: "utf8",
      limits: { fileSize: maxAudioBytes, files: 1, fields: 1 },
    }).single("audio"),
    (req, res) => {
      const { id } = requireEditor(req, req.params.id);
      const bytes = req.file?.buffer;
      const durationFrames = bytes && wavFrames(bytes);
      if (!bytes || !durationFrames)
        throw new HttpError(400, "Invalid audio", "audioInvalid");
      const assetId = randomUUID();
      const name =
        typeof req.body?.name === "string"
          ? req.body.name.slice(0, 200)
          : "Audio";
      db.prepare("INSERT INTO materials VALUES (?, ?, ?, ?, ?)").run(
        assetId,
        id,
        name,
        "audio/wav",
        bytes,
      );
      res.status(201).json({
        id: assetId,
        name,
        durationFrames,
        url: `/api/workspace/${id}/materials/${assetId}`,
      });
    },
  );
  app.delete("/api/workspace/:id/materials/:material", (req, res) => {
    const { id } = requireEditor(req, req.params.id);
    const material = req.params.material;
    writeTransaction(db, () => {
      expireAttempts(db, id);
      if (materialUsage(db, id).has(material))
        throw new HttpError(
          409,
          "Изображение используется в ролике или при генерации.",
          "imageUsed",
        );
      const deleted = db
        .prepare("DELETE FROM materials WHERE project_id = ? AND id = ?")
        .run(id, material);
      if (!deleted.changes)
        throw new HttpError(404, "Изображение не найдено.", "imageMissing");
    });
    res.status(204).end();
  });
  app.delete("/api/workspace/:id", (req, res) => {
    const { id, preview } = requireEditor(req, req.params.id);
    if (preview === "audio-player")
      throw new HttpError(
        409,
        "Опубликованное демо защищено от удаления.",
        "protectedDemo",
      );
    const jobs = writeTransaction(db, () => {
      expireAttempts(db, id);
      if (
        db
          .prepare(
            "SELECT 1 FROM video_attempts WHERE project_id = ? AND status = 'pending'",
          )
          .get(id)
      )
        throw new HttpError(
          409,
          "Дождитесь завершения генерации перед удалением проекта.",
          "beforeDelete",
        );
      if (exports.list(id).some(({ status }) => status === "pending"))
        throw new HttpError(
          409,
          "Дождитесь завершения экспорта перед удалением проекта.",
          "waitExport",
        );
      const jobs = exports.jobs(id);
      db.prepare("DELETE FROM publications WHERE project_id = ?").run(id);
      db.prepare("DELETE FROM video_attempts WHERE project_id = ?").run(id);
      db.prepare("DELETE FROM materials WHERE project_id = ?").run(id);
      db.prepare("DELETE FROM projects WHERE id = ?").run(id);
      return jobs;
    });
    exports.removeFiles(jobs);
    res.status(204).end();
  });
  app.get("/api/workspace/:id/materials/:material", (req, res) => {
    const { id } = requireEditor(req, req.params.id);
    const file = db
      .prepare(
        "SELECT mime, bytes FROM materials WHERE id = ? AND project_id = ?",
      )
      .get(req.params.material, id) as
      | { mime: string; bytes: Uint8Array }
      | undefined;
    if (!file)
      throw new HttpError(404, "Изображение не найдено.", "imageMissing");
    if (file.mime === "audio/wav") {
      res.set("Accept-Ranges", "bytes");
      const length = file.bytes.byteLength;
      const range = req.range(length);
      if (range === -1) {
        res.set("Content-Range", `bytes */${length}`).status(416).end();
        return;
      }
      if (
        Array.isArray(range) &&
        range.type === "bytes" &&
        range.length === 1
      ) {
        const { start, end } = range[0];
        res
          .status(206)
          .set("Content-Range", `bytes ${start}-${end}/${length}`)
          .type(file.mime)
          .send(Buffer.from(file.bytes.subarray(start, end + 1)));
        return;
      }
    }
    res.type(file.mime).send(Buffer.from(file.bytes));
  });
  app.use("/api", (_req, _res, next) =>
    next(new HttpError(404, "Маршрут не найден.", "file")),
  );

  if (serveClient) {
    const dist = resolve("dist");
    app.use(express.static(dist));
    app.get(["/", "/projects/:id"], (_req, res) =>
      res.sendFile(resolve(dist, "index.html")),
    );
  }

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message, code: error.code });
    } else if (error instanceof multer.MulterError) {
      res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
        code: _req.path.endsWith("/audio") ? "audioInvalid" : "upload",
        error: "Загрузите до двух изображений за раз, до 10 МБ каждое.",
      });
    } else if (error.status === 416) {
      res.status(416).end();
    } else if (error.status === 404) {
      res.status(404).json({ code: "file", error: "Файл не найден." });
    } else if (error.status === 400 || error.status === 413) {
      res
        .status(error.status)
        .json({ code: "invalid", error: "Некорректный запрос." });
    } else {
      console.error(error);
      res
        .status(500)
        .json({ code: "internal", error: "Внутренняя ошибка Cutroom." });
    }
  };
  app.use(handleError);
  return app;
}
