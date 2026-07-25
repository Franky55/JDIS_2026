import * as MessageProtocol from "./client/message_protocol";
import { IBot } from "./bot_logic/ibot";

export class Bot implements IBot {
  public static readonly TOKEN_A = "BOTA-3qPe-XNTk-BFhJ";
  public static readonly TOKEN_B = "BOTB-3qPe-XNTk-BFhJ";

  private returningToBase = false;
  private exploreDx = 1;
  private exploreDy = 0;
  private ticksWithoutResource = 0;

  private zigzagToggle = false;
  private zigzagDir = 1;

  private lastPosX = -1;
  private lastPosY = -1;
  private stuckTicks = 0;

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
      "stuck:", this.stuckTicks);

    if (!bot.Health || bot.Health <= 0) {
      console.log("[TICK", state.CurrentTick, "] -> RespawnAction");
      this.stuckTicks = 0;
      return new MessageProtocol.RespawnAction();
    }

    if (bot.Inventory.length > 0 && this.isAtBase(bot.Position, state.Base)) {
      console.log("[TICK", state.CurrentTick, "] -> DepositToBaseAction");
      this.returningToBase = false;
      this.stuckTicks = 0;
      return new MessageProtocol.DepositToBaseAction();
    }

    if (bot.Inventory.length >= bot.Slots && bot.Slots > 0) {
      this.returningToBase = true;
    }

    if (this.returningToBase) {
      const next = this.stepTowardAvoid(bot.Position, state.Base.Position, state);
      console.log("[TICK", state.CurrentTick, "] -> move to base:", next.X + "," + next.Y);
      this.updateStuck(bot.Position);
      return new MessageProtocol.MoveAction(next);
    }

    const target = this.findClosestResource(state);

    if (target === null) {
      this.ticksWithoutResource++;
      if (this.ticksWithoutResource % 10 === 0) {
        this.rotateDirection();
      }
      const next = this.stepTowardAvoid(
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
      this.zigzagToggle = false;
      this.stuckTicks = 0;
      return new MessageProtocol.GatherNodeAction(target.Position);
    }

    const next = this.stepTowardZigzag(bot.Position, target.Position, state);
    console.log("[TICK", state.CurrentTick, "] -> move to resource:", next.X + "," + next.Y,
      "(zigzag:", this.zigzagToggle + ")");
    this.updateStuck(bot.Position);
    return new MessageProtocol.MoveAction(next);
  }

  private updateStuck(prevPos: MessageProtocol.Position): void {
    if (prevPos.X === this.lastPosX && prevPos.Y === this.lastPosY) {
      this.stuckTicks++;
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
    if (tile.HasStructure) return false;
    return true;
  }

  private stepTowardAvoid(from: MessageProtocol.Position, to: MessageProtocol.Position, state: MessageProtocol.GameState): MessageProtocol.Position {
    const candidates = this.getStepCandidates(from, to);
    for (const c of candidates) {
      if (this.isWalkable(c, state)) return c;
    }
    return from;
  }

  private stepTowardZigzag(from: MessageProtocol.Position, to: MessageProtocol.Position, state: MessageProtocol.GameState): MessageProtocol.Position {
    const dx = Math.sign(to.X - from.X);
    const dy = Math.sign(to.Y - from.Y);
    const primaryIsX = Math.abs(to.X - from.X) >= Math.abs(to.Y - from.Y);

    this.zigzagToggle = !this.zigzagToggle;

    let primary: MessageProtocol.Position;
    let perp: MessageProtocol.Position;

    if (primaryIsX) {
      primary = new MessageProtocol.Position(from.X + dx, from.Y);
      perp = new MessageProtocol.Position(from.X, from.Y + this.zigzagDir);
    } else {
      primary = new MessageProtocol.Position(from.X, from.Y + dy);
      perp = new MessageProtocol.Position(from.X + this.zigzagDir, from.Y);
    }

    if (this.zigzagToggle) {
      if (this.isWalkable(perp, state)) {
        this.zigzagDir = -this.zigzagDir;
        return perp;
      }
      if (this.isWalkable(primary, state)) return primary;
      this.zigzagDir = -this.zigzagDir;
      return from;
    }

    if (this.isWalkable(primary, state)) return primary;
    if (this.isWalkable(perp, state)) {
      this.zigzagDir = -this.zigzagDir;
      return perp;
    }
    return from;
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

  private isAdjacent(a: MessageProtocol.Position, b: MessageProtocol.Position): boolean {
    const dx = Math.abs(a.X - b.X);
    const dy = Math.abs(a.Y - b.Y);
    return dx + dy <= 1;
  }

  private findClosestResource(state: MessageProtocol.GameState): MessageProtocol.Resource | null {
    const bot = state.Bot!;
    let closest: MessageProtocol.Resource | null = null;
    let closestDist = Infinity;

    for (const res of state.VisibleResources) {
      if (res.CurrentAmount <= 0) continue;
      if (res.CanHostPump && !res.CanHostExtractor) continue;

      const dist = Math.abs(bot.Position.X - res.Position.X) + Math.abs(bot.Position.Y - res.Position.Y);
      if (dist < closestDist) {
        closestDist = dist;
        closest = res;
      }
    }

    return closest;
  }
}
