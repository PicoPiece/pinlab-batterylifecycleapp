import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { BatteryPresence } from "../components/BatteryPresence";

vi.mock("../api", () => ({
  api: {
    setBatteryPresence: vi.fn(() => Promise.resolve({})),
  },
}));

describe("BatteryPresence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends an active session immediately, renews every 15 seconds and closes on unmount", () => {
    const { unmount } = render(<BatteryPresence batteryId={17} />);
    expect(api.setBatteryPresence).toHaveBeenCalledTimes(1);
    const first = (api.setBatteryPresence as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(first[0]).toBe(17);
    expect(first[1]).toMatchObject({ active: true });
    expect(first[1].session_id).toMatch(/^[A-Za-z0-9_-]+$/);

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(api.setBatteryPresence).toHaveBeenCalledTimes(2);
    expect((api.setBatteryPresence as ReturnType<typeof vi.fn>).mock.calls[1][1]).toMatchObject({ active: true });

    unmount();
    expect(api.setBatteryPresence).toHaveBeenCalledTimes(3);
    expect((api.setBatteryPresence as ReturnType<typeof vi.fn>).mock.calls[2][1]).toMatchObject({ active: false });
  });

  it("does not send a duplicate close after visibility hides the screen", () => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    const { unmount } = render(<BatteryPresence batteryId={17} />);
    expect(api.setBatteryPresence).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(api.setBatteryPresence).toHaveBeenCalledTimes(2);
    expect((api.setBatteryPresence as ReturnType<typeof vi.fn>).mock.calls[1][1]).toMatchObject({ active: false });
    unmount();
    expect(api.setBatteryPresence).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  });
});
