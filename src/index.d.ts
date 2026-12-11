import type { Finding, Span } from "targa-finding";

export type { Confidence, Finding, Reason, Span } from "targa-finding";

/** A trick that hides words from a filter. */
export type Trick = "invisible" | "styled" | "spaced" | "mixed_script" | "leet";

/** All trick names. */
export declare const TRICKS: readonly Trick[];

/** Unicode version of the bundled script and confusables data, for example "18.0.0". */
export declare const UNICODE_VERSION: string;

export interface UnmaskOptions {
  /** Read digits and symbols inside words as letters ("fr33" -> "free"). Default false. */
  leet?: boolean;
  /** Drop accents on Latin letters. Default true. */
  accents?: boolean;
  /** Lower-case, and fold look-alike letters inside mixed-alphabet words. Default true. */
  lower?: boolean;
  /**
   * Join letters split by any mix of separators ("f.r-e_e", one letter per
   * line), but not lists, initials, abbreviations or one-letter words. Default false.
   */
  splitLetters?: boolean;
  /** Decode text hidden in Unicode tag characters instead of dropping it; flags stay flags. Default false. */
  tags?: boolean;
  /** Read lone regional-indicator letters, squared words (🆓), circled digits and ⭕ ❌ 💲 © ® between letters. Default false. */
  emojiLetters?: boolean;
  /** Read leetspeak only where the context shows it, never in numbers, prices, dates or versions. `leet` wins. Default false. */
  leetInContext?: boolean;
  /** Drop a strike-through in every script, not only on Latin letters. Default false. */
  strikeThrough?: boolean;
}

/** The defaults plus splitLetters, tags, emojiLetters, leetInContext and strikeThrough: what `findings` uses. */
export declare const THOROUGH: Readonly<Required<UnmaskOptions>>;

/** Unmasked text with a map back to the original. */
export interface Unmasked {
  /** The same string `unmask` returns for the same text and options. */
  readonly text: string;
  /**
   * The span of the original text that `text.slice(start, end)` came from,
   * removed characters between included. Out-of-range input is cut to the text.
   */
  originalSpan(start: number, end: number): Span;
}

/** Plain text for matching, with the tricks undone. Not for display. */
export declare function unmask(text: string, options?: UnmaskOptions): string;

/** `unmask`, with a map from the unmasked text back to the original. */
export declare function unmaskMapped(text: string, options?: UnmaskOptions): Unmasked;

/** Every disguised word: kind "disguise", the trick as label, the plain word as value. Uses THOROUGH. */
export declare function findings(text: string): Finding[];

/** `findings` for your own options. */
export declare function findingsWith(text: string, options?: UnmaskOptions): Finding[];

/** Which tricks `text` uses. */
export declare function tricks(text: string): Set<Trick>;

/** The words or phrases found in `text` as whole words, tolerant of every trick. Returned as passed, in your order. */
export declare function contains<W extends string>(text: string, words: Iterable<W>): W[];
