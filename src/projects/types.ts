export type Role = "user" | "admin";
export type Viewer = { id: string; name: string; role: Role };

export type ProjectCard = {
  id: string;
  title: string;
  author: string;
  coverUrl: string | null;
};

export type PublishedProject = ProjectCard & { preview: "audio-player" };
export type Material = { id: string; name: string; url: string };
export type Workspace = ProjectCard & {
  preview: PublishedProject["preview"] | null;
  materials: Material[];
};
