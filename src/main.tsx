import { type FormEvent, useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, errorMessage, json, useResource } from "./projects/api";
import { Gallery } from "./projects/Gallery";
import { Link, navigate, Skeleton, useRoute } from "./projects/navigation";
import { ProjectPage } from "./projects/ProjectPage";
import type { ProjectCard, Viewer } from "./projects/types";
import "./screen.css";
import "./studio.css";

type LoginIntent = "mine" | "create" | "stay";

function App() {
  const route = useRoute();
  const [galleryCache] = useState(() => new Map<string, ProjectCard[]>());
  const load = useCallback(
    (signal: AbortSignal) =>
      api<{ viewer: Viewer | null }>("/session", { signal }),
    [],
  );
  const { data, error, retry } = useResource(load);
  const [intent, setIntent] = useState<LoginIntent | null>(null);
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState(false);
  const id = /^\/projects\/([\w-]+)\/?$/.exec(location.pathname)?.[1];

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setFailure("");
    try {
      await api(
        "/session",
        json("POST", {
          email: data.get("email"),
          password: data.get("password"),
        }),
      );
      if (intent === "mine") navigate("/?filter=mine", true);
      else if (intent === "create") navigate("/?new=1", true);
      setIntent(null);
      setPending(false);
      galleryCache.clear();
      retry();
    } catch (error) {
      setFailure(errorMessage(error));
      setPending(false);
    }
  }

  async function logout() {
    try {
      await api("/session", { method: "DELETE" });
      galleryCache.clear();
      navigate("/", true);
      retry();
    } catch (error) {
      setFailure(errorMessage(error));
    }
  }

  return (
    <>
      <header className="site-header">
        <Link className="brand" href="/">
          Cutroom
        </Link>
        {data &&
          (data.viewer ? (
            <div className="account">
              <span>{data.viewer.name}</span>
              <button type="button" onClick={logout}>
                Выйти
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setIntent("stay")}>
              Войти
            </button>
          ))}
      </header>
      {error && (
        <p className="shell" role="alert">
          {error}{" "}
          <button type="button" onClick={retry}>
            Повторить
          </button>
        </p>
      )}
      {!data && !error && (
        <div className="shell">
          <Skeleton />
        </div>
      )}
      {intent ? (
        <main className="shell">
          <form className="panel login" onSubmit={login}>
            <h1>Вход в Cutroom</h1>
            <label>
              Email
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              Пароль
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <div className="account">
              <button className="primary" type="submit" disabled={pending}>
                Войти
              </button>
              <button
                type="button"
                onClick={() => {
                  setIntent(null);
                  setFailure("");
                }}
                disabled={pending}
              >
                Отмена
              </button>
            </div>
            {failure && <p role="alert">{failure}</p>}
          </form>
        </main>
      ) : (
        <>
          {failure && (
            <p className="shell" role="alert">
              {failure}
            </p>
          )}
          {data &&
            (id ? (
              <ProjectPage key={id} id={id} viewer={data.viewer} />
            ) : (
              <Gallery
                entry={route}
                cache={galleryCache}
                viewer={data.viewer}
                askLogin={setIntent}
              />
            ))}
        </>
      )}
    </>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
