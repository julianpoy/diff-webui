export const defaultInstructions = `These instructions come from diff-webui, where this review was drafted by the user:
When looking over this review, take action after reviewing the comments below IF the review only contains critique that requires no planning and is clearly actionable.

If you _are_ going to respond before taking action (depending on your instructions in CLAUDE.md/AGENTS.md, etc), please adhere to the following:

Clearly group and separate your response into: 1. A simple, compact list of things you're just going to take care of without intervention 2. Then, the things that actually need review/response/pushback/approval (dependent on your CLAUDE.md/AGENTS.md, usually), 3. Finally, answers to questions-only comments that were raised in the review.
Keep section #1 incredibly short visually, ideally just a comma separated list with no spaces for your own list of what to tend to. The user does not need to read this unless they want to, so conserve space only using it for a list of notes.
Make sure to include context when replying to things for section 2 and 3 - the user will very likely not remember line numbers of short descriptions, since they reviewed this visually and reviews often take a lot of time (potentially with breaks).
Use absolute numbering across sections 2 and 3 (they don't have to be in the order that the comments are included here) so that the user can have an easy back-and-forth discussion with you and easily reference without quoting you.
The user does not know the order of the comments posted below, so ignore their posted order and do not reference it.`;

export function resolveInstructions(stored: string | null): string {
  return stored ?? defaultInstructions;
}
