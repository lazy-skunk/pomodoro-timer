import { useEffect, useRef, useState } from "react";

import {
  POMODORO_TIMER_STATUS,
  WORK_DURATION_SECONDS,
  type PomodoroTimerSchedulerState,
} from "./PomodoroScheduler";
import { createPomodoroTimer } from "./PomodoroTimer";

export const usePomodoroTimer = () => {
  const [timerState, setTimerState] = useState<PomodoroTimerSchedulerState>({
    remainingSeconds: WORK_DURATION_SECONDS,
    cycleCount: 0,
    phase: POMODORO_TIMER_STATUS.IDLE,
    isPaused: false,
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const timer = useRef<ReturnType<typeof createPomodoroTimer> | null>(null);

  useEffect(() => {
    const session = createPomodoroTimer(setTimerState, () =>
      setErrorMessage("The timer stopped unexpectedly. Please start again."),
    );
    timer.current = session;
    return () => {
      timer.current = null;
      void session.dispose().catch((error: unknown) => {
        if (import.meta.env.DEV) console.warn("Timer disposal failed.", error);
      });
    };
  }, []);

  const startTimer = async () => {
    setErrorMessage(null);
    const didStart = await timer.current?.start();
    return didStart ?? false;
  };

  const pauseTimer = () => {
    timer.current?.pause();
  };

  const resumeTimer = async () => {
    setErrorMessage(null);
    return (await timer.current?.resume()) ?? false;
  };

  const resetTimer = () => {
    timer.current?.reset();
    setErrorMessage(null);
  };

  const phase = timerState.phase;
  const isPaused = timerState.isPaused;

  return {
    timerState,
    errorMessage,
    canStart: phase === POMODORO_TIMER_STATUS.IDLE,
    canPause: phase !== POMODORO_TIMER_STATUS.IDLE && !isPaused,
    canResume: isPaused,
    canReset: phase !== POMODORO_TIMER_STATUS.IDLE,
    startTimer,
    pauseTimer,
    resumeTimer,
    resetTimer,
  };
};
