// Compiled in CI (tsc --noEmit) to check the published types.
import {
  THOROUGH,
  TRICKS,
  contains,
  findings,
  findingsWith,
  tricks,
  unmask,
  unmaskMapped,
  type Finding,
  type Span,
  type Trick,
  type Unmasked,
  type UnmaskOptions,
} from "targa-unmask";

const plain: string = unmask("ｆｒｅｅ", { leet: true, accents: false, lower: true });
const found: Set<Trick> = tricks("f r e e");
const words: ("free" | "crypto")[] = contains("free", ["free", "crypto"] as const);
const names: readonly Trick[] = TRICKS;
const options: UnmaskOptions = { ...THOROUGH, lower: false, splitLetters: true, tags: true, emojiLetters: true, leetInContext: true, strikeThrough: true };
const mapped: Unmasked = unmaskMapped("f r e e", options);
const span: Span = mapped.originalSpan(0, mapped.text.length);
const bytes: number = span.byteEnd - span.byteStart;
const all: Finding[] = findings("fr33");
const some: Finding[] = findingsWith("fr33", THOROUGH);
const label: string = all[0].label;
export { plain, found, words, names, options, span, bytes, some, label };
