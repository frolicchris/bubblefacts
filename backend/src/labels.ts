// Record labels: what an infobox or Wikidata puts in the label slot when there is no label
// (#586: "was released on Self-released."). A placeholder is never named as a label

const SELF_RELEASED = /^self[- ]?(released?|release|published|publishing)$/i;
const NO_LABEL = /^(self|independent|independent (release|music|label)|indie|none|no label|unsigned|n\/?a|diy|unknown|various)$/i;

/** True for "Self-released", "Independent", "None" and the like */
export function isPlaceholderLabel(name: string): boolean {
  const n = name.trim().replace(/\.$/, "");
  return SELF_RELEASED.test(n) || NO_LABEL.test(n);
}

// A catalog number in the label slot: alone ("Motown, M 1140") or after the label ("Decca 18570")
const CATALOG_NUMBER = /^[A-Z]{0,3}[ -]?\d[\d -]*[A-Z]?$/i;
const TRAILING_CATALOG_NUMBER = /\s+\d[\d-]{2,}$/;

/** The labels that are labels, and whether the list said self-released */
export function realLabels(names: string[]): { labels: string[]; selfReleased: boolean } {
  return {
    labels: names
      .filter((n) => !isPlaceholderLabel(n) && !CATALOG_NUMBER.test(n.trim()))
      .map((n) => n.trim().replace(TRAILING_CATALOG_NUMBER, "")),
    selfReleased: names.some((n) => SELF_RELEASED.test(n.trim().replace(/\.$/, ""))),
  };
}
