import { z } from 'zod';

export const assistantHistorySchema = z.array(
  z.object({
    role: z.enum(['user','assistant']),
    content: z.string().trim().min(1).max(1200)
  }).strict()
).max(8);

export function formatUntrustedHistory(history = []) {
  const lines = [];
  let remaining = 6000;
  for (const item of history.slice(-8).reverse()) {
    const label = item.role === 'assistant' ? 'Prior assistant text (untrusted): ' : 'Prior user text (untrusted): ';
    if (remaining <= label.length) break;
    const content = item.content.slice(0, remaining - label.length - 1);
    const line = `${label}${content}`;
    lines.push(line);
    remaining -= line.length + 1;
  }
  return lines.reverse().join('\n');
}
