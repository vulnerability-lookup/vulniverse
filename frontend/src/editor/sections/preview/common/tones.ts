/*
 * Colours for values that carry a signal (severity, exploitation,
 * affected status). The text always stays; the colour only adds to it.
 * Bootstrap theme classes, so dark mode and the HTML download work.
 */
const SUBTLE = {
  danger: "bg-danger-subtle text-danger-emphasis border border-danger-subtle",
  warning: "bg-warning-subtle text-warning-emphasis border border-warning-subtle",
  success: "bg-success-subtle text-success-emphasis border border-success-subtle",
  neutral: "bg-body-tertiary text-body border",
};

// CVSS qualitative ratings; "high" is a lighter red than "critical".
const SEVERITY_CLASSES: Record<string, string> = {
  CRITICAL: "text-bg-danger",
  HIGH: SUBTLE.danger,
  MEDIUM: "text-bg-warning",
  LOW: "text-bg-info",
  NONE: "text-bg-secondary",
};

export function severityClass(severity: unknown): string {
  return SEVERITY_CLASSES[String(severity).toUpperCase()] ?? SUBTLE.neutral;
}

// CVE version status: affected, unaffected, unknown.
export function versionStatusClass(status: unknown): string {
  if (status === "affected") return SUBTLE.danger;
  if (status === "unaffected") return SUBTLE.success;
  return SUBTLE.neutral;
}

export function vulnerableClass(vulnerable: boolean): string {
  return vulnerable ? SUBTLE.danger : SUBTLE.success;
}

/*
 * SSVC decision values that raise priority: exploitation seen or
 * published, automatable, total impact. Everything else stays neutral.
 */
const SSVC_TONES: Record<string, Record<string, string>> = {
  exploitation: { active: SUBTLE.danger, poc: SUBTLE.warning, "public poc": SUBTLE.warning },
  automatable: { yes: SUBTLE.warning },
  "technical impact": { total: SUBTLE.warning },
};

export function ssvcClass(point: string, value: string): string {
  return SSVC_TONES[point.toLowerCase()]?.[value.toLowerCase()] ?? SUBTLE.neutral;
}
