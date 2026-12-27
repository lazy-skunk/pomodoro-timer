import { PomodoroTimerAudioEngine } from "./PomodoroAudioEngine";
import { PomodoroTimerScheduler, type PomodoroTimerSchedulerState } from "./PomodoroScheduler";

const LOW_ALARM_THRESHOLD_SECONDS = 3;
const MILLISECONDS_PER_SECOND = 1000;

const performanceSeconds = () => performance.now() / MILLISECONDS_PER_SECOND;

export function createPomodoroTimer(
  onStateChanged: (state: PomodoroTimerSchedulerState) => void,
  onClockUnavailable: () => void,
) {
  const audioEngine = new PomodoroTimerAudioEngine();
  let readClock: (() => number | null) | null = null;

  async function prepare() {
    const context = await audioEngine.prepare().catch(() => {
      if (import.meta.env.DEV)
        console.warn("Audio clock unavailable, falling back to performance clock.");
      return null;
    });
    if (!context) {
      readClock = performanceSeconds;
      return performanceSeconds();
    }
    readClock = () => (audioEngine.getAudioContext() === context ? context.currentTime : null);
    return context.currentTime;
  }

  const scheduler = new PomodoroTimerScheduler({
    clock: { prepare, getCurrentTimeSeconds: () => readClock?.() ?? null },
    onClockUnavailable: () => {
      readClock = null;
      audioEngine.stop();
      onClockUnavailable();
      if (import.meta.env.DEV) console.warn("Active clock became unavailable, timer stopped.");
    },
    onStateChanged,
    onPhaseStarted: (phaseStartTimeSeconds: number, durationSeconds: number) => {
      const alarmTimeSeconds = phaseStartTimeSeconds + durationSeconds;
      const lowAlarmCount = Math.min(LOW_ALARM_THRESHOLD_SECONDS, Math.floor(durationSeconds));

      for (let remainingSeconds = lowAlarmCount; remainingSeconds >= 1; remainingSeconds -= 1) {
        audioEngine.scheduleLowAlarm(alarmTimeSeconds - remainingSeconds);
      }

      audioEngine.scheduleAlarm(alarmTimeSeconds);
    },
  });

  return {
    start: () => scheduler.start(),
    resume: () => scheduler.resume(),
    pause() {
      audioEngine.stop();
      scheduler.pause();
    },
    reset() {
      audioEngine.stop();
      scheduler.reset();
      readClock = null;
    },
    dispose() {
      scheduler.dispose();
      readClock = null;
      return audioEngine.dispose();
    },
  };
}
