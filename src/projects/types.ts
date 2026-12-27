import type { Failure } from "../i18n/generation.ts";
import type { FrameFormat, ProjectVideo } from "../video/project-plan.ts";

export type Role = "user" | "admin";
export type Viewer = { id: string; name: string; role: Role };

export type ProjectCard = {
  id: string;
  title: string;
  author: string;
  coverUrl: string | null;
};

export type PublishedProject = ProjectCard & {
  preview: "audio-player" | "published-video";
  videoUrl?: string;
};
export type Material = {
  id: string;
  name: string;
  url: string;
  usage: "saved" | "pending" | null;
};
export type AudioAsset = {
  id: string;
  name: string;
  url: string;
  durationFrames: number;
};
export type VideoAttempt = {
  submissionId: string;
  baseVersionId: string | null;
  canRetry: boolean;
  brief: string;
  format?: FrameFormat;
  materialIds: string[];
  status: "pending" | "succeeded" | "failed";
  error: string | null;
  failure?: Failure;
};

export type VideoVersion = ProjectVideo & {
  createdAt: number;
  materialIds: string[];
  parentId: string | null;
  source: "generated" | "edit" | "revision" | "restored";
};

export type VideoExport = {
  versionId: string;
  status: "pending" | "ready" | "failed";
};

export type Workspace = ProjectCard & {
  preview: PublishedProject["preview"] | null;
  materials: Material[];
  audioAssets?: AudioAsset[];
  attempts: VideoAttempt[];
  video: ProjectVideo | null;
  versions: VideoVersion[];
  exports: VideoExport[];
  publishedVersionId: string | null;
};
