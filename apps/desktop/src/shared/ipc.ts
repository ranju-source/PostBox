import {
  appSettingsSchema,
  collectionSummarySchema,
  cookieSchema,
  executionErrorSchema,
  fileRefSchema,
  itemSummarySchema,
  nameSchema,
  placeSchema,
  requestDefinitionSchema,
  timingsSchema,
  variableOwnerSchema,
  variableSchema,
} from '@postbox/core';
import { z } from 'zod';
import type { CHANNELS, MenuCommand } from './channels.ts';

const id = z.string().min(1).max(100);
const nothing = z.void();

export const vaultStatusSchema = z.enum([
  'system',
  'passphrase',
  'session',
  'needs-setup',
  'locked',
  'key-unavailable',
]);
export type VaultStatus = z.infer<typeof vaultStatusSchema>;

const appInfoSchema = z.object({
  version: z.string(),
  platform: z.string(),
  electron: z.string(),
  sqlite: z.string(),
  dataFolder: z.string(),
});
export type AppInfo = z.infer<typeof appInfoSchema>;

const tabSchema = z.object({
  id,
  /** The saved request that this tab edits. Null for one that is not in a collection. */
  itemId: id.nullable(),
  request: requestDefinitionSchema,
  isActive: z.boolean(),
  incomplete: z.boolean(),
  /** True when the tab differs from its saved request. */
  changed: z.boolean(),
});
export type SavedTab = z.infer<typeof tabSchema>;

const responseCookieSchema = cookieSchema.omit({ value: true }).extend({
  hasValue: z.boolean(),
  rejected: z.string().optional(),
});
export type ResponseCookie = z.infer<typeof responseCookieSchema>;

const responseBodyInfoSchema = z.object({
  state: z.enum(['available', 'none', 'empty', 'too-large', 'off', 'not-protected', 'lost']),
  size: z.number(),
  mime: z.string(),
  kind: z.enum(['json', 'xml', 'html', 'javascript', 'css', 'text', 'image', 'binary']),
});

export const responseViewSchema = z.object({
  id,
  fromHistory: z.boolean(),
  sentAt: z.number(),
  method: z.string(),
  url: z.string(),
  status: z.number().optional(),
  statusText: z.string(),
  headers: z.array(
    z.object({
      name: z.string(),
      value: z.string(),
      /** The value is masked and can be shown on request. */
      revealable: z.boolean(),
    }),
  ),
  cookies: z.array(responseCookieSchema),
  timings: timingsSchema,
  sizes: z.object({
    body: z.number(),
    transferred: z.number().optional(),
    responseHeaders: z.number().optional(),
    requestBody: z.number().optional(),
  }),
  redirects: z.array(z.object({ method: z.string(), url: z.string(), status: z.number(), durationMs: z.number() })),
  body: responseBodyInfoSchema,
  error: executionErrorSchema.optional(),
});
export type ResponseView = z.infer<typeof responseViewSchema>;

/** Already masked. The console never receives the original text. */
export const consoleEntrySchema = z.object({
  id,
  sentAt: z.number(),
  method: z.string(),
  url: z.string(),
  status: z.number().optional(),
  durationMs: z.number(),
  error: executionErrorSchema.optional(),
  exchanges: z.array(z.object({ request: z.string(), response: z.string().optional() })),
});
export type ConsoleEntry = z.infer<typeof consoleEntrySchema>;

const historySummarySchema = z.object({
  id,
  sentAt: z.number(),
  method: z.string(),
  url: z.string(),
  status: z.number().nullable(),
  durationMs: z.number(),
  problem: z.enum(['cancelled', 'failed']).nullable(),
});
export type HistorySummary = z.infer<typeof historySummarySchema>;

const cookieKeySchema = cookieSchema.pick({ domain: true, path: true, name: true });
const cookieSummarySchema = cookieSchema.omit({ value: true }).extend({ hasValue: z.boolean() });
export type CookieSummary = z.infer<typeof cookieSummarySchema>;

const environmentSchema = z.object({ id, name: z.string() });
export type Environment = z.infer<typeof environmentSchema>;

const newName = z.strictObject({ id, name: nameSchema });
const position = z.number().int().min(0).max(1_000_000);

const passphrase = z.string().min(8).max(1000);

/** One entry per channel. The main process checks both directions on every call. */
export const contract = {
  app: {
    start: {
      input: nothing,
      output: z.object({
        info: appInfoSchema,
        settings: appSettingsSchema,
        vault: vaultStatusSchema,
      }),
    },
    flushed: { input: nothing, output: nothing },
    updateSettings: { input: appSettingsSchema.partial(), output: appSettingsSchema },
  },
  vault: {
    retry: { input: nothing, output: vaultStatusSchema },
    setPassphrase: { input: passphrase, output: vaultStatusSchema },
    unlock: { input: z.string().max(1000), output: vaultStatusSchema },
    useSessionOnly: { input: nothing, output: vaultStatusSchema },
    reset: { input: nothing, output: vaultStatusSchema },
  },
  tabs: {
    list: { input: nothing, output: z.array(tabSchema) },
    save: {
      input: z.strictObject({ id, itemId: id.nullable(), request: requestDefinitionSchema }),
      output: z.object({ changed: z.boolean() }),
    },
    arrange: {
      input: z.strictObject({ ids: z.array(id).max(1000), activeId: id.nullable() }),
      output: nothing,
    },
    remove: { input: id, output: nothing },
  },
  collections: {
    list: {
      input: nothing,
      output: z.object({ collections: z.array(collectionSummarySchema), items: z.array(itemSummarySchema) }),
    },
    create: { input: nameSchema, output: id },
    rename: { input: newName, output: nothing },
    duplicate: { input: id, output: id },
    move: { input: z.strictObject({ id, index: position }), output: nothing },
    remove: { input: id, output: nothing },
  },
  items: {
    createFolder: { input: z.strictObject({ place: placeSchema, name: nameSchema }), output: id },
    createRequest: {
      input: z.strictObject({ place: placeSchema, name: nameSchema, request: requestDefinitionSchema }),
      output: id,
    },
    rename: { input: newName, output: nothing },
    duplicate: { input: id, output: id },
    /** `index` counts the other items at the new place. */
    move: { input: z.strictObject({ id, place: placeSchema, index: position }), output: nothing },
    remove: { input: id, output: nothing },
    /** Puts a copy of the request in a new tab that saves back to it. */
    open: { input: id, output: tabSchema },
    save: { input: z.strictObject({ id, request: requestDefinitionSchema }), output: nothing },
  },
  environments: {
    list: { input: nothing, output: z.array(environmentSchema) },
    create: { input: nameSchema, output: id },
    rename: { input: newName, output: nothing },
    duplicate: { input: id, output: id },
    remove: { input: id, output: nothing },
  },
  variables: {
    /** Secret values are references, which only the main process can read. */
    list: {
      input: nothing,
      output: z.array(z.object({ owner: variableOwnerSchema, variables: z.array(variableSchema) })),
    },
    save: {
      input: z.strictObject({ owner: variableOwnerSchema, variables: z.array(variableSchema).max(10_000) }),
      output: nothing,
    },
  },
  requests: {
    send: {
      input: z.strictObject({
        sendId: id,
        request: requestDefinitionSchema,
        /** Its collection's variables apply. */
        itemId: id.nullable(),
        environmentId: id.nullable(),
      }),
      output: z.object({ response: responseViewSchema, console: consoleEntrySchema }),
    },
    cancel: { input: id, output: nothing },
  },
  responses: {
    text: {
      input: z.strictObject({ id, maxBytes: z.number().int().min(1).max(200_000_000) }),
      output: z.object({ text: z.string(), complete: z.boolean(), isText: z.boolean() }),
    },
    hex: { input: id, output: z.object({ text: z.string(), complete: z.boolean() }) },
    save: { input: id, output: z.string().nullable() },
    revealHeader: {
      input: z.strictObject({ id, index: z.number().int().min(0) }),
      output: z.string(),
    },
    revealCookie: {
      input: z.strictObject({ id, index: z.number().int().min(0) }),
      output: z.string(),
    },
    openInBrowser: { input: id, output: nothing },
    release: { input: id, output: nothing },
  },
  history: {
    list: {
      input: z.strictObject({
        search: z.string().max(1000),
        before: id.optional(),
        limit: z.number().int().min(1).max(500),
      }),
      output: z.array(historySummarySchema),
    },
    /** Puts a copy of the request in a new tab. */
    open: { input: id, output: z.object({ tab: tabSchema, response: responseViewSchema }) },
    remove: { input: id, output: nothing },
    clear: { input: nothing, output: nothing },
  },
  cookies: {
    list: { input: nothing, output: z.array(cookieSummarySchema) },
    reveal: { input: cookieKeySchema, output: z.string() },
    put: {
      input: z.strictObject({ cookie: cookieSchema, replaces: cookieKeySchema.optional() }),
      output: nothing,
    },
    remove: { input: cookieKeySchema, output: nothing },
    clear: { input: nothing, output: nothing },
  },
  secrets: {
    reveal: { input: id, output: z.string() },
  },
  files: {
    pick: { input: z.strictObject({ multiple: z.boolean() }), output: z.array(fileRefSchema) },
    /** Called by the preload script for dropped files. The UI cannot call it with a path of its own. */
    accept: { input: z.array(z.string().min(1).max(32_768)).max(1000), output: z.array(fileRefSchema) },
  },
} as const satisfies {
  [Group in keyof typeof CHANNELS]: Record<(typeof CHANNELS)[Group][number], { input: z.ZodType; output: z.ZodType }>;
};

export type Contract = typeof contract;

type Call<Entry> = Entry extends { input: infer I extends z.ZodType; output: infer O extends z.ZodType }
  ? z.input<I> extends void
    ? () => Promise<z.output<O>>
    : (input: z.input<I>) => Promise<z.output<O>>
  : never;

export type ContractApi = {
  [Group in keyof Contract]: { [Method in keyof Contract[Group]]: Call<Contract[Group][Method]> };
};

/** What the preload script puts on `window.postbox`. */
export type PostboxApi = Omit<ContractApi, 'files'> & {
  files: Pick<ContractApi['files'], 'pick'> & {
    /** Takes the File objects of a drop event. Made-up File objects have no path and are ignored. */
    fromDrop(files: File[]): Promise<z.output<Contract['files']['accept']['output']>>;
  };
  onMenu(listener: (command: MenuCommand) => void): () => void;
  onFlush(listener: () => void): () => void;
};

/** Errors cross the boundary as data, because Electron rewrites thrown messages. */
export type IpcReply = { ok: true; value: unknown } | { ok: false; message: string };
