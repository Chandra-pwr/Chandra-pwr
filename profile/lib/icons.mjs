import * as simpleIcons from "simple-icons";

const SLUG_TO_EXPORT = new Map();
for (const exportName of Object.keys(simpleIcons)) {
  const icon = simpleIcons[exportName];
  if (icon && typeof icon === "object" && icon.slug && icon.path) {
    SLUG_TO_EXPORT.set(String(icon.slug).toLowerCase(), icon);
  }
}

const FALLBACK_LINE_PATH =
  "M4 4h16v16H4V4zm3 4v8h10V8H7zm2 2h6v4H9v-4z";

/**
 * Resolve an icon path in 24x24 viewBox from simple-icons, or return a crisp square fallback.
 */
export function resolveIconSvgPath(slug) {
  if (!slug) return FALLBACK_LINE_PATH;
  const icon = SLUG_TO_EXPORT.get(String(slug).toLowerCase());
  return icon?.path || FALLBACK_LINE_PATH;
}
