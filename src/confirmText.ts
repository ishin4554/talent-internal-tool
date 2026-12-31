/** Wording for the confirmations that guard hard-to-undo actions. */

export function finalMovePrompt(name: string, stageName: string, mails: number): string {
  const mailText = mails > 0 ? `會產生 ${mails} 封待寄信。` : ''
  return `確定把「${name}」移到「${stageName}」？${mailText}移動後無法移回。`
}

/** Sending one mail is the explicit per-mail button; only batches get a second check. */
export function batchSendPrompt(count: number): string | null {
  return count > 1 ? `確定寄出 ${count} 封信？寄出後無法收回。` : null
}
