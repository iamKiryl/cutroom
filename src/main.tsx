import { type FormEvent, useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import { useTranslation } from "react-i18next";
import { LanguagePicker } from "./i18n/LanguagePicker";
import { api, errorMessage, json, useResource } from "./projects/api";
import { Gallery } from "./projects/Gallery";
import { Link, navigate, Skeleton, useRoute } from "./projects/navigation";
import { ProjectPage } from "./projects/ProjectPage";
import type { ProjectCard, Viewer } from "./projects/types";
import "./screen.css";
import "./studio.css";

type LoginIntent = "mine" | "create" | "stay";

function App() {
  const { t } = useTranslation("common");
  const route = useRoute();
  const [galleryCache] = useState(() => new Map<string, ProjectCard[]>());
  const load = useCallback(
    (signal: AbortSignal) =>
      api<{ viewer: Viewer | null }>("/session", { signal }),
    [],
  );
  const { data, error, retry } = useResource(load);
  const [intent, setIntent] = useState<LoginIntent | null>(null);
  const [failure, setFailure] = useState<Error>();
  const [pending, setPending] = useState(false);
  const id = /^\/projects\/([\w-]+)\/?$/.exec(location.pathname)?.[1];

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setFailure(undefined);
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
      setFailure(error instanceof Error ? error : new Error());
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
      setFailure(error instanceof Error ? error : new Error());
    }
  }

  return (
    <>
      <header className="site-header">
        <Link className="brand" href="/">
          Cutroom
        </Link>
        <LanguagePicker />
        {data &&
          (data.viewer ? (
            <div className="account">
              <span>{data.viewer.name}</span>
              <button type="button" onClick={logout}>
                {t("signOut")}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setIntent("stay")}>
              {t("signIn")}
            </button>
          ))}
      </header>
      {error && (
        <p className="shell" role="alert">
          {errorMessage(error)}{" "}
          <button type="button" onClick={retry}>
            {t("retry")}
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
            <h1>{t("login")}</h1>
            <label>
              {t("email")}
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              {t("password")}
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <div className="account">
              <button className="primary" type="submit" disabled={pending}>
                {t("signIn")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIntent(null);
                  setFailure(undefined);
                }}
                disabled={pending}
              >
                {t("cancel")}
              </button>
            </div>
            {failure && <p role="alert">{errorMessage(failure)}</p>}
          </form>
        </main>
      ) : (
        <>
          {failure && (
            <p className="shell" role="alert">
              {errorMessage(failure)}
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
