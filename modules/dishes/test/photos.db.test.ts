import { TRPCError } from "@trpc/server";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCallerFactory, router, silentCallLogger } from "@shared-apps/api-core";
import type { Viewer } from "@shared-apps/auth";
import { createTestUser } from "@shared-apps/auth/testing";
import { startTestDatabase } from "@shared-apps/db/testing";
import type { TestDatabase } from "@shared-apps/db/testing";
import { createObjectStorage } from "@shared-apps/storage";
import type { ObjectStorage } from "@shared-apps/storage";
import { startTestStorage } from "@shared-apps/storage/testing";
import {
  createDishes,
  dishesRouter,
  DishNotFoundError,
  UnsupportedPhotoError,
} from "../src/index.ts";
import type { Dishes } from "../src/index.ts";

let database: TestDatabase;
let storage: ObjectStorage;
let dishes: Dishes;
let ana: string;
const loggedErrors: Record<string, unknown>[] = [];
const log = {
  error: (fields: Record<string, unknown>) => {
    loggedErrors.push(fields);
  },
};

beforeAll(async () => {
  database = await startTestDatabase();
  storage = createObjectStorage(await startTestStorage());
  dishes = createDishes(database.db, { timeZone: "America/Sao_Paulo", photos: storage, log });
  ana = await createTestUser(database.db, {
    id: "ana",
    name: "Ana Teste",
    email: "ana@example.com",
  });
});

afterAll(async () => {
  await database.stop();
});

const newDish = async (name = "Feijoada") =>
  (await dishes.create(ana, { name, instructions: "", ingredients: [] })).id;

/** A phone photo stand-in, in a colour that tells photos apart. */
const photo = (red: number) =>
  sharp({
    create: { width: 2000, height: 1500, channels: 3, background: { r: red, g: 80, b: 40 } },
  })
    .jpeg()
    .toBuffer();

/** What a browser gets from `url`: its status, and the image's size when there is one. */
const load = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) return { status: response.status };
  const { width, height, format } = await sharp(await response.arrayBuffer()).metadata();
  return { status: response.status, width, height, format };
};

describe("dish photos", () => {
  it("has no photo on a new dish", async () => {
    const id = await newDish();

    expect((await dishes.get(ana, id)).photoUrl).toBeNull();
  });

  it("serves a dish's photo at web size, and a square thumbnail in the list", async () => {
    const id = await newDish("Moqueca");

    await dishes.setPhoto(id, await photo(200));

    const { photoUrl } = await dishes.get(ana, id);
    const listed = (await dishes.list(ana, { sort: "recent" })).find((dish) => dish.id === id);
    expect(await load(photoUrl ?? "")).toEqual({
      status: 200,
      width: 1600,
      height: 1200,
      format: "webp",
    });
    expect(await load(listed?.thumbnailUrl ?? "")).toEqual({
      status: 200,
      width: 320,
      height: 320,
      format: "webp",
    });
  });

  it("deletes the old photo when a new one replaces it", async () => {
    const id = await newDish();
    await dishes.setPhoto(id, await photo(10));
    const old = await dishes.get(ana, id);
    const oldThumbnail = (await dishes.list(ana, { sort: "recent" })).find(
      (dish) => dish.id === id,
    );

    await dishes.setPhoto(id, await photo(250));

    expect((await load(old.photoUrl ?? "")).status).toBe(404);
    expect((await load(oldThumbnail?.thumbnailUrl ?? "")).status).toBe(404);
    const current = await dishes.get(ana, id);
    expect(current.photoUrl).not.toBe(old.photoUrl);
    expect((await load(current.photoUrl ?? "")).status).toBe(200);
  });

  it("removes a dish's photo, deleting it from storage", async () => {
    const id = await newDish();
    await dishes.setPhoto(id, await photo(10));
    const { photoUrl } = await dishes.get(ana, id);

    await dishes.removePhoto(id);

    expect((await dishes.get(ana, id)).photoUrl).toBeNull();
    expect((await load(photoUrl ?? "")).status).toBe(404);
  });

  it("removes nothing, without failing, from a dish that has no photo", async () => {
    const id = await newDish();

    await expect(dishes.removePhoto(id)).resolves.toBeUndefined();
  });

  it("keeps the current photo when the new one is refused", async () => {
    const id = await newDish();
    await dishes.setPhoto(id, await photo(10));
    const before = await dishes.get(ana, id);

    await expect(dishes.setPhoto(id, new TextEncoder().encode("not a photo"))).rejects.toThrow(
      UnsupportedPhotoError,
    );

    expect((await dishes.get(ana, id)).photoUrl).toBe(before.photoUrl);
    expect((await load(before.photoUrl ?? "")).status).toBe(200);
  });

  it("logs a photo the image library couldn't read, with the dish's id", async () => {
    const id = await newDish();
    const jpeg = await sharp({
      create: {
        width: 400,
        height: 300,
        channels: 3,
        background: { r: 0, g: 0, b: 0 },
        noise: { type: "gaussian", mean: 128, sigma: 30 },
      },
    })
      .jpeg()
      .toBuffer();
    // The header reads fine; the image data stops halfway.
    const cut = new Uint8Array(jpeg.subarray(0, Math.floor(jpeg.length / 2)));

    await expect(dishes.setPhoto(id, cut)).rejects.toThrow(UnsupportedPhotoError);

    expect(loggedErrors.find((fields) => fields.dishId === id)?.err).toBeInstanceOf(Error);
  });

  it("refuses a photo for a dish that doesn't exist, or is deleted", async () => {
    const id = await newDish();
    await dishes.delete(id);

    await expect(dishes.setPhoto(id, await photo(10))).rejects.toThrow(DishNotFoundError);
    await expect(dishes.removePhoto(id)).rejects.toThrow(DishNotFoundError);
  });

  it("keeps a Deleted dish's photo, for the past days that show it", async () => {
    const id = await newDish();
    await dishes.setPhoto(id, await photo(10));

    await dishes.delete(id);

    const { photoUrl } = await dishes.get(ana, id, { includeDeleted: true });
    expect((await load(photoUrl ?? "")).status).toBe(200);
  });

  it("saves the new photo even when the old one can't be deleted, and logs the leftover", async () => {
    const failingDelete: ObjectStorage = {
      ...storage,
      delete: () => Promise.reject(new Error("storage is down")),
    };
    const withFailingDelete = createDishes(database.db, {
      timeZone: "America/Sao_Paulo",
      photos: failingDelete,
      log,
    });
    const id = await newDish();
    await withFailingDelete.setPhoto(id, await photo(10));
    const old = await withFailingDelete.get(ana, id);

    await withFailingDelete.setPhoto(id, await photo(250));

    expect((await withFailingDelete.get(ana, id)).photoUrl).not.toBe(old.photoUrl);
    expect(loggedErrors).toContainEqual(expect.objectContaining({ dishId: id }));
  });
});

const ANA: Viewer = { id: "ana", name: "Ana Teste", role: "member" };

/** Calls the procedures as `viewer`, who is a member of What's for dinner unless told otherwise. */
const callerFor = (viewer: Viewer | null, { member = true } = {}) =>
  createCallerFactory(router({ dishes: dishesRouter(dishes) }))({
    viewer,
    isMemberOf: () => Promise.resolve(viewer !== null && member),
    log: silentCallLogger,
  });

const errorOf = async (call: Promise<unknown>) => {
  const error: unknown = await call.catch((caught: unknown) => caught);
  if (!(error instanceof TRPCError)) throw new Error(`expected a TRPCError, got ${String(error)}`);
  return error;
};

/** The form the Edit screen sends: the dish's id and the picked file. */
const photoForm = (dishId: string, photo: Uint8Array | null, type = "image/jpeg") => {
  const form = new FormData();
  form.set("dishId", dishId);
  if (photo) form.set("photo", new File([new Uint8Array(photo)], "photo.jpg", { type }));
  return form;
};

describe("dish photo procedures", () => {
  it("reject a call without a session as UNAUTHORIZED", async () => {
    const id = await newDish();
    const signedOut = callerFor(null);

    expect((await errorOf(signedOut.dishes.setPhoto(photoForm(id, await photo(10))))).code).toBe(
      "UNAUTHORIZED",
    );
    expect((await errorOf(signedOut.dishes.removePhoto({ dishId: id }))).code).toBe("UNAUTHORIZED");
  });

  it("reject a signed-in collaborator who is not a member of What's for dinner as FORBIDDEN", async () => {
    const id = await newDish();
    const outsider = callerFor(ANA, { member: false });

    expect((await errorOf(outsider.dishes.setPhoto(photoForm(id, await photo(10))))).code).toBe(
      "FORBIDDEN",
    );
    expect((await errorOf(outsider.dishes.removePhoto({ dishId: id }))).code).toBe("FORBIDDEN");
  });

  it("save the photo sent in the form, and remove it", async () => {
    const id = await newDish();
    const ana = callerFor(ANA);

    await ana.dishes.setPhoto(photoForm(id, await photo(10)));
    expect((await ana.dishes.get({ id })).photoUrl).not.toBeNull();

    await ana.dishes.removePhoto({ dishId: id });
    expect((await ana.dishes.get({ id })).photoUrl).toBeNull();
  });

  it("reject a photo over 5 MB as BAD_REQUEST with the domain code photo_too_large", async () => {
    const id = await newDish();
    const tooLarge = new Uint8Array(5 * 1024 * 1024 + 1);
    tooLarge.set(await photo(10));

    const error = await errorOf(callerFor(ANA).dishes.setPhoto(photoForm(id, tooLarge)));

    expect(error.code).toBe("BAD_REQUEST");
    expect(error.cause).toMatchObject({ code: "photo_too_large" });
  });

  it("reject a file that isn't a photo, whatever type the browser says, as unsupported_photo", async () => {
    const id = await newDish();
    const text = new TextEncoder().encode("not a photo");

    const error = await errorOf(callerFor(ANA).dishes.setPhoto(photoForm(id, text, "image/jpeg")));

    expect(error.code).toBe("BAD_REQUEST");
    expect(error.cause).toMatchObject({ code: "unsupported_photo" });
  });

  it("reject a form without a photo as BAD_REQUEST", async () => {
    const id = await newDish();

    expect((await errorOf(callerFor(ANA).dishes.setPhoto(photoForm(id, null)))).code).toBe(
      "BAD_REQUEST",
    );
  });
});
