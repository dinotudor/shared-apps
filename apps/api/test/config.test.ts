import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "../src/config.ts";

const DATABASE_URL = "postgres://app:secret@localhost:5433/app";
const SECRET = "a-test-secret-that-is-at-least-32-chars";
const required = {
  DATABASE_URL,
  BETTER_AUTH_SECRET: SECRET,
  BETTER_AUTH_URL: "http://localhost:3000",
  GOOGLE_CLIENT_ID: "client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "client-secret",
  AUTH_ALLOWED_EMAILS: "ana@example.com, bruno@example.com",
  AUTH_TRUSTED_ORIGINS: "http://localhost:5173",
  S3_ENDPOINT: "http://127.0.0.1:8333",
  S3_REGION: "us-east-1",
  S3_BUCKET: "dish-photos",
  S3_ACCESS_KEY_ID: "access-key",
  S3_SECRET_ACCESS_KEY: "secret-access-key",
};
const auth = {
  secret: SECRET,
  baseUrl: "http://localhost:3000",
  google: { clientId: "client-id.apps.googleusercontent.com", clientSecret: "client-secret" },
  allowedEmails: ["ana@example.com", "bruno@example.com"],
  trustedOrigins: ["http://localhost:5173"],
  cookieDomain: undefined,
};
const storage = {
  endpoint: "http://127.0.0.1:8333",
  region: "us-east-1",
  bucket: "dish-photos",
  accessKeyId: "access-key",
  secretAccessKey: "secret-access-key",
  forcePathStyle: false,
};

describe("parseConfig", () => {
  it("applies defaults when optional variables are missing, listening on localhost only", () => {
    expect(parseConfig(required)).toEqual({
      port: 3000,
      host: "127.0.0.1",
      logLevel: "info",
      logFormat: "json",
      databaseUrl: DATABASE_URL,
      auth,
      storage,
      whatsForDinner: { timeZone: "America/Sao_Paulo" },
    });
  });

  it("reads What's for dinner's time zone from WFD_TIME_ZONE", () => {
    expect(parseConfig({ ...required, WFD_TIME_ZONE: "Europe/Lisbon" }).whatsForDinner).toEqual({
      timeZone: "Europe/Lisbon",
    });
  });

  it("reads PORT, HOST, LOG_LEVEL and DATABASE_URL from the environment", () => {
    expect(parseConfig({ ...required, PORT: "8080", HOST: "0.0.0.0", LOG_LEVEL: "debug" })).toEqual(
      {
        port: 8080,
        host: "0.0.0.0",
        logLevel: "debug",
        logFormat: "json",
        databaseUrl: DATABASE_URL,
        auth,
        storage,
        whatsForDinner: { timeZone: "America/Sao_Paulo" },
      },
    );
  });

  it("reads LOG_FORMAT, for readable logs in a local run", () => {
    expect(parseConfig({ ...required, LOG_FORMAT: "pretty" }).logFormat).toBe("pretty");
  });

  it("accepts the postgresql:// scheme too", () => {
    const url = "postgresql://app:secret@db:5432/app";

    expect(parseConfig({ ...required, DATABASE_URL: url }).databaseUrl).toBe(url);
  });

  it.each(Object.keys(required))("requires %s", (key) => {
    const parse = () => parseConfig({ ...required, [key]: undefined });

    expect(parse).toThrow(ConfigError);
    expect(parse).toThrow(key);
  });

  it.each([
    ["PORT", "abc"],
    ["PORT", "70000"],
    ["LOG_LEVEL", "loud"],
    ["LOG_FORMAT", "fancy"],
    ["WFD_TIME_ZONE", "America/Nowhere"],
    // A URL can carry a password, so this one matters most.
    ["DATABASE_URL", "mysql://app:secret@localhost/app"],
    ["DATABASE_URL", "not a url secret"],
    // Better Auth signs cookies with it: a short secret is easy to guess.
    ["BETTER_AUTH_SECRET", "too-short-secret"],
    ["BETTER_AUTH_URL", "ftp://localhost:3000/secret"],
    ["AUTH_ALLOWED_EMAILS", "ana@example.com, secret-not-an-email"],
    ["AUTH_TRUSTED_ORIGINS", "localhost:5173/secret"],
    // An origin is scheme, host and port. A path would never match a request's origin.
    ["AUTH_TRUSTED_ORIGINS", "http://localhost:5173/secret"],
    ["AUTH_COOKIE_DOMAIN", "https://example.com/secret"],
    ["S3_ENDPOINT", "storage.example.com/secret"],
    ["S3_FORCE_PATH_STYLE", "secret-yes"],
  ])("rejects an invalid %s, naming the variable but not its value", (key, value) => {
    const parse = () => parseConfig({ ...required, [key]: value });

    expect(parse).toThrow(ConfigError);
    expect(parse).toThrow(key);
    expect(parse).not.toThrow(value);
    expect(parse).not.toThrow("secret");
  });

  it("rejects an allowlist with no emails, which would let nobody sign in", () => {
    expect(() => parseConfig({ ...required, AUTH_ALLOWED_EMAILS: " , " })).toThrow(
      "AUTH_ALLOWED_EMAILS",
    );
  });

  it("reads several trusted origins and an optional cookie domain", () => {
    const config = parseConfig({
      ...required,
      AUTH_TRUSTED_ORIGINS: "https://dinner.example.com/,https://other.example.com",
      AUTH_COOKIE_DOMAIN: "example.com",
    });

    expect(config.auth.trustedOrigins).toEqual([
      "https://dinner.example.com",
      "https://other.example.com",
    ]);
    expect(config.auth.cookieDomain).toBe("example.com");
  });

  it("rejects an empty PORT instead of treating it as port 0", () => {
    expect(() => parseConfig({ ...required, PORT: "" })).toThrow(ConfigError);
  });

  it("rejects an empty HOST instead of falling back to the default", () => {
    expect(() => parseConfig({ ...required, HOST: "" })).toThrow(ConfigError);
  });

  it("reads an S3-compatible service's endpoint and path-style URLs, as SeaweedFS and Google Cloud Storage need", () => {
    const config = parseConfig({
      ...required,
      S3_ENDPOINT: "https://storage.googleapis.com",
      S3_FORCE_PATH_STYLE: "true",
    });

    expect(config.storage).toMatchObject({
      endpoint: "https://storage.googleapis.com",
      forcePathStyle: true,
    });
  });
});
