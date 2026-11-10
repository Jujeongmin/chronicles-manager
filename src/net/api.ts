import { MemoryStore } from "../game/rules/memoryStore";
import type { Action, RunState } from "../game/rules/run";
import { GameService, type FightReport, type LadderRow, type Profile, type RunEnd } from "../game/rules/service";

// What the screens ask of the server: the real Verse8 one, or the same rules kept in this browser.
export interface GameApi {
  readonly offline: boolean;
  profile(): Promise<Profile>;
  startRun(): Promise<RunState>;
  commitRound(runId: string, round: number, actions: Action[]): Promise<FightReport>;
  abandon(): Promise<RunEnd | null>;
  ladder(): Promise<LadderRow[]>;
}

const CALL_TIMEOUT_MS = 15_000;

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("서버 응답이 없습니다")), CALL_TIMEOUT_MS);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

interface RemoteServer {
  remoteFunction(name: string, args?: unknown[], options?: { needResponse?: boolean }): Promise<unknown>;
}

export class OnlineApi implements GameApi {
  readonly offline = false;

  constructor(private readonly server: RemoteServer) {}

  private call<T>(name: string, args: unknown[] = []): Promise<T> {
    return withTimeout(this.server.remoteFunction(name, args) as Promise<T>);
  }

  profile() {
    return this.call<Profile>("profile");
  }
  startRun() {
    return this.call<RunState>("startRun");
  }
  commitRound(runId: string, round: number, actions: Action[]) {
    return this.call<FightReport>("commitRound", [runId, round, actions]);
  }
  abandon() {
    return this.call<RunEnd | null>("abandon");
  }
  ladder() {
    return this.call<LadderRow[]>("ladder");
  }
}

const SAVE_KEY = "valhalla-draft-offline";
const ACCOUNT = "offline-player";

class SavedStore extends MemoryStore {
  constructor() {
    super();
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { users: MemoryStore["users"] };
        this.users = saved.users;
      }
    } catch {
      // A blocked or spoiled save just starts over.
    }
  }

  override async setUser(account: string, patch: Record<string, unknown>): Promise<void> {
    await super.setUser(account, patch);
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ users: this.users }));
    } catch {
      // Practice progress is not worth failing over.
    }
  }
}

export class OfflineApi implements GameApi {
  readonly offline = true;
  private readonly service = new GameService(new SavedStore(), () => Date.now(), () => Math.floor(Math.random() * 4294967296));

  profile() {
    return this.service.profile(ACCOUNT);
  }
  startRun() {
    return this.service.startRun(ACCOUNT);
  }
  commitRound(runId: string, round: number, actions: Action[]) {
    return this.service.commitRound(ACCOUNT, runId, round, actions);
  }
  abandon() {
    return this.service.abandon(ACCOUNT);
  }
  ladder() {
    return this.service.ladder(ACCOUNT);
  }
}
