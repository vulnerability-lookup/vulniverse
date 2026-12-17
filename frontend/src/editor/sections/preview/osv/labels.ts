// OSV range events in words; "introduced 0" means from the first version.
export function rangeEventLabel(kind: string, value: unknown): string {
  const version = String(value);

  switch (kind) {
    case "introduced":
      return version === "0" ? "from the first version" : `from ${version}`;
    case "fixed":
      return `fixed in ${version}`;
    case "last_affected":
      return `up to and including ${version}`;
    case "limit":
      return `limit ${version}`;
    default:
      return `${kind.replace(/_/g, " ")} ${version}`;
  }
}

// "CVSS 3.1" from the vector's prefix, or the OSV severity type as written.
export function severityTypeLabel(type: string, score: string): string {
  const version = /^CVSS:(\d\.\d)\//.exec(score)?.[1];

  if (version) return `CVSS ${version}`;

  return type === "CVSS_V2" ? "CVSS 2.0" : type;
}
