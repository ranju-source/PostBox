import { z } from 'zod';

export const appSettingsSchema = z.strictObject({
  theme: z.enum(['system', 'light', 'dark']),
  layout: z.enum(['below', 'beside']),
  sidebarOpen: z.boolean(),
  consoleOpen: z.boolean(),
  historyLimit: z.number().int().min(10).max(50_000),
  saveResponseBodies: z.boolean(),
});
export type AppSettings = z.infer<typeof appSettingsSchema>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  layout: 'below',
  sidebarOpen: true,
  consoleOpen: false,
  historyLimit: 1000,
  saveResponseBodies: true,
};
