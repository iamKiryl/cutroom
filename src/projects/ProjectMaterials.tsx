import { useEffect, useRef, useState } from "react";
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
          Закрыть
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
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<Material>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const path = `/workspace/${project.id}/materials`;

  function select(next: File[]) {
    if (!next.length || busy) return;
    setMessage("");
    if (
      next.length > 2 ||
      next.some(
        (file) =>
          file.size > 10 * 1024 * 1024 ||
          (!/^image\/(png|jpeg|webp)$/i.test(file.type) &&
            !/\.(png|jpe?g|webp)$/i.test(file.name)),
      )
    ) {
      setError("Выберите до двух PNG, JPEG или WebP до 10 МБ каждый.");
      return;
    }
    setError("");
    setFiles(next);
  }

  async function upload() {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const body = new FormData();
      for (const file of files) body.append("images", file);
      await api(path, { method: "POST", body });
      setFiles([]);
      await refresh();
      setMessage("Изображения загружены.");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function remove(material: Material) {
    if (!window.confirm(`Удалить изображение «${material.name}»?`)) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await api(`${path}/${material.id}`, { method: "DELETE" });
      await refresh();
      setMessage("Изображение удалено.");
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel workspace" aria-label="Материалы">
      <div className="page-heading">
        <h2>Материалы</h2>
        <span className="muted">Загружено: {project.materials.length}</span>
      </div>
      <label
        className="material-drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          select(Array.from(event.dataTransfer.files));
        }}
      >
        Добавить изображения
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
        <span className="muted">
          Перетащите сюда до двух файлов PNG, JPEG или WebP, до 10 МБ каждый.
        </span>
      </label>
      {files.length > 0 && (
        <>
          <ul className="materials" aria-label="Готовы к загрузке">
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
                  Убрать из загрузки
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
            Загрузить {files.length === 1 ? "изображение" : "изображения"}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {project.materials.length > 0 && (
        <ul className="materials" aria-label="Загруженные изображения">
          {project.materials.map((material) => (
            <li key={material.id}>
              <button
                type="button"
                className="material-card"
                onClick={() => setPreview(material)}
                aria-label={`Смотреть ${material.name}`}
              >
                <img src={material.url} alt="" />
                <span>{material.name}</span>
              </button>
              {material.usage ? (
                <small className="muted">
                  {material.usage === "saved"
                    ? "Используется в сохранённом ролике"
                    : "Используется при генерации"}
                </small>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(material)}
                  aria-label={`Удалить ${material.name}`}
                >
                  Удалить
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
