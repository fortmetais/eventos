import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMeetingLiveRefresh } from "./useMeetingLiveRefresh";
import type { MeetingAttendanceDetail } from "./meetings";
import { ApiError } from "./api";

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("./api", async () => ({
  ...(await vi.importActual("./api")),
  api: mocks.api,
}));
afterEach(() => {
  vi.restoreAllMocks();
  mocks.api.mockReset();
});
const updated = { meeting: { revision: 2 } } as MeetingAttendanceDetail;

describe("Atualização automática da chamada", () => {
  it("consulta ao retornar à tela e a cada 30 segundos, sem consultar enquanto oculta", async () => {
    const interval = vi.spyOn(window, "setInterval");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    mocks.api.mockResolvedValue(updated);
    const onRefresh = vi.fn();
    const { unmount } = renderHook(() =>
      useMeetingLiveRefresh("/meeting", {
        paused: false,
        onRefresh,
        onAccessLost: vi.fn(),
      }),
    );
    expect(mocks.api).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledWith(updated));
    const tick = interval.mock.calls.find(
      ([, delay]) => delay === 30_000,
    )![0] as () => void;
    act(tick);
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(2));
    hidden.mockReturnValue(true);
    act(tick);
    expect(mocks.api).toHaveBeenCalledTimes(2);
    hidden.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(3));
    unmount();
    act(() => window.dispatchEvent(new Event("focus")));
    expect(mocks.api).toHaveBeenCalledTimes(3);
  });

  it("não aplica resposta antiga durante edição, gravação ou troca de reunião", async () => {
    let finish!: (data: MeetingAttendanceDetail) => void;
    mocks.api.mockImplementation(
      () =>
        new Promise<MeetingAttendanceDetail>((resolve) => {
          finish = resolve;
        }),
    );
    const onRefresh = vi.fn();
    const { rerender } = renderHook(
      ({ paused, path }) =>
        useMeetingLiveRefresh(path, {
          paused,
          onRefresh,
          onAccessLost: vi.fn(),
        }),
      { initialProps: { paused: false, path: "/meeting" } },
    );
    act(() => window.dispatchEvent(new Event("focus")));
    act(() => window.dispatchEvent(new Event("focus")));
    expect(mocks.api).toHaveBeenCalledTimes(1);
    const signal = mocks.api.mock.calls[0][1].signal as AbortSignal;
    rerender({ paused: true, path: "/meeting" });
    expect(signal.aborted).toBe(true);
    await act(async () => finish(updated));
    expect(onRefresh).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(new Event("focus")));
    expect(mocks.api).toHaveBeenCalledTimes(1);
    rerender({ paused: false, path: "/other-meeting" });
    act(() => window.dispatchEvent(new Event("focus")));
    expect(mocks.api.mock.lastCall![0]).toBe(
      "/other-meeting/sync?attendance=summary",
    );
  });

  it("remove o acesso na revogação e permite nova tentativa após falha temporária", async () => {
    mocks.api
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce(updated);
    const onAccessLost = vi.fn();
    const { result } = renderHook(() =>
      useMeetingLiveRefresh("/meeting", {
        paused: false,
        onRefresh: vi.fn(),
        onAccessLost,
      }),
    );
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() =>
      expect(result.current).toContain("Tentaremos novamente"),
    );
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(result.current).toBe(""));
    const denied = new ApiError("Acesso revogado", 403);
    mocks.api.mockRejectedValueOnce(denied);
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(onAccessLost).toHaveBeenCalledWith(denied));
  });
});
