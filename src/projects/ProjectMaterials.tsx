import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, errorMessage } from "./api";
import type { Material, Workspace } from "./types";

function PendingImage({ file }: { file: File }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img ref={image} alt="" />;
}

function MaterialPreview({
  material,
  close,
}: {
  material: Material;
  close: () => void;
}) {
  const { t } = useTranslation("editor");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      className="material-preview"
      ref={dialog}
      onClose={close}
      aria-label={material.name}
    >
      <div className="page-heading">
        <strong>{material.name}</strong>
        <button type="button" onClick={() => dialog.current?.close()}>
          {t("close")}
        </button>
      </div>
      <img src={material.url} alt={material.name} />
    </dialog>
  );
}

export function ProjectMaterials({
  project,
  refresh,
}: {
  project: Workspace;
  refresh: () => Promise<void>;
}) {
  const { t } = useTranslation("editor");
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<Material>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"uploaded" | "removed">();
  const [error, setError] = useState<Error | "selectFiles">();
  const path = `/workspace/${project.id}/materials`;

  function select(next: File[]) {
    if (!next.length || busy) return;
    setMessage(undefined);
    if (
      next.length > 2 ||
      next.some(
        (file) =>
          file.size > 10 * 1024 * 1024 ||
          (!/^image\/(png|jpeg|webp)$/i.test(file.type) &&
            !/\.(png|jpe?g|webp)$/i.test(file.name)),
      )
    ) {
      setError("selectFiles");
      return;
    }
    setError(undefined);
    setFiles(next);
  }

  async function upload() {
    setBusy(true);
    setMessage(undefined);
    setError(undefined);
    try {
      const body = new FormData();
      for (const file of files) body.append("images", file);
      await api(path, { method: "POST", body });
      setFiles([]);
      await refresh();
      setMessage("uploaded");
    } catch (error) {
      setError(error instanceof Error ? error : new Error());
    } finally {
      setBusy(false);
    }
  }

  async function remove(material: Material) {
    if (!window.confirm(t("removeImage", { name: material.name }))) return;
    setBusy(true);
    setMessage(undefined);
    setError(undefined);
    try {
      await api(`${path}/${material.id}`, { method: "DELETE" });
      await refresh();
      setMessage("removed");
    } catch (error) {
      setError(error instanceof Error ? error : new Error());
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel workspace" aria-label={t("assets")}>
      <div className="page-heading">
        <h2>{t("assets")}</h2>
        <span className="muted">
          {t("total")} · {project.materials.length}
        </span>
      </div>
      <label
        className="material-drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          select(Array.from(event.dataTransfer.files));
        }}
      >
        {t("addImages")}
        <input
          type="file"
          name="images"
          accept="image/png,image/jpeg,image/webp"
          multiple
          disabled={busy}
          onChange={(event) => {
            select(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = "";
          }}
        />
        <span className="muted">{t("drop")}</span>
      </label>
      {files.length > 0 && (
        <>
          <ul className="materials" aria-label={t("ready")}>
            {files.map((file, index) => (
              <li key={`${file.name}-${file.size}-${file.lastModified}`}>
                <PendingImage file={file} />
                <span>{file.name}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setFiles((items) =>
                      items.filter((_, position) => position !== index),
                    )
                  }
                >
                  {t("removeUpload")}
                </button>
              </li>
            ))}
          </ul>
          <button
            className="primary"
            type="button"
            onClick={upload}
            disabled={busy}
          >
            {files.length === 1 ? t("uploadOne") : t("uploadTwo")}
          </button>
        </>
      )}
      {error && (
        <p role="alert">
          {error === "selectFiles" ? t(error) : errorMessage(error)}
        </p>
      )}
      {message && <p role="status">{t(message)}</p>}
      {project.materials.length > 0 && (
        <ul className="materials" aria-label={t("uploadedFiles")}>
          {project.materials.map((material) => (
            <li key={material.id}>
              <button
                type="button"
                className="material-card"
                onClick={() => setPreview(material)}
                aria-label={t("view", { name: material.name })}
              >
                <img src={material.url} alt="" />
                <span>{material.name}</span>
              </button>
              {material.usage ? (
                <small className="muted">
                  {material.usage === "saved" ? t("used") : t("generating")}
                </small>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(material)}
                  aria-label={t("deleteFile", { name: material.name })}
                >
                  {t("delete")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {preview && (
        <MaterialPreview
          material={preview}
          close={() => setPreview(undefined)}
        />
      )}
    </section>
  );
}
