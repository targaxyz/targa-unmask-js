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
}

/** Plain text for matching, with the tricks undone. Not for display. */
export declare function unmask(text: string, options?: UnmaskOptions): string;

/** Which tricks `text` uses. */
export declare function tricks(text: string): Set<Trick>;

/** The words or phrases found in `text` as whole words, tolerant of every trick. Returned as passed, in your order. */
export declare function contains<W extends string>(text: string, words: Iterable<W>): W[];
