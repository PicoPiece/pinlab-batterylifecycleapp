import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { PackPresence } from "../components/PackPresence";

vi.mock("../api", () => ({
  api: {
    setBatteryPresence: vi.fn(() => Promise.resolve({})),
  },
}));

describe("PackPresence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens one session per assigned pack, renews every 15 seconds and closes all on unmount", () => {
    const { unmount } = render(<PackPresence batteryIds={[17, 18, 19]} />);
    expect(api.setBatteryPresence).toHaveBeenCalledTimes(3);
    const calls = (api.setBatteryPresence as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.map((call) => call[0])).toEqual([17, 18, 19]);
    expect(calls.every((call) => call[1].active === true)).toBe(true);
    const sessions = new Set(calls.map((call) => call[1].session_id));
    expect(sessions.size).toBe(3);

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(api.setBatteryPresence).toHaveBeenCalledTimes(6);

    unmount();
    const closeCalls = (api.setBatteryPresence as ReturnType<typeof vi.fn>).mock.calls.slice(6);
    expect(closeCalls.map((call) => call[0])).toEqual([17, 18, 19]);
    expect(closeCalls.every((call) => call[1].active === false)).toBe(true);
  });

  it("does nothing when no packs are assigned", () => {
    render(<PackPresence batteryIds={[]} />);
    expect(api.setBatteryPresence).not.toHaveBeenCalled();
  });
});
