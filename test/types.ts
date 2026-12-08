// Compiled in CI (tsc --noEmit) to check the published types.
import { TRICKS, contains, tricks, unmask, type Trick } from "targa-unmask";

const plain: string = unmask("ｆｒｅｅ", { leet: true, accents: false, lower: true });
const found: Set<Trick> = tricks("f r e e");
const words: ("free" | "crypto")[] = contains("free", ["free", "crypto"] as const);
const names: readonly Trick[] = TRICKS;
export { plain, found, words, names };
