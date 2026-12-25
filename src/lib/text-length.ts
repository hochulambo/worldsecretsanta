/** Count user-visible characters, not UTF-16 units. */
export function graphemeLength(text: string): number {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].length;
  }
  return [...text].length;
}

export function sliceGraphemes(text: string, max: number): string {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const parts = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)];
    return parts.slice(0, max).map((part) => part.segment).join("");
  }
  return [...text].slice(0, max).join("");
}
