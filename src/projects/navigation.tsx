import { type ComponentProps, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "../i18n";

type Entry = { url: string; index: number; scroll: number };
let current: Entry = {
  url: location.pathname + location.search,
  index: history.state?.index ?? 0,
  scroll: window.scrollY,
};
history.replaceState(current, "");
history.scrollRestoration = "manual";
const scrollByEntry = new Map<number, number>();
let blocked = false;
export function useDraftGuard(dirty: boolean) {
  useLayoutEffect(() => {
    blocked = dirty;
    return () => {
      blocked = false;
    };
  }, [dirty]);
}
function mayLeave() {
  return !blocked || window.confirm(i18n.t("leave"));
}
export function navigate(url: string, replace = false) {
  if (!replace && (url === current.url || !mayLeave())) return;
  const next = { url, index: current.index + (replace ? 0 : 1), scroll: 0 };
  if (replace) history.replaceState(next, "", url);
  else {
    history.replaceState({ ...current, scroll: window.scrollY }, "");
    history.pushState(next, "", url);
  }
  scrollByEntry.delete(next.index);
  current = next;
  window.dispatchEvent(new Event("cutroom:navigate"));
}
export function useRoute() {
  const [entry, setEntry] = useState(current);
  useLayoutEffect(() => {
    function change() {
      setEntry(current);
    }
    function pop() {
      const target = history.state as Entry | null;
      if (!target || target.index === current.index) return;
      if (!mayLeave()) {
        history.go(current.index - target.index);
        return;
      }
      current = {
        ...target,
        scroll: scrollByEntry.get(target.index) ?? target.scroll,
      };
      change();
    }
    function remember() {
      if (location.pathname !== "/" || history.state?.index !== current.index)
        return;
      scrollByEntry.set(current.index, window.scrollY);
    }
    window.addEventListener("scroll", remember, { passive: true });
    window.addEventListener("popstate", pop);
    window.addEventListener("cutroom:navigate", change);
    return () => {
      window.removeEventListener("popstate", pop);
      window.removeEventListener("scroll", remember);
      window.removeEventListener("cutroom:navigate", change);
    };
  }, []);
  useLayoutEffect(() => {
    window.scrollTo(0, entry.scroll);
  }, [entry]);
  return entry;
}
export function Link({
  href,
  ...props
}: ComponentProps<"a"> & { href: string }) {
  return (
    <a
      {...props}
      href={href}
      onClick={(e) => {
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          e.altKey ||
          props.target ||
          props.download
        )
          return;
        e.preventDefault();
        navigate(href);
      }}
    />
  );
}
export function Skeleton({ cards = false }: { cards?: boolean }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-label={t("loading")}
      className={cards ? "skeleton gallery" : "skeleton loading-frame"}
    >
      {cards ? (
        <>
          <div />
          <div />
          <div />
        </>
      ) : (
        <div />
      )}
    </div>
  );
}
