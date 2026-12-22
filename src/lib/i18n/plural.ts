import type { MessageKey } from './dictionaries';

/** The key for `n` in this language. Arabic counts in four ways: one, two, 3–10 and the rest. */
export const pluralKey = (locale: string, n: number, other: MessageKey, forms: Partial<Record<Intl.LDMLPluralRule, MessageKey>>) =>
  forms[new Intl.PluralRules(locale).select(n)] ?? other;
