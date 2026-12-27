import { afterEach, expect, it, vi } from "vite-plus/test";

import { PomodoroTimerAudioEngine } from "./PomodoroAudioEngine";
import { WORK_DURATION_SECONDS } from "./PomodoroScheduler";
import { createPomodoroTimer } from "./PomodoroTimer";

afterEach(() => vi.restoreAllMocks());

it("schedules the countdown using the fallback clock and stops audio on pause", async () => {
  const audio = PomodoroTimerAudioEngine.prototype;
  vi.spyOn(audio, "prepare").mockResolvedValue(null);
  vi.spyOn(performance, "now").mockReturnValue(5000);
  const low = vi.spyOn(audio, "scheduleLowAlarm");
  const alarm = vi.spyOn(audio, "scheduleAlarm");
  const stop = vi.spyOn(audio, "stop");
  const timer = createPomodoroTimer(vi.fn(), vi.fn());
  try {
    expect(await timer.start()).toBe(true);
    const end = WORK_DURATION_SECONDS + 5;
    expect(low.mock.calls).toEqual([[end - 3], [end - 2], [end - 1]]);
    expect(alarm).toHaveBeenCalledWith(end);
    timer.pause();
    expect(stop).toHaveBeenCalled();
  } finally {
    await timer.dispose();
  }
});
