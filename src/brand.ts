/** Display copy only. The canonical disclaimer is part of a saved plan's paper reference;
 * render its current brand without rewriting that record or a family's own wording. */
import { CLINICAL_DISCLAIMER } from "@/public/care-plan";

export const PRODUCT_NAME = "KairosBy";
const defaultDisplayDisclaimer = CLINICAL_DISCLAIMER.replace(/^Kairos\b/, PRODUCT_NAME);

export function displayDisclaimer(stored?: string): string {
  return !stored || stored === CLINICAL_DISCLAIMER ? defaultDisplayDisclaimer : stored;
}
