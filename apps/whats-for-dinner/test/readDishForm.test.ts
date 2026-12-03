import { describe, expect, it } from "vitest";
import { photoErrorFrom, readDishForm } from "../src/dishes/dishForm.ts";

// What Qwik Router makes of the posted form: `ingredients.0.name` becomes an array of objects.
const posted = (fields: {
  name?: string;
  instructions?: string;
  ingredients?: { key: string; id?: string; name: string; quantity: string }[];
}) => ({ name: "", instructions: "", ...fields });

describe("readDishForm", () => {
  it("reads a dish, trimming text and keeping the ingredients in order", () => {
    const result = readDishForm(
      posted({
        name: "  Lasanha de berinjela ",
        instructions: " Grelhe a berinjela. ",
        ingredients: [
          { key: "new-1", name: " Berinjela ", quantity: " 2 un " },
          { key: "new-2", name: "Ricota", quantity: "" },
        ],
      }),
    );

    expect(result.ok && result.input).toEqual({
      name: "Lasanha de berinjela",
      instructions: "Grelhe a berinjela.",
      ingredients: [
        { name: "Berinjela", quantity: "2 un" },
        { name: "Ricota", quantity: null },
      ],
    });
  });

  it("sends back the id of an ingredient the dish already has (ADR 0007)", () => {
    const id = "6f1c2c56-1a0b-4c8e-9a43-0d4b6a3f9e11";

    const result = readDishForm(
      posted({ name: "Moqueca", ingredients: [{ key: id, id, name: "Peixe", quantity: "1 kg" }] }),
    );

    expect(result.ok && result.input.ingredients).toEqual([
      { id, name: "Peixe", quantity: "1 kg" },
    ]);
  });

  it("leaves out ingredient rows left blank", () => {
    const result = readDishForm(
      posted({
        name: "Moqueca",
        ingredients: [
          { key: "new-1", name: "Peixe", quantity: "" },
          { key: "new-2", name: "  ", quantity: " " },
        ],
      }),
    );

    expect(result.ok && result.input.ingredients).toEqual([{ name: "Peixe", quantity: null }]);
  });

  it("reads a dish with no ingredient rows at all", () => {
    const result = readDishForm({ name: "Ovo frito", instructions: "" });

    expect(result.ok && result.input).toEqual({
      name: "Ovo frito",
      instructions: "",
      ingredients: [],
    });
  });

  it("asks for the dish's name, and keeps what was typed", () => {
    const ingredients = [{ key: "new-1", name: "Peixe", quantity: "1 kg" }];

    const result = readDishForm(posted({ name: "   ", instructions: "Cozinhe.", ingredients }));

    expect(result).toEqual({
      ok: false,
      values: {
        name: "   ",
        instructions: "Cozinhe.",
        ingredients: [{ key: "new-1", id: null, name: "Peixe", quantity: "1 kg" }],
      },
      errors: { name: "required", ingredients: {} },
    });
  });

  it("asks for the name of an ingredient that has only a quantity, by its row", () => {
    const result = readDishForm(
      posted({
        name: "Moqueca",
        ingredients: [
          { key: "new-1", name: "Peixe", quantity: "" },
          { key: "new-2", name: " ", quantity: "2 colheres" },
        ],
      }),
    );

    expect(!result.ok && result.errors).toEqual({ ingredients: { "new-2": { name: "required" } } });
  });

  it("refuses text longer than the API accepts", () => {
    const result = readDishForm(
      posted({
        name: "a".repeat(121),
        instructions: "a".repeat(10_001),
        ingredients: [{ key: "new-1", name: "b".repeat(121), quantity: "c".repeat(61) }],
      }),
    );

    expect(!result.ok && result.errors).toEqual({
      name: "tooLong",
      instructions: "tooLong",
      ingredients: { "new-1": { name: "tooLong", quantity: "tooLong" } },
    });
  });

  it("accepts text exactly as long as the API allows", () => {
    const result = readDishForm(
      posted({
        name: "a".repeat(120),
        instructions: "a".repeat(10_000),
        ingredients: [{ key: "new-1", name: "b".repeat(120), quantity: "c".repeat(60) }],
      }),
    );

    expect(result.ok).toBe(true);
  });

  it("treats a missing or malformed field as empty, as a hand-made request could send", () => {
    const result = readDishForm({ name: ["x"], ingredients: [null, { name: 3 }, "x"] });

    expect(result).toEqual({
      ok: false,
      values: { name: "", instructions: "", ingredients: [] },
      errors: { name: "required", ingredients: {} },
    });
  });
});

describe("photoErrorFrom (the Edit screen's ?photo=)", () => {
  it.each(["tooLarge", "unsupported", "failed"])("reads %s", (value) => {
    expect(photoErrorFrom(value)).toBe(value);
  });

  it.each([null, "", "<script>", "TOOLARGE"])("ignores anything else, such as %j", (value) => {
    expect(photoErrorFrom(value)).toBeNull();
  });
});
