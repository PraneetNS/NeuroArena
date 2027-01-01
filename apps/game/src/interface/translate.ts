import { en, type MessageKey, type Messages } from './en.js';

export function translator(messages: Partial<Messages>) {
  return (key: MessageKey, values: Record<string, string | number> = {}) =>
    (messages[key] ?? en[key]).replace(/\{(\w+)\}/g, (token, name) => String(values[name] ?? token));
}

export type Translate = ReturnType<typeof translator>;
