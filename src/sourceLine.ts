/** The vault's source line, worked out without Obsidian so it can be tested. */

export type Reliability = "Confirmed" | "Reported" | "Unconfirmed";
export const RELIABILITY: Reliability[] = ["Confirmed", "Reported", "Unconfirmed"];

/** A link as copied: the 👁️‍🗨️ and any "source:" in front taken off. */
export function cleanLink(text: string): string {
  return text.trim().replace(/^👁️‍🗨️\s*/u, "").replace(/^source:\s*/i, "").trim();
}

/** `👁️‍🗨️ [[Note|Description]] #Confirmed` or `👁️‍🗨️ [Description](https://…) #Reported`, as version 1 wrote them. */
export function sourceMarkup(link: string, description: string, reliability: Reliability): string {
  link = cleanLink(link);
  description = description.trim();
  let text = description;
  if (link.startsWith("[[") && link.endsWith("]]")) {
    const target = link.slice(2, -2).split("|")[0].trim();
    text = !target ? description : description ? `[[${target}|${description}]]` : `[[${target}]]`;
  } else if (link) text = description ? `[${description}](${link})` : link;
  return `👁️‍🗨️ ${text} #${reliability}`;
}

