import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type SetStateAction,
} from "react";
import { api } from "./api";

const pageSize = 50;
type RequestMode = "initial" | "append" | "refresh";

type PagesState<T> = {
  path: string | null;
  pages: T[];
  total: number;
  pending: RequestMode | null;
  error: string;
  moreError: string;
  errorStatus: number | null;
};

function emptyPages<T>(path: string | null): PagesState<T> {
  return {
    path,
    pages: [],
    total: 0,
    pending: path ? "initial" : null,
    error: "",
    moreError: "",
    errorStatus: null,
  };
}

export function useRemotePages<T extends { total: number }>(
  path: string | null,
) {
  const [state, setState] = useState(() => emptyPages<T>(path));
  const livePath = useRef(path);
  livePath.current = path;
  const request = useRef<AbortController | null>(null);

  const run = useCallback(
    async (mode: RequestMode, loaded: number) => {
      if (!path || livePath.current !== path) return;
      if (mode === "append" && request.current) return;
      request.current?.abort();

      const controller = new AbortController();
      request.current = controller;
      const { signal } = controller;
      const isCurrent = () => !signal.aborted && livePath.current === path;
      setState((previous) =>
        mode === "initial" || previous.path !== path
          ? emptyPages<T>(path)
          : {
              ...previous,
              pending: mode,
              error: "",
              moreError: "",
              errorStatus: null,
            },
      );

      const separator = path.includes("?") ? "&" : "?";
      const fetchPage = (page: number) =>
        api<T>(`${path}${separator}page=${page}&pageSize=${pageSize}`, {
          signal,
        });
      try {
        const first = await fetchPage(mode === "append" ? loaded + 1 : 1);
        const response = [first];
        if (mode === "refresh") {
          // Refresh the visible prefix together so reordered rows can cross page boundaries.
          const lastPage = Math.min(loaded, Math.ceil(first.total / pageSize));
          for (let page = 2; page <= lastPage && isCurrent(); page += 1) {
            response.push(await fetchPage(page));
          }
        }
        if (!isCurrent()) return;
        setState((previous) =>
          previous.path === path
            ? {
                ...previous,
                pages:
                  mode === "append" ? [...previous.pages, first] : response,
                total: (response.at(-1) ?? first).total,
                pending: null,
              }
            : previous,
        );
      } catch (error) {
        if (!isCurrent()) return;
        const message =
          error instanceof Error
            ? error.message
            : "Não foi possível carregar a lista.";
        const status =
          typeof error === "object" &&
          error !== null &&
          "status" in error &&
          typeof error.status === "number"
            ? error.status
            : null;
        const inaccessible = status === 401 || status === 403 || status === 404;
        setState((previous) => {
          if (previous.path !== path) return previous;
          if (inaccessible) {
            return {
              ...emptyPages<T>(path),
              pending: null,
              error: message,
              errorStatus: status,
            };
          }
          return {
            ...previous,
            pending: null,
            error: mode === "append" ? "" : message,
            moreError: mode === "append" ? message : "",
            errorStatus: status,
          };
        });
      } finally {
        if (request.current === controller) request.current = null;
      }
    },
    [path],
  );

  useEffect(() => {
    if (path) void run("initial", 0);
    else setState(emptyPages(null));
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [path, run]);

  const current = state.path === path ? state : emptyPages<T>(path);
  const loaded = current.pages.length;
  const hasMore = loaded > 0 && loaded * pageSize < current.total;

  const loadMore = useCallback(() => {
    if (hasMore) void run("append", loaded);
  }, [run, hasMore, loaded]);
  const refresh = useCallback(() => {
    void run(loaded ? "refresh" : "initial", loaded);
  }, [run, loaded]);
  const setPages = useCallback(
    (value: SetStateAction<T[]>) => {
      if (livePath.current !== path) return;
      setState((previous) =>
        previous.path === path
          ? {
              ...previous,
              pages:
                typeof value === "function" ? value(previous.pages) : value,
            }
          : previous,
      );
    },
    [path],
  );

  return {
    pages: current.pages,
    total: current.total,
    loading: current.pending === "initial",
    loadingMore: current.pending === "append",
    refreshing: current.pending === "refresh",
    error: current.error,
    moreError: current.moreError,
    errorStatus: current.errorStatus,
    hasMore,
    loadMore,
    refresh,
    refreshInBackground: refresh,
    setPages,
  };
}
