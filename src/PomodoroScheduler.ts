const SECONDS_PER_MINUTE = 60;
const MILLISECONDS_PER_SECOND = 1000;

export const WORK_DURATION_SECONDS = SECONDS_PER_MINUTE * 25;
export const SHORT_BREAK_DURATION_SECONDS = SECONDS_PER_MINUTE * 5;
export const LONG_BREAK_DURATION_SECONDS = SECONDS_PER_MINUTE * 15;

const MAX_CYCLE_COUNT = 4;

export const POMODORO_TIMER_STATUS = {
  IDLE: "idle",
  WORK: "work",
  SHORT_BREAK: "shortBreak",
  LONG_BREAK: "longBreak",
} as const;

export type PomodoroTimerPhase = (typeof POMODORO_TIMER_STATUS)[keyof typeof POMODORO_TIMER_STATUS];

export type PomodoroTimerSchedulerState = {
  readonly remainingSeconds: number;
  readonly cycleCount: number;
  readonly phase: PomodoroTimerPhase;
  readonly isPaused: boolean;
};

type ActivePhase = Exclude<PomodoroTimerPhase, "idle">;
type SchedulerState =
  | { status: "idle" }
  | ({ phase: ActivePhase; cycleCount: number } & (
      | { status: "running"; endTimeSeconds: number; remainingSeconds: number }
      | { status: "paused"; remainingSeconds: number }
    ));

type PomodoroTimerSchedulerClock = {
  prepare: () => Promise<number>;
  getCurrentTimeSeconds: () => number | null;
};

type PomodoroTimerSchedulerOptions = {
  clock: PomodoroTimerSchedulerClock;
  onStateChanged?: (state: PomodoroTimerSchedulerState) => void;
  onClockUnavailable?: () => void;
  onPhaseStarted?: (phaseStartTimeSeconds: number, durationSeconds: number) => void;
};

const TICK_INTERVAL_MILLISECONDS = MILLISECONDS_PER_SECOND;

export class PomodoroTimerScheduler {
  private tickerIntervalId: ReturnType<typeof setInterval> | null = null;
  private isPreparingClock = false;
  private prepareRequestId = 0;

  private readonly clock: PomodoroTimerSchedulerClock;
  private readonly onStateChanged?: (state: PomodoroTimerSchedulerState) => void;
  private readonly onClockUnavailable?: () => void;
  private readonly onPhaseStarted?: (
    phaseStartTimeSeconds: number,
    durationSeconds: number,
  ) => void;

  private state: SchedulerState = { status: "idle" };

  constructor(options: PomodoroTimerSchedulerOptions) {
    this.clock = options.clock;
    this.onStateChanged = options.onStateChanged;
    this.onClockUnavailable = options.onClockUnavailable;
    this.onPhaseStarted = options.onPhaseStarted;
  }

  public getState(): PomodoroTimerSchedulerState {
    const state = this.state;
    if (state.status === "idle") {
      return {
        phase: "idle",
        cycleCount: 0,
        remainingSeconds: WORK_DURATION_SECONDS,
        isPaused: false,
      };
    }
    return {
      phase: state.phase,
      cycleCount: state.cycleCount,
      remainingSeconds: Math.ceil(state.remainingSeconds),
      isPaused: state.status === "paused",
    };
  }

  public async start() {
    if (this.state.status !== "idle" || this.isPreparingClock) {
      return false;
    }

    this.isPreparingClock = true;
    const requestId = ++this.prepareRequestId;

    try {
      const currentTimeSeconds = await this.clock.prepare();

      if (requestId !== this.prepareRequestId || this.state.status !== "idle") {
        return false;
      }

      this.startPhase("work", 0, currentTimeSeconds, WORK_DURATION_SECONDS);
      this.notifyStateChanged();
      return true;
    } finally {
      if (requestId === this.prepareRequestId) {
        this.isPreparingClock = false;
      }
    }
  }

  public pause() {
    if (this.state.status !== "running") return;
    this.stopTicker();
    const { phase, cycleCount, endTimeSeconds, remainingSeconds } = this.state;
    const now = this.clock.getCurrentTimeSeconds();
    this.state = {
      status: "paused",
      phase,
      cycleCount,
      remainingSeconds: now === null ? remainingSeconds : Math.max(0, endTimeSeconds - now),
    };
    this.notifyStateChanged();
  }

  public async resume() {
    if (this.state.status !== "paused" || this.isPreparingClock) {
      return false;
    }

    this.isPreparingClock = true;
    const requestId = ++this.prepareRequestId;

    try {
      const currentTimeSeconds = await this.clock.prepare();

      if (requestId !== this.prepareRequestId || this.state.status !== "paused") {
        return false;
      }

      const { phase, cycleCount, remainingSeconds } = this.state;
      this.startPhase(phase, cycleCount, currentTimeSeconds, remainingSeconds);
      this.notifyStateChanged();
      return true;
    } finally {
      if (requestId === this.prepareRequestId) {
        this.isPreparingClock = false;
      }
    }
  }

  public reset() {
    this.resetState();
    this.notifyStateChanged();
  }

  private resetState() {
    this.prepareRequestId += 1;
    this.isPreparingClock = false;
    this.stopTicker();
    this.state = { status: "idle" };
  }

  public dispose() {
    this.resetState();
  }

  private readonly tick = () => {
    if (this.state.status !== "running") return;

    const currentTimeSeconds = this.clock.getCurrentTimeSeconds();
    if (currentTimeSeconds === null) {
      this.resetState();
      this.notifyStateChanged();
      this.onClockUnavailable?.();
      return;
    }

    const { endTimeSeconds, cycleCount, phase } = this.state;
    const remainingSeconds = Math.ceil(endTimeSeconds - currentTimeSeconds);
    if (remainingSeconds > 0) {
      if (remainingSeconds === this.state.remainingSeconds) return;
      this.state = { ...this.state, remainingSeconds };
    } else if (phase === "work") {
      const nextCycle = cycleCount + 1;
      const longBreak = nextCycle % MAX_CYCLE_COUNT === 0;
      this.startPhase(
        longBreak ? "longBreak" : "shortBreak",
        nextCycle,
        endTimeSeconds,
        longBreak ? LONG_BREAK_DURATION_SECONDS : SHORT_BREAK_DURATION_SECONDS,
      );
    } else {
      this.startPhase("work", cycleCount, endTimeSeconds, WORK_DURATION_SECONDS);
    }
    this.notifyStateChanged();
  };

  private startPhase(
    phase: ActivePhase,
    cycleCount: number,
    phaseStartTimeSeconds: number,
    durationSeconds: number,
  ) {
    this.state = {
      status: "running",
      phase,
      cycleCount,
      endTimeSeconds: phaseStartTimeSeconds + durationSeconds,
      remainingSeconds: Math.ceil(durationSeconds),
    };
    this.onPhaseStarted?.(phaseStartTimeSeconds, durationSeconds);
    this.startTicker();
  }

  private startTicker() {
    if (this.tickerIntervalId) {
      clearInterval(this.tickerIntervalId);
    }

    this.tickerIntervalId = setInterval(this.tick, TICK_INTERVAL_MILLISECONDS);
  }

  private stopTicker() {
    if (!this.tickerIntervalId) {
      return;
    }

    clearInterval(this.tickerIntervalId);
    this.tickerIntervalId = null;
  }

  private notifyStateChanged() {
    this.onStateChanged?.(this.getState());
  }
}
