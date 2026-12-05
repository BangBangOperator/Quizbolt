// The full question bank: the original 8 per category (questions.js, first option correct),
// their explanations, and the extra 12 per category (moreQuestions.js). Every item ends up as
// { q, options: [RIGHT, wrong, wrong, wrong], why } and the first option is always the right one.
import { bank as base } from "./questions";
import { explanations } from "./explanations";
import { extra } from "./moreQuestions";

export const bank = Object.fromEntries(
  Object.entries(base).map(([category, list]) => [
    category,
    [
      ...list.map((item, i) => ({ ...item, why: explanations[category]?.[i] ?? "" })),
      ...(extra[category] ?? []).map(([q, ...rest]) => ({ q, options: rest.slice(0, 4), why: rest[4] })),
    ],
  ]),
);
