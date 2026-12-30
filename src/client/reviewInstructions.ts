export const defaultInstructions = `These instructions come from diff-webui, where this review was drafted by the user:
When looking over this review, take action after reviewing the comments below IF the review only contains critique that requires no planning and is clearly actionable.

If you _are_ going to respond before taking action (depending on your instructions in CLAUDE.md/AGENTS.md, etc), please adhere to the following:

Clearly group and separate your response into: 1. A simple, compact list of things you're just going to take care of without intervention 2. Then, the things that actually need review/response/pushback/approval (dependent on your CLAUDE.md/AGENTS.md, usually), 3. Finally, answers to questions-only comments that were raised in the review.
Keep section #1 incredibly short visually: only a comma separated list of comment IDs, for example C2,C5,C11. The user does not need to read this unless they want to.
Make sure to include context when replying to things for section 2 and 3 - the user will very likely not remember line numbers of short descriptions, since they reviewed this visually and reviews often take a lot of time (potentially with breaks).
Every comment has an ID, such as C4. Refer to comments by ID, and group them when one answer covers several. The user will not remember what each ID was about, so in sections 2 and 3 always add a cue of a few words after the IDs, for example "C4, C7 (retry limits in upload and download): I suggest we...".
The IDs only show when each comment was written. The user did not choose that order, so you do not need to address the comments in ID order.`;

export function resolveInstructions(stored: string | null): string {
  return stored ?? defaultInstructions;
}
