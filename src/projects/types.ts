import type { ProjectVideo } from "../video/project-plan.ts";

export type Role = "user" | "admin";
export type Viewer = { id: string; name: string; role: Role };

export type ProjectCard = {
  id: string;
  title: string;
  author: string;
  coverUrl: string | null;
};

export type PublishedProject = ProjectCard & { preview: "audio-player" };
export type Material = {
  id: string;
  name: string;
  url: string;
  usage: "saved" | "pending" | null;
};
export type VideoAttempt = {
  submissionId: string;
  brief: string;
  materialIds: [string, string];
  status: "pending" | "succeeded" | "failed";
  error: string | null;
};

export type Workspace = ProjectCard & {
  preview: PublishedProject["preview"] | null;
  materials: Material[];
  attempts: VideoAttempt[];
  video: ProjectVideo | null;
};
