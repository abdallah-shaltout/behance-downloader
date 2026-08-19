import { z } from 'zod';

export const ConfigSchema = z.object({
  version: z.literal(4),

  download: z.object({
    folder: z.string(),
    concurrentProjects: z.number().int().min(1).max(16).default(4),
    concurrentImages: z.number().int().min(1).max(32).default(8),
    retryAttempts: z.number().int().min(0).max(10).default(3),
    retryBackoffMs: z.number().int().min(100).default(1000),
    timeoutMs: z.number().int().min(5_000).default(60_000),
    skipExisting: z.boolean().default(true),
    preferOriginalSize: z.boolean().default(true),
  }),

  organize: z.object({
    template: z.string().default('{owner}/{title}/{index}-{id}.{ext}'),
    createSubfolders: z.boolean().default(true),
    writeExif: z.boolean().default(true),
    sanitize: z.enum(['latin', 'unicode', 'strict']).default('latin'),
    downloadVideos: z.boolean().default(true),
  }),

  behance: z.object({
    skipByHistory: z.boolean().default(false),
    modulesAsGalleries: z.boolean().default(false),
    useApiWhenPossible: z.boolean().default(true),
  }),

  browser: z.object({
    mode: z.enum(['bundled', 'system', 'custom']).default('bundled'),
    customPath: z.string().optional(),
    headless: z.boolean().default(true),
    scrollStrategy: z.enum(['adaptive', 'aggressive', 'conservative']).default('adaptive'),
  }),

  ui: z.object({
    theme: z.enum(['dark', 'light', 'system']).default('system'),
    accent: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .default('#FF4A1C'),
    reducedMotion: z.boolean().default(false),
    showThumbnails: z.boolean().default(true),
    hasSeenOnboarding: z.boolean().default(false),
  }),

  advanced: z.object({
    logLevel: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
    autoUpdate: z.boolean().default(true),
    telemetry: z.literal(false).default(false),
  }),
});

export type Config = z.infer<typeof ConfigSchema>;

// Applied when no config file exists yet, or as the merge base for partial/legacy data.
export const defaultConfig: Config = ConfigSchema.parse({
  version: 4,
  download: { folder: '' },
  organize: {},
  behance: {},
  browser: {},
  ui: {},
  advanced: {},
});
