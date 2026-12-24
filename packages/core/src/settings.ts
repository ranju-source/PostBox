import { z } from 'zod';

export const appSettingsSchema = z.strictObject({
  theme: z.enum(['system', 'light', 'dark']),
  layout: z.enum(['below', 'beside']),
  sidebarOpen: z.boolean(),
  sidebarView: z.enum(['collections', 'history']),
  /** Collections and folders that are open in the sidebar. */
  expandedIds: z.array(z.string().max(100)).max(10_000),
  activeEnvironmentId: z.string().max(100).nullable(),
  consoleOpen: z.boolean(),
  historyLimit: z.number().int().min(10).max(50_000),
  saveResponseBodies: z.boolean(),
});
export type AppSettings = z.infer<typeof appSettingsSchema>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  layout: 'below',
  sidebarOpen: true,
  sidebarView: 'collections',
  expandedIds: [],
  activeEnvironmentId: null,
  consoleOpen: false,
  historyLimit: 1000,
  saveResponseBodies: true,
};
