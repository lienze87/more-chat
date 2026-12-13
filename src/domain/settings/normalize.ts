import {z} from 'zod';
import {DEFAULT_SETTINGS, type Settings} from './types';
import {
  READING_MODES,
  REMINDER_LANGUAGES,
  REASONING_EFFORTS,
  SAFETY_LEVELS,
  THEME_MODES,
} from './options';

const nonBlank = z.string().trim().min(1);
const settingsSchema = z.object({
  baseUrl: nonBlank.catch(DEFAULT_SETTINGS.baseUrl),
  model: nonBlank.catch(DEFAULT_SETTINGS.model),
  systemPrompt: z.string().catch(DEFAULT_SETTINGS.systemPrompt),
  thinking: z.boolean().catch(DEFAULT_SETTINGS.thinking),
  reasoningEffort: z
    .enum(REASONING_EFFORTS)
    .catch(DEFAULT_SETTINGS.reasoningEffort),
  webSearch: z.boolean().catch(DEFAULT_SETTINGS.webSearch),
  readUrl: z.boolean().catch(DEFAULT_SETTINGS.readUrl),
  safetyLevel: z.enum(SAFETY_LEVELS).catch(DEFAULT_SETTINGS.safetyLevel),
  autoTitle: z.boolean().catch(DEFAULT_SETTINGS.autoTitle),
  language: z.enum(REMINDER_LANGUAGES).catch(DEFAULT_SETTINGS.language),
  location: z.string().catch(DEFAULT_SETTINGS.location),
  themeMode: z.enum(THEME_MODES).catch(DEFAULT_SETTINGS.themeMode),
  readerNoteMode: z.enum(READING_MODES).catch(DEFAULT_SETTINGS.readerNoteMode),
  readerShowImages: z.boolean().catch(DEFAULT_SETTINGS.readerShowImages),
  readerShowDiscussions: z
    .boolean()
    .catch(DEFAULT_SETTINGS.readerShowDiscussions),
});

export function normalizeSettings(raw: unknown): Settings {
  const result = settingsSchema.safeParse(raw);
  return result.success ? result.data : {...DEFAULT_SETTINGS};
}
