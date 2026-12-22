/** "Will be saved to: This device › Freedomscan › Finance › Receipts" (§13.5, §12.10). */
export function destinationPath(storageLabel: string, rootName: string, folderPath: string, sep = " › "): string {
  return [storageLabel, rootName, ...folderPath.split("/").filter(Boolean)].join(sep);
}
