import * as MessageProtocol from "./client/message_protocol";
import { IBot } from "./bot_logic/ibot";

const EXTRACTOR_PRIORITY: string[] = [
  "sugar_cane",
  "milk_chocolate",
  "waffle",
  "dark_chocolate",
  "white_chocolate",
  "ice_cream",
  "gelatin",
  "mint",
  "nut",
];

const PUMP_PRIORITY: string[] = [
  "corn_syrup",
  "maple_syrup",
  "vanilla",
  "soda",
];

const RESOURCE_PRIORITY: string[] = [
  ...EXTRACTOR_PRIORITY,
];

const MAX_EXTRACTORS = 2;
const MAX_PUMPS = 2;

export class Bot implements IBot {
  public static readonly TOKEN_A = "BOTA-3qPe-XNTk-BFhJ";
  public static readonly TOKEN_B = "BOTB-3qPe-XNTk-BFhJ";

  private returningToBase = false;
  private exploreDx = 1;
  private exploreDy = 0;
  private ticksWithoutResource = 0;

  private lastPosX = -1;
  private lastPosY = -1;
  private stuckTicks = 0;
  private randomMovesLeft = 0;

  private static DIRECTIONS: [number, number][] = [
    [1, 0], [0, 1], [-1, 0], [0, -1],
    [1, 1], [-1, 1], [-1, -1], [1, -1],
  ];

  public getNextAction(state: MessageProtocol.GameState): MessageProtocol.ActionBase | null {
    const bot = state.Bot;
    if (bot === null) {
      console.log("[TICK", state.CurrentTick, "] Bot is null");
      return null;
    }
    if (state.Base === null) {
      console.log("[TICK", state.CurrentTick, "] Base is null");
      return null;
    }

    console.log("[TICK", state.CurrentTick, "] pos:", bot.Position.X + "," + bot.Position.Y,
      "hp:", bot.Health, "inv:", bot.Inventory.length + "/" + bot.Slots,
      "resources:", state.VisibleResources.length,
      "stuck:", this.stuckTicks,
      "random:", this.randomMovesLeft);

    if (!bot.Health || bot.Health <= 0) {
      console.log("[TICK", state.CurrentTick, "] -> RespawnAction");
      this.stuckTicks = 0;
      this.randomMovesLeft = 0;
      return new MessageProtocol.RespawnAction();
    }

    if (this.randomMovesLeft > 0) {
      this.randomMovesLeft--;
      const next = this.randomWalkableNeighbor(bot.Position, state);
      console.log("[TICK", state.CurrentTick, "] -> random move:", next.X + "," + next.Y, "(remaining:", this.randomMovesLeft + ")");
      this.updateStuck(bot.Position);
      return new MessageProtocol.MoveAction(next);
    }

    if (bot.Inventory.length > 0 && this.isAtBase(bot.Position, state.Base)) {
      console.log("[TICK", state.CurrentTick, "] -> DepositToBaseAction");
      this.returningToBase = false;
      this.stuckTicks = 0;
      return new MessageProtocol.DepositToBaseAction();
    }

    if (bot.Inventory.length > 0 && this.returningToBase && this.stuckTicks >= 2 && this.isAtBase(bot.Position, state.Base)) {
      console.log("[TICK", state.CurrentTick, "] -> DepositToBaseAction (stuck near base)");
      this.returningToBase = false;
      this.stuckTicks = 0;
      return new MessageProtocol.DepositToBaseAction();
    }

    if (bot.Inventory.length > 2 && this.companionAvailable(state)) {
      console.log("[TICK", state.CurrentTick, "] -> SendCompanionAction (items:", bot.Inventory.length + ")");
      return new MessageProtocol.SendCompanionAction();
    }

    if (bot.Inventory.length >= Math.ceil(bot.Slots / 2) && bot.Slots > 0) {
      this.returningToBase = true;
    }

    if (this.returningToBase) {
      const baseTarget = this.findClosestWalkableBaseTile(bot.Position, state.Base, state);
      const next = this.nextStep(bot.Position, baseTarget, state);
      console.log("[TICK", state.CurrentTick, "] -> move to base:", next.X + "," + next.Y);
      this.updateStuck(bot.Position);
      return new MessageProtocol.MoveAction(next);
    }

    const canPlaceStructure = state.Team && (
      state.Team.NumberOfExtractor < MAX_EXTRACTORS ||
      state.Team.NumberOfPump < MAX_PUMPS
    );
    const structureTarget = canPlaceStructure
      ? this.findBestStructureTarget(state)
      : null;

    if (structureTarget !== null) {
      const { resource, action } = structureTarget;

      if (this.isAdjacent(bot.Position, resource.Position)) {
        console.log("[TICK", state.CurrentTick, "] -> Place" + (action === "extractor" ? "Extractor" : "Pump") + "Action at", resource.Position.X + "," + resource.Position.Y);
        this.stuckTicks = 0;
        return action === "extractor"
          ? new MessageProtocol.PlaceExtractorAction(resource.Position)
          : new MessageProtocol.PlacePumpAction(resource.Position);
      }

      const next = this.nextStep(bot.Position, resource.Position, state);
      console.log("[TICK", state.CurrentTick, "] -> move to place " + (action === "extractor" ? "extractor" : "pump") + ":", next.X + "," + next.Y);
      this.updateStuck(bot.Position);
      return new MessageProtocol.MoveAction(next);
    }

    const target = this.findClosestResource(state);

    if (target === null) {
      this.ticksWithoutResource++;
      if (this.ticksWithoutResource % 10 === 0) {
        this.rotateDirection();
      }
      const next = this.nextStep(
        bot.Position,
        new MessageProtocol.Position(bot.Position.X + this.exploreDx, bot.Position.Y + this.exploreDy),
        state,
      );
      console.log("[TICK", state.CurrentTick, "] -> explore to:", next.X + "," + next.Y);
      this.updateStuck(bot.Position);
      return new MessageProtocol.MoveAction(next);
    }

    this.ticksWithoutResource = 0;

    if (this.isAdjacent(bot.Position, target.Position)) {
      console.log("[TICK", state.CurrentTick, "] -> GatherNodeAction at", target.Position.X + "," + target.Position.Y);
      this.stuckTicks = 0;
      return new MessageProtocol.GatherNodeAction(target.Position);
    }

    const next = this.nextStep(bot.Position, target.Position, state);
    console.log("[TICK", state.CurrentTick, "] -> move to resource:", next.X + "," + next.Y);
    this.updateStuck(bot.Position);
    return new MessageProtocol.MoveAction(next);
  }

  private updateStuck(prevPos: MessageProtocol.Position): void {
    if (prevPos.X === this.lastPosX && prevPos.Y === this.lastPosY) {
      this.stuckTicks++;
      if (this.stuckTicks >= 5 && this.randomMovesLeft === 0) {
        console.log("[STUCK] Triggering random walk for 5 moves");
        this.randomMovesLeft = 5;
        this.returningToBase = false;
        this.stuckTicks = 0;
      }
    } else {
      this.stuckTicks = 0;
    }
    this.lastPosX = prevPos.X;
    this.lastPosY = prevPos.Y;
  }

  private isWalkable(pos: MessageProtocol.Position, state: MessageProtocol.GameState): boolean {
    const tile = state.getTileAt(pos);
    if (tile === undefined) return false;
    if (tile.HasEntity) return false;
    if (tile.HasResource) return false;
    if (tile.HasStructure && tile.Zone !== "BaseZone") return false;
    return true;
  }

  private stepTowardAvoid(from: MessageProtocol.Position, to: MessageProtocol.Position, state: MessageProtocol.GameState): MessageProtocol.Position {
    const candidates = this.getStepCandidates(from, to);
    for (const c of candidates) {
      if (this.isWalkable(c, state)) return c;
    }

    let best: MessageProtocol.Position | null = null;
    let bestDist = Infinity;
    for (const [dx, dy] of Bot.DIRECTIONS) {
      const p = new MessageProtocol.Position(from.X + dx, from.Y + dy);
      if (this.isWalkable(p, state)) {
        const dist = this.manhattan(p, to);
        if (dist < bestDist) {
          bestDist = dist;
          best = p;
        }
      }
    }
    return best ?? from;
  }

  private getStepCandidates(from: MessageProtocol.Position, to: MessageProtocol.Position): MessageProtocol.Position[] {
    const dx = Math.sign(to.X - from.X);
    const dy = Math.sign(to.Y - from.Y);
    const candidates: MessageProtocol.Position[] = [];

    if (dx !== 0 && dy !== 0) {
      if (Math.abs(to.X - from.X) >= Math.abs(to.Y - from.Y)) {
        candidates.push(new MessageProtocol.Position(from.X + dx, from.Y));
        candidates.push(new MessageProtocol.Position(from.X, from.Y + dy));
      } else {
        candidates.push(new MessageProtocol.Position(from.X, from.Y + dy));
        candidates.push(new MessageProtocol.Position(from.X + dx, from.Y));
      }
    } else if (dx !== 0) {
      candidates.push(new MessageProtocol.Position(from.X + dx, from.Y));
    } else if (dy !== 0) {
      candidates.push(new MessageProtocol.Position(from.X, from.Y + dy));
    }

    return candidates;
  }

  private static CARDINAL: [number, number][] = [
    [1, 0], [0, 1], [-1, 0], [0, -1],
  ];

  private posKey(x: number, y: number): string {
    return x + "," + y;
  }

  private manhattan(a: MessageProtocol.Position, b: MessageProtocol.Position): number {
    return Math.abs(a.X - b.X) + Math.abs(a.Y - b.Y);
  }

  private reconstructPath(cameFrom: Map<string, MessageProtocol.Position>, current: MessageProtocol.Position): MessageProtocol.Position[] {
    const path: MessageProtocol.Position[] = [current];
    let key = this.posKey(current.X, current.Y);
    while (cameFrom.has(key)) {
      const prev = cameFrom.get(key)!;
      path.unshift(prev);
      key = this.posKey(prev.X, prev.Y);
    }
    return path;
  }

  private findPath(from: MessageProtocol.Position, to: MessageProtocol.Position, state: MessageProtocol.GameState): MessageProtocol.Position[] {
    if (from.X === to.X && from.Y === to.Y) return [];

    const gScore = new Map<string, number>();
    const cameFrom = new Map<string, MessageProtocol.Position>();
    const closed = new Set<string>();

    const fromKey = this.posKey(from.X, from.Y);
    gScore.set(fromKey, 0);

    const open: { x: number; y: number; f: number }[] = [
      { x: from.X, y: from.Y, f: this.manhattan(from, to) },
    ];

    while (open.length > 0) {
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (open[i].f < open[bestIdx].f) bestIdx = i;
      }
      const current = open[bestIdx];
      open.splice(bestIdx, 1);

      const curKey = this.posKey(current.x, current.y);
      if (current.x === to.X && current.y === to.Y) {
        return this.reconstructPath(cameFrom, new MessageProtocol.Position(current.x, current.y));
      }

      closed.add(curKey);

      for (const [dx, dy] of Bot.CARDINAL) {
        const nx = current.x + dx;
        const ny = current.y + dy;
        const nKey = this.posKey(nx, ny);

        if (closed.has(nKey)) continue;

        const neighbor = new MessageProtocol.Position(nx, ny);
        if (!this.isWalkable(neighbor, state)) continue;

        const curG = gScore.get(curKey) ?? Infinity;
        const tentativeG = curG + 1;
        const prevG = gScore.get(nKey);

        if (prevG === undefined || tentativeG < prevG) {
          gScore.set(nKey, tentativeG);
          cameFrom.set(nKey, new MessageProtocol.Position(current.x, current.y));
          const f = tentativeG + this.manhattan(neighbor, to);
          const inOpen = open.find(n => n.x === nx && n.y === ny);
          if (inOpen) {
            inOpen.f = f;
          } else {
            open.push({ x: nx, y: ny, f });
          }
        }
      }
    }

    return [];
  }

  private nextStep(from: MessageProtocol.Position, to: MessageProtocol.Position, state: MessageProtocol.GameState): MessageProtocol.Position {
    if (from.X === to.X && from.Y === to.Y) return from;

    if (this.isWalkable(to, state)) {
      const path = this.findPath(from, to, state);
      if (path.length >= 2) return path[1];
      return this.stepTowardAvoid(from, to, state);
    }

    const adj = this.closestWalkableAdjacent(to, state);
    if (adj !== null) {
      const path = this.findPath(from, adj, state);
      if (path.length >= 2) return path[1];
    }

    return this.stepTowardAvoid(from, to, state);
  }

  private closestWalkableAdjacent(pos: MessageProtocol.Position, state: MessageProtocol.GameState): MessageProtocol.Position | null {
    let best: MessageProtocol.Position | null = null;
    let bestDist = Infinity;
    for (const [dx, dy] of Bot.CARDINAL) {
      const p = new MessageProtocol.Position(pos.X + dx, pos.Y + dy);
      if (this.isWalkable(p, state)) {
        const dist = this.manhattan(pos, p);
        if (dist < bestDist) {
          bestDist = dist;
          best = p;
        }
      }
    }
    return best;
  }

  private rotateDirection(): void {
    const idx = Bot.DIRECTIONS.findIndex(d => d[0] === this.exploreDx && d[1] === this.exploreDy);
    const next = (idx + 1) % Bot.DIRECTIONS.length;
    this.exploreDx = Bot.DIRECTIONS[next][0];
    this.exploreDy = Bot.DIRECTIONS[next][1];
  }

  private isAtBase(botPos: MessageProtocol.Position, base: MessageProtocol.BaseInfo): boolean {
    return (
      botPos.X >= base.Position.X &&
      botPos.X < base.Position.X + base.Width &&
      botPos.Y >= base.Position.Y &&
      botPos.Y < base.Position.Y + base.Height
    );
  }

  private findClosestWalkableBaseTile(from: MessageProtocol.Position, base: MessageProtocol.BaseInfo, state: MessageProtocol.GameState): MessageProtocol.Position {
    let best: MessageProtocol.Position | null = null;
    let bestDist = Infinity;
    for (let x = base.Position.X; x < base.Position.X + base.Width; x++) {
      for (let y = base.Position.Y; y < base.Position.Y + base.Height; y++) {
        const p = new MessageProtocol.Position(x, y);
        if (this.isWalkable(p, state)) {
          const dist = this.manhattan(from, p);
          if (dist < bestDist) {
            bestDist = dist;
            best = p;
          }
        }
      }
    }
    return best ?? new MessageProtocol.Position(
      base.Position.X + Math.floor(base.Width / 2),
      base.Position.Y + Math.floor(base.Height / 2),
    );
  }

  private isAdjacent(a: MessageProtocol.Position, b: MessageProtocol.Position): boolean {
    const dx = Math.abs(a.X - b.X);
    const dy = Math.abs(a.Y - b.Y);
    return dx + dy <= 1;
  }

  private randomWalkableNeighbor(pos: MessageProtocol.Position, state: MessageProtocol.GameState): MessageProtocol.Position {
    const candidates: MessageProtocol.Position[] = [];
    for (const [dx, dy] of Bot.DIRECTIONS) {
      const p = new MessageProtocol.Position(pos.X + dx, pos.Y + dy);
      if (this.isWalkable(p, state)) candidates.push(p);
    }
    if (candidates.length === 0) return pos;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  private findClosestResource(state: MessageProtocol.GameState): MessageProtocol.Resource | null {
    const bot = state.Bot!;
    const candidates: MessageProtocol.Resource[] = [];

    for (const res of state.VisibleResources) {
      console.log("[RESOURCE]", res.Name, "loot:", res.LootItem, "amount:", res.CurrentAmount, "extractor:", res.CanHostExtractor, "pump:", res.CanHostPump);
      if (res.CurrentAmount <= 0) continue;
      if (res.CanHostPump && !res.CanHostExtractor) continue;
      candidates.push(res);
    }

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => {
      const pa = RESOURCE_PRIORITY.indexOf(a.Name);
      const pb = RESOURCE_PRIORITY.indexOf(b.Name);
      const rankA = pa === -1 ? RESOURCE_PRIORITY.length : pa;
      const rankB = pb === -1 ? RESOURCE_PRIORITY.length : pb;
      if (rankA !== rankB) return rankA - rankB;
      const aWorked = this.hasAllyStructureAt(a.Position, "Extractor", state) || this.hasAllyStructureAt(a.Position, "Pump", state);
      const bWorked = this.hasAllyStructureAt(b.Position, "Extractor", state) || this.hasAllyStructureAt(b.Position, "Pump", state);
      if (aWorked !== bWorked) return aWorked ? 1 : -1;
      const distA = Math.abs(bot.Position.X - a.Position.X) + Math.abs(bot.Position.Y - a.Position.Y);
      const distB = Math.abs(bot.Position.X - b.Position.X) + Math.abs(bot.Position.Y - b.Position.Y);
      return distA - distB;
    });

    return candidates[0];
  }

  private companionAvailable(state: MessageProtocol.GameState): boolean {
    if (!state.Team) return false;
    const maxCompanions = state.Team.CompanionNumber;
    if (maxCompanions <= 0) return false;
    const activeCompanions = state.VisibleCompanions.filter(c => c.IsAlly).length;
    return activeCompanions < maxCompanions;
  }

  private hasAllyStructureAt(pos: MessageProtocol.Position, type: string, state: MessageProtocol.GameState): boolean {
    return state.VisibleStructures.some(
      s => s.IsAlly && s.Type === type && s.Position.X === pos.X && s.Position.Y === pos.Y,
    );
  }

  private findBestStructureTarget(state: MessageProtocol.GameState): { resource: MessageProtocol.Resource; action: "extractor" | "pump" } | null {
    const bot = state.Bot!;
    const team = state.Team;
    if (!team) return null;

    let best: MessageProtocol.Resource | null = null;
    let bestAction: "extractor" | "pump" = "extractor";
    let bestScore = Infinity;

    for (const res of state.VisibleResources) {
      if (res.CurrentAmount <= 0) continue;
      const dist = this.manhattan(bot.Position, res.Position);

      if (res.CanHostPump && team.NumberOfPump < MAX_PUMPS && !this.hasAllyStructureAt(res.Position, "Pump", state)) {
        const rank = PUMP_PRIORITY.indexOf(res.Name);
        const priority = rank === -1 ? PUMP_PRIORITY.length : rank;
        const score = priority * 1000 + dist;
        if (score < bestScore) {
          bestScore = score;
          best = res;
          bestAction = "pump";
        }
      }

      if (res.CanHostExtractor && team.NumberOfExtractor < MAX_EXTRACTORS && !this.hasAllyStructureAt(res.Position, "Extractor", state)) {
        const rank = EXTRACTOR_PRIORITY.indexOf(res.Name);
        const priority = rank === -1 ? EXTRACTOR_PRIORITY.length : rank;
        const score = priority * 1000 + dist;
        if (score < bestScore) {
          bestScore = score;
          best = res;
          bestAction = "extractor";
        }
      }
    }

    if (best === null) return null;
    return { resource: best, action: bestAction };
  }
}
