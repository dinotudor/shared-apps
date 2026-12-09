import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../src/server/api.ts";
import { deleteDish, loadDishForm, saveDish } from "../src/server/dishForm.ts";

const DISH_ID = "0b5e4f8e-7c1a-4f0e-9d3b-2f6a1c8e5d42";
const PEIXE_ID = "6f1c2c56-1a0b-4c8e-9a43-0d4b6a3f9e11";

type Procedures = {
  get?: (input: unknown) => Promise<unknown>;
  create?: (input: unknown) => Promise<unknown>;
  update?: (input: unknown) => Promise<unknown>;
  delete?: (input: unknown) => Promise<unknown>;
  setPhoto?: (input: unknown) => Promise<unknown>;
  removePhoto?: (input: unknown) => Promise<unknown>;
};

const unused = () => Promise.reject(new Error("not called in this test"));

// A mocked tRPC client with only the procedures the dish form uses.
const clientWith = (procedures: Procedures) =>
  ({
    dishes: {
      get: { query: procedures.get ?? unused },
      create: { mutate: procedures.create ?? unused },
      update: { mutate: procedures.update ?? unused },
      delete: { mutate: procedures.delete ?? unused },
      setPhoto: { mutate: procedures.setPhoto ?? unused },
      removePhoto: { mutate: procedures.removePhoto ?? unused },
    },
  }) as unknown as Pick<ApiClient, "dishes">;

// The shape of a tRPC client error carrying a domain code (packages/api-core trpc.ts).
const apiError = (code: string, domainCode: string | null) =>
  Object.assign(new Error(code), { data: { code, domainCode } });

const notFound = () => apiError("NOT_FOUND", "dish_not_found");

const moqueca = {
  name: "Moqueca",
  instructions: "Cozinhe o peixe no leite de coco.",
  ingredients: [
    { key: PEIXE_ID, id: PEIXE_ID, name: "Peixe", quantity: "1 kg" },
    { key: "new-1", name: "Leite de coco", quantity: "" },
  ],
};

describe("saveDish: creating a dish", () => {
  it("creates the dish and goes to the dishes, newest first", async () => {
    const create = vi.fn(() => Promise.resolve({ id: DISH_ID }));

    const outcome = await saveDish(
      clientWith({ create }),
      null,
      { ...moqueca, ingredients: [{ key: "new-1", name: "Peixe", quantity: "1 kg" }] },
      vi.fn(),
    );

    expect(create).toHaveBeenCalledExactlyOnceWith({
      name: "Moqueca",
      instructions: "Cozinhe o peixe no leite de coco.",
      ingredients: [{ name: "Peixe", quantity: "1 kg" }],
    });
    expect(outcome).toEqual({ ok: true, redirectTo: "/dishes/?sort=recent" });
  });

  it("asks the API nothing when the form is invalid, and returns the errors", async () => {
    const create = vi.fn(() => Promise.resolve({ id: DISH_ID }));

    const outcome = await saveDish(clientWith({ create }), null, { name: "" }, vi.fn());

    expect(create).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      ok: false,
      values: { name: "", instructions: "", ingredients: [] },
      errors: { name: "required", ingredients: {} },
      failure: null,
    });
  });

  it("keeps what was typed and reports the error when the API fails", async () => {
    const error = new Error("connection refused");
    const report = vi.fn();

    const outcome = await saveDish(
      clientWith({ create: () => Promise.reject(error) }),
      null,
      moqueca,
      report,
    );

    expect(report).toHaveBeenCalledExactlyOnceWith(error);
    expect(outcome).toEqual({
      ok: false,
      values: {
        ...moqueca,
        ingredients: [
          { key: PEIXE_ID, id: PEIXE_ID, name: "Peixe", quantity: "1 kg" },
          { key: "new-1", id: null, name: "Leite de coco", quantity: "" },
        ],
      },
      errors: { ingredients: {} },
      failure: "unexpected",
    });
  });
});

describe("saveDish: editing a dish", () => {
  it("updates the dish, keeping its ingredients' ids, and goes to the dish's page", async () => {
    const update = vi.fn(() => Promise.resolve());

    const outcome = await saveDish(clientWith({ update }), DISH_ID, moqueca, vi.fn());

    expect(update).toHaveBeenCalledExactlyOnceWith({
      id: DISH_ID,
      name: "Moqueca",
      instructions: "Cozinhe o peixe no leite de coco.",
      ingredients: [
        { id: PEIXE_ID, name: "Peixe", quantity: "1 kg" },
        { name: "Leite de coco", quantity: null },
      ],
    });
    expect(outcome).toEqual({ ok: true, redirectTo: `/dishes/${DISH_ID}/` });
  });

  it("says the dish no longer exists when someone deleted it meanwhile", async () => {
    const report = vi.fn();

    const outcome = await saveDish(
      clientWith({ update: () => Promise.reject(notFound()) }),
      DISH_ID,
      moqueca,
      report,
    );

    expect(outcome).toMatchObject({ ok: false, failure: "notFound" });
    // Expected, so not logged as a failure.
    expect(report).not.toHaveBeenCalled();
  });
});

/** A file as the photo input posts it. A browser posts an empty one when none was picked. */
const photoFile = (bytes: number, name = "photo.jpg") =>
  new File([new Uint8Array(bytes)], name, {
    type: bytes ? "image/jpeg" : "application/octet-stream",
  });

/** What `setPhoto` was sent: the form's dish id and file. */
const sentPhoto = (setPhoto: ReturnType<typeof vi.fn>) => {
  const [form] = setPhoto.mock.calls[0] as [FormData];
  return { dishId: form.get("dishId"), photo: form.get("photo") };
};

const MB = 1024 * 1024;

describe("saveDish: the dish's photo", () => {
  it("sends the picked photo for the new dish, once it is created", async () => {
    const photo = photoFile(1000);
    const setPhoto = vi.fn(() => Promise.resolve());

    const outcome = await saveDish(
      clientWith({ create: () => Promise.resolve({ id: DISH_ID }), setPhoto }),
      null,
      { ...moqueca, photo },
      vi.fn(),
    );

    expect(sentPhoto(setPhoto)).toEqual({ dishId: DISH_ID, photo });
    expect(outcome).toEqual({ ok: true, redirectTo: "/dishes/?sort=recent" });
  });

  it("sends the picked photo for an edited dish", async () => {
    const setPhoto = vi.fn(() => Promise.resolve());

    await saveDish(
      clientWith({ update: () => Promise.resolve(), setPhoto }),
      DISH_ID,
      { ...moqueca, photo: photoFile(1000) },
      vi.fn(),
    );

    expect(sentPhoto(setPhoto)).toMatchObject({ dishId: DISH_ID });
  });

  it("leaves the photo alone when none was picked", async () => {
    const outcome = await saveDish(
      clientWith({ update: () => Promise.resolve() }),
      DISH_ID,
      { ...moqueca, photo: photoFile(0, "") },
      vi.fn(),
    );

    expect(outcome).toEqual({ ok: true, redirectTo: `/dishes/${DISH_ID}/` });
  });

  it("removes the photo when Remove photo is ticked", async () => {
    const removePhoto = vi.fn(() => Promise.resolve());

    await saveDish(
      clientWith({ update: () => Promise.resolve(), removePhoto }),
      DISH_ID,
      { ...moqueca, removePhoto: "on" },
      vi.fn(),
    );

    expect(removePhoto).toHaveBeenCalledExactlyOnceWith({ dishId: DISH_ID });
  });

  it("refuses a photo over 5 MB before saving anything, keeping what was typed", async () => {
    const create = vi.fn(() => Promise.resolve({ id: DISH_ID }));

    const outcome = await saveDish(
      clientWith({ create }),
      null,
      { ...moqueca, photo: photoFile(5 * MB + 1) },
      vi.fn(),
    );

    expect(create).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      ok: false,
      values: { name: "Moqueca" },
      errors: { photo: "tooLarge" },
      failure: null,
    });
  });

  it("accepts a photo of exactly 5 MB", async () => {
    const setPhoto = vi.fn(() => Promise.resolve());

    const outcome = await saveDish(
      clientWith({ update: () => Promise.resolve(), setPhoto }),
      DISH_ID,
      { ...moqueca, photo: photoFile(5 * MB) },
      vi.fn(),
    );

    expect(setPhoto).toHaveBeenCalledOnce();
    expect(outcome).toMatchObject({ ok: true });
  });

  it.each([
    ["unsupported_photo", "unsupported"],
    ["photo_too_large", "tooLarge"],
  ])(
    "keeps the saved dish and goes to its Edit screen to say why the photo wasn't saved (%s)",
    async (domainCode, reason) => {
      const report = vi.fn();

      const outcome = await saveDish(
        clientWith({
          create: () => Promise.resolve({ id: DISH_ID }),
          setPhoto: () => Promise.reject(apiError("BAD_REQUEST", domainCode)),
        }),
        null,
        { ...moqueca, photo: photoFile(1000) },
        report,
      );

      // The new dish exists now: going back to New dish would create it twice.
      expect(outcome).toEqual({ ok: true, redirectTo: `/dishes/${DISH_ID}/edit/?photo=${reason}` });
      expect(report).not.toHaveBeenCalled();
    },
  );

  it("reports a photo the API failed to save, and says so on the Edit screen", async () => {
    const error = new Error("connection refused");
    const report = vi.fn();

    const outcome = await saveDish(
      clientWith({ update: () => Promise.resolve(), setPhoto: () => Promise.reject(error) }),
      DISH_ID,
      { ...moqueca, photo: photoFile(1000) },
      report,
    );

    expect(report).toHaveBeenCalledExactlyOnceWith(error);
    expect(outcome).toEqual({ ok: true, redirectTo: `/dishes/${DISH_ID}/edit/?photo=failed` });
  });
});

describe("deleteDish", () => {
  it("deletes the dish and goes to the dishes", async () => {
    const remove = vi.fn(() => Promise.resolve());

    const outcome = await deleteDish(clientWith({ delete: remove }), DISH_ID, vi.fn());

    expect(remove).toHaveBeenCalledExactlyOnceWith({ id: DISH_ID });
    expect(outcome).toEqual({ ok: true, redirectTo: "/dishes/" });
  });

  it("counts a dish someone already deleted as deleted", async () => {
    const outcome = await deleteDish(
      clientWith({ delete: () => Promise.reject(notFound()) }),
      DISH_ID,
      vi.fn(),
    );

    expect(outcome).toEqual({ ok: true, redirectTo: "/dishes/" });
  });

  it("reports any other failure and stays on the page", async () => {
    const error = new Error("connection refused");
    const report = vi.fn();

    const outcome = await deleteDish(
      clientWith({ delete: () => Promise.reject(error) }),
      DISH_ID,
      report,
    );

    expect(report).toHaveBeenCalledExactlyOnceWith(error);
    expect(outcome).toEqual({ ok: false });
  });
});

describe("loadDishForm (edit page loader)", () => {
  it("fills the form with the dish, its ingredients in order and their ids", async () => {
    const get = vi.fn(() =>
      Promise.resolve({
        id: DISH_ID,
        name: "Moqueca",
        instructions: "Cozinhe.",
        photoUrl: "https://storage.example.com/dishes/a/full.webp?X-Amz-Signature=abc",
        ingredients: [
          { id: PEIXE_ID, name: "Peixe", quantity: "1 kg" },
          { id: "c3d1", name: "Coentro", quantity: null },
        ],
      }),
    );

    const page = await loadDishForm(clientWith({ get }), DISH_ID, vi.fn());

    expect(get).toHaveBeenCalledExactlyOnceWith({ id: DISH_ID });
    expect(page).toEqual({
      ok: true,
      dish: {
        id: DISH_ID,
        name: "Moqueca",
        photoUrl: "https://storage.example.com/dishes/a/full.webp?X-Amz-Signature=abc",
        values: {
          name: "Moqueca",
          instructions: "Cozinhe.",
          ingredients: [
            { key: PEIXE_ID, id: PEIXE_ID, name: "Peixe", quantity: "1 kg" },
            { key: "c3d1", id: "c3d1", name: "Coentro", quantity: "" },
          ],
        },
      },
    });
  });

  it("says the dish wasn't found for a deleted dish or an id that isn't one", async () => {
    const report = vi.fn();

    const deleted = await loadDishForm(
      clientWith({ get: () => Promise.reject(notFound()) }),
      DISH_ID,
      report,
    );
    const malformed = await loadDishForm(
      clientWith({ get: () => Promise.reject(apiError("BAD_REQUEST", null)) }),
      "not-an-id",
      report,
    );

    expect(deleted).toEqual({ ok: false, reason: "notFound" });
    expect(malformed).toEqual({ ok: false, reason: "notFound" });
    expect(report).not.toHaveBeenCalled();
  });

  it("reports any other failure", async () => {
    const error = new Error("connection refused");
    const report = vi.fn();

    const page = await loadDishForm(
      clientWith({ get: () => Promise.reject(error) }),
      DISH_ID,
      report,
    );

    expect(report).toHaveBeenCalledExactlyOnceWith(error);
    expect(page).toEqual({ ok: false, reason: "unexpected" });
  });
});
