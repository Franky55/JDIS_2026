import * as MessageProtocol from "./client/message_protocol";
import { IBot } from "./bot_logic/ibot";
import { MoveAction, Position } from "./client/message_protocol";

export class Bot_alt implements IBot {
  getNextAction(state: MessageProtocol.GameState): MessageProtocol.ActionBase | null {
    if (!state.Bot) {
      return null;
    }
    
    return new MoveAction(new Position(state.Bot.Position.X + 1, state.Bot.Position.Y));
  }
  public static readonly TOKEN_A = "BOTA-3qPe-XNTk-BFhJ";
  public static readonly TOKEN_B = "BOTB-3qPe-XNTk-BFhJ";

  
}
