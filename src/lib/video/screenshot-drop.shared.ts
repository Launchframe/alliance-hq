const TOUCH_DEVICE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet|Silk|Kindle|PlayBook/i;

/** Drag-and-drop is a desktop gesture. Phones and tablets get tap wording only. */
export function screenshotDropOffersDrag(input: {
  userAgent: string;
  maxTouchPoints?: number;
  platform?: string;
}): boolean {
  if (TOUCH_DEVICE.test(input.userAgent)) return false;
  // iPadOS reports a desktop Macintosh user agent and identifies itself by touch.
  if (input.platform === "MacIntel" && (input.maxTouchPoints ?? 0) > 1) return false;
  return true;
}
