import { compareRollOdds } from "./odds";
import type { RollOddsInput } from "./odds";

globalThis.addEventListener("message", (event: MessageEvent<RollOddsInput>) => {
    globalThis.postMessage(compareRollOdds(event.data));
});
