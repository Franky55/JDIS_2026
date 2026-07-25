import { Bot } from "./bot";
import { BotRunner } from "./bot_logic/bot_runner";

const URL_REMOTE = "https://jg26.jdis.ca";

void BotRunner.run(URL_REMOTE, Bot.TOKEN_A).catch((error) => {
  console.log(`[ERROR] Bot runner crashed: ${String(error)}`);
});

// void BotRunner.run(URL_REMOTE, Bot.TOKEN_B).catch((error) => {
//   console.log(`[ERROR] Bot runner crashed: ${String(error)}`);
// });

