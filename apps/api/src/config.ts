import { z } from "zod";

/** A comma-separated list, trimmed, without empty entries. */
const commaList = (item: z.ZodType<string, string>) =>
  z
    .string()
    .transform((value) =>
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item).min(1));

const httpUrl = z.url({ protocol: /^https?$/ });

// Scheme, host and port only: Better Auth compares it with a request's Origin header.
const origin = httpUrl
  .refine((value) => new URL(value).origin === value.replace(/\/$/, ""), {
    error: "must be an origin, such as https://dinner.example.com, without a path",
  })
  .transform((value) => new URL(value).origin);

/** An IANA time zone name, such as America/Sao_Paulo, that this Node knows. */
const timeZone = z.string().refine(
  (value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      // RangeError: not a time zone this Node knows. The issue names it, so it isn't lost.
      return false;
    }
  },
  { error: "must be an IANA time zone, such as America/Sao_Paulo" },
);

// Required: the API has no use without its database.
const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ });

const configSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    // Localhost by default so a dev machine doesn't expose the API to its network.
    // Containers set HOST=0.0.0.0.
    HOST: z.string().min(1).default("127.0.0.1"),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    // json in production, where log tools read it; pretty for a person reading a local run.
    LOG_FORMAT: z.enum(["json", "pretty"]).default("json"),
    DATABASE_URL: databaseUrl,
    // Signs session cookies. Generate one with `openssl rand -base64 32`.
    BETTER_AUTH_SECRET: z.string().min(32),
    // Public URL of this API. Google sends people back to <it>/api/auth/callback/google.
    BETTER_AUTH_URL: httpUrl,
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    // Who may sign in (playbook ADR 0008). In the environment, never in code: the repo is public.
    AUTH_ALLOWED_EMAILS: commaList(z.email()),
    // The frontends' origins: Better Auth only redirects to them and accepts requests from them.
    AUTH_TRUSTED_ORIGINS: commaList(origin),
    // Production only: the parent domain of the API and the frontends, to share the cookie.
    AUTH_COOKIE_DOMAIN: z.hostname().optional(),
    // Object storage for dish photos: any S3-compatible service (docs/object-storage.md).
    // Required, so a missing one stops startup: SeaweedFS locally, any S3-compatible service in production.
    S3_ENDPOINT: httpUrl,
    // The region requests are signed for. Services without regions take "auto" or "us-east-1".
    S3_REGION: z.string().min(1),
    S3_BUCKET: z.string().min(1),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    // host/bucket/key instead of bucket.host/key: SeaweedFS needs it.
    S3_FORCE_PATH_STYLE: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    // What's for dinner's one time zone: what "today" means there (brief D1).
    WFD_TIME_ZONE: timeZone.default("America/Sao_Paulo"),
  })
  .transform((env) => ({
    port: env.PORT,
    host: env.HOST,
    logLevel: env.LOG_LEVEL,
    logFormat: env.LOG_FORMAT,
    databaseUrl: env.DATABASE_URL,
    auth: {
      secret: env.BETTER_AUTH_SECRET,
      baseUrl: env.BETTER_AUTH_URL,
      google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET },
      allowedEmails: env.AUTH_ALLOWED_EMAILS,
      trustedOrigins: env.AUTH_TRUSTED_ORIGINS,
      cookieDomain: env.AUTH_COOKIE_DOMAIN,
    },
    storage: {
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    },
    whatsForDinner: { timeZone: env.WFD_TIME_ZONE },
  }));

// `pnpm db:migrate` needs the database only. It uses the server's rule for DATABASE_URL,
// and the deployed release step doesn't have to hold the sign-in secrets.
const migrateConfigSchema = z
  .object({ DATABASE_URL: databaseUrl })
  .transform((env) => ({ databaseUrl: env.DATABASE_URL }));

// Derived from the schema, so a new variable can't be parsed but forgotten here.
export type Config = z.output<typeof configSchema>;
export type MigrateConfig = z.output<typeof migrateConfigSchema>;

export class ConfigError extends Error {
  override name = "ConfigError";
}

const parseWith =
  <T>(schema: z.ZodType<T>) =>
  (env: Record<string, string | undefined>): T => {
    const result = schema.safeParse(env);
    if (!result.success) {
      // Name the variable and the rule only: values may be secrets.
      const problems = result.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      );
      throw new ConfigError(`Invalid environment:\n  ${problems.join("\n  ")}`);
    }
    return result.data;
  };

export const parseConfig: (env: Record<string, string | undefined>) => Config =
  parseWith(configSchema);

export const parseMigrateConfig: (env: Record<string, string | undefined>) => MigrateConfig =
  parseWith(migrateConfigSchema);
