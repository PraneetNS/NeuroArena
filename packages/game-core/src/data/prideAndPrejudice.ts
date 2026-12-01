/**
 * Bundled Excerpts from Jane Austen's "Pride and Prejudice" (1813).
 * Public domain text with distinct 19th-century regency vocabulary, syntax, and dialogue.
 * Used for the off_domain shard category.
 */

export const PRIDE_AND_PREJUDICE_EXCERPTS: string[] = [
  "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife. However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters.",
  "\"My dear Mr. Bennet,\" said his lady to him one day, \"have you heard that Netherfield Park is let at last?\" Mr. Bennet replied that he had not. \"But it is,\" returned she; \"for Mrs. Long has just been here, and she told me all about it.\" Mr. Bennet made no answer. \"Do you not want to know who has taken it?\" cried his wife impatiently.",
  "Elizabeth Bennet had been obliged, by the scarcity of gentlemen, to sit down for two dances; and during part of that time, Mr. Darcy had been standing near enough for her to hear a conversation between him and Mr. Bingley, who came from the dance for a few minutes, to press his friend to join it. \"Come, Darcy,\" said he, \"I must have you dance.\"",
  "\"I would not be so fastidious as you are,\" cried Mr. Bingley, \"for a kingdom! Upon my honour, I never met with so many pleasant girls in my life as I have this evening; and there are several of them uncommonly pretty.\" \"You are dancing with the only handsome girl in the room,\" said Mr. Darcy, looking at the eldest Miss Bennet.",
  "\"Which do you mean?\" and turning round he looked for a moment at Elizabeth, till catching her eye, he withdrew his own and coldly said: \"She is tolerable, but not handsome enough to tempt me; I am in no humour at present to give consequence to young ladies who are slighted by other men. You had better return to your partner and enjoy her smiles.\"",
  "Mr. Darcy had at first scarcely allowed her to be pretty; he had looked at her without admiration at the ball, and when they next met he looked at her only to criticise. But no sooner had he made it clear to himself and his friends that she hardly had a good feature in her face, than he began to find it was rendered uncommonly intelligent by the beautiful expression of her dark eyes.",
  "\"I have been meditating on the very great pleasure which a pair of fine eyes in the face of a pretty woman can bestow.\" Miss Bingley immediately fixed her eyes on his face, and desired he would tell her what lady had the credit of inspiring such reflections. Mr. Darcy replied with great intrepidity: \"Miss Elizabeth Bennet.\"",
  "\"In vain I have struggled. It will not do. My feelings will not be repressed. You must allow me to tell you how ardently I admire and love you.\" Elizabeth's astonishment was beyond expression. She stared, coloured, doubted, and was silent. This he considered sufficient encouragement; and an avowal of all that he felt, and had long felt for her, immediately followed.",
  "Elizabeth felt herself growing more angry every moment; yet she tried to the utmost to speak with composure when she said: \"You are mistaken, Mr. Darcy, if you suppose that the mode of your declaration affected me in any other way, than as it spared me the concern which I might have felt in refusing you, had you behaved in a more gentlemanlike manner.\"",
  "\"From the very beginning—from the first moment, I may almost say—of my acquaintance with you, your manners, impressing me with the fullest belief of your arrogance, your conceit, and your selfish disdain of the feelings of others, were such as to form the groundwork of disapprobation on which succeeding events have built so immovable a dislike.\""
];

/**
 * Verified Chapter Split Specification for Domain Adaptation Tuning.
 * Clean, LF-normalized text across Chapters 1-61.
 */
export const NOVEL_CHAPTERS = {
  total: 61,
  tuningChapters: [1, 52] as const,
  heldOutChapters: [53, 61] as const,
  heldOutChars: 107052,
  heldOutTokens: 43560
} as const;
