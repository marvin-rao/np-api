// @ts-ignore
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { appFetch, RequestMethod } from "./fetchUtils";
import { useAuthData } from "./provider";

type FetchOptions = {
  method?: RequestMethod;
  body?: any;
  headers?: Record<string, string>;
  queryString?: string;
};

type UsePostProps = {
  path: string;
  options?: FetchOptions;
};

export type RequestDeps = Array<string | undefined>;

/**
 * Whether the backend refused the request because nobody is signed in or the
 * sign-in has ended (backend helpers/authorizer.ts answers 403 with plain text
 * starting "Unauthorized"). Reads a copy, so the response can still be read.
 */
export const isSessionEnded = async (response: Response) =>
  response.status === 403 && (await response.clone().text().catch(() => "")).startsWith("Unauthorized");

/** What a request's error says when the sign-in has ended. */
export const SESSION_ENDED_MESSAGE = "You've been signed out. Sign in again to carry on.";

type RequestProps<ObjectType, SuccessResult> = {
  body: ObjectType;
  method: RequestMethod;
  onSuccess: (data: SuccessResult) => void;
  onError: (error: Error | null) => void;
  onLoadingChange: (loading: boolean) => void;
  url: string;
  enabled?: boolean;
  /** Called when the sign-in has ended, so the app can ask the person to sign in again. */
  onSessionExpired?: () => void;
};

export const apiRequest = async <ObjectType, SuccessResult>(
  props: RequestProps<ObjectType, SuccessResult>
): Promise<SuccessResult | undefined> => {
  const { onLoadingChange, onError, onSuccess, body, method, url } = props;
  const { enabled = true } = props;

  if (!enabled) {
    console.log("Not enabled");
    return;
  }

  if (!url) {
    alert("Dev:Provide url in Auth Context");
    return;
  }
  onError(null);
  onLoadingChange(true);

  try {
    const response = await appFetch({ method, url, body });

    if (!response.ok) {
      if (await isSessionEnded(response)) {
        props.onSessionExpired?.();
        onError(new Error(SESSION_ENDED_MESSAGE));
        return;
      }
      // Errors are JSON ({ message, data }); anything else is passed on as its text.
      const text = await response.text();
      let result: Error;
      try {
        result = JSON.parse(text);
      } catch {
        result = new Error(text || `Error: ${response.status}`);
      }
      console.log("error:result?.data", result);
      onError(result);
      return;
    }

    const result: SuccessResult = await response.json();
    if (onSuccess) {
      onSuccess(result);
    }
    return result;
  } catch (err) {
    onError(err as Error);
    onLoadingChange(false);
    return undefined;
  }
};

export const useRequest = <ObjectType, SuccessResult>(
  props: UsePostProps & {
    method: RequestMethod;
    options?: FetchOptions;
    enabled?: boolean;
  }
) => {
  const { path, method, options = {}, enabled = true } = props;
  const { apiBaseUrl, onSessionExpired } = useAuthData();
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<Error | null>(null);

  const submit = async (
    body: ObjectType,
    onSuccess?: (data: SuccessResult) => void
  ): Promise<SuccessResult | undefined> => {
    if (!apiBaseUrl) {
      alert("Dev:Provide apiBaseUrl in Auth Context");
      return;
    }

    console.log("Starting load");
    setLoading(true);

    apiRequest<ObjectType, SuccessResult>({
      onSuccess: (data) => {
        onSuccess?.(data);
        setLoading(false);
      },
      url: apiBaseUrl + path + (options?.queryString ?? ""),
      body,
      onError: (error) => {
        setError(error);
        console.log("GotError", error);
        setLoading(false);
      },
      onLoadingChange: setLoading,
      onSessionExpired,
      method,
      enabled,
    });
  };

  return { loading, error, submit };
};

// Hooks

type UseFetchWithTokenProps = {
  path: string;
  options: FetchOptions;
  deps?: Array<string | undefined | null>;
  enabled?: boolean;
  /** How long the cached data stays fresh before a background refetch (ms). */
  staleTime?: number;
  /** How long unused cached data is kept in memory (ms). */
  gcTime?: number;
  /**
   * Opt this query into long-lived caching that also survives reloads.
   * Sets a long stale/gc time and tags the query with `meta.persist` so a
   * `PersistQueryClientProvider` in the host app can write it to storage.
   */
  persist?: boolean;
};

export const useGet = <T,>(props: UseFetchWithTokenProps) => {
  const { apiBaseUrl, onSessionExpired } = useAuthData();
  const { path, options = {}, deps = [], enabled, persist } = props;

  const staleTime = props.staleTime ?? (persist ? 5 * 60 * 1000 : undefined);
  const gcTime = props.gcTime ?? (persist ? 24 * 60 * 60 * 1000 : undefined);

  const fetchData = async (): Promise<T | undefined> => {
    const response = await appFetch({
      method: options.method || "GET",
      url: apiBaseUrl + path + (options?.queryString ?? ""),
      body: options.body,
    });

    if (await isSessionEnded(response)) {
      onSessionExpired();
      throw new Error(SESSION_ENDED_MESSAGE);
    }

    if (!response.ok) {
      throw new Error(`Error: ${response.status}`);
    }

    return (await response.json())?.data ?? undefined;
  };

  const { refetch, data, error, isLoading } = useQuery({
    queryKey: [path, deps],
    queryFn: fetchData,
    enabled,
    staleTime,
    gcTime,
    meta: persist ? { persist: true } : undefined,
  });

  return { data: data, error: error, loading: isLoading, refetch };
};

export const usePost = <ObjectType, SuccessResult>(props: UsePostProps) => {
  return useRequest<ObjectType, SuccessResult>({
    path: props.path,
    method: "post",
    options: props.options || {},
  });
};

export const useDelete = <ObjectType, SuccessResult>(props: UsePostProps) => {
  return useRequest<ObjectType, SuccessResult>({
    path: props.path,
    method: "delete",
    options: props.options || {},
  });
};

export const usePatch = <ObjectType, SuccessResult>(props: UsePostProps) => {
  return useRequest<ObjectType, SuccessResult>({
    path: props.path,
    method: "PATCH",
    options: props.options,
  });
};
