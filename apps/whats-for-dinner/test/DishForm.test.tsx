import { createDOM } from "@qwik.dev/core/testing";
import { describe, expect, it } from "vitest";
import { DishForm } from "../src/components/DishForm.tsx";
import type { DishFormProps } from "../src/components/DishForm.tsx";
import type { DishFormValues } from "../src/dishes/dishForm.ts";

const DISH_ID = "0b5e4f8e-7c1a-4f0e-9d3b-2f6a1c8e5d42";

const EMPTY: DishFormValues = { name: "", instructions: "", ingredients: [] };

const moqueca: DishFormValues = {
  name: "Moqueca",
  instructions: "Cozinhe o peixe no leite de coco.",
  ingredients: [
    { key: "i1", id: "i1", name: "Peixe", quantity: "1 kg" },
    { key: "i2", id: "i2", name: "Leite de coco", quantity: "400 ml" },
    { key: "i3", id: "i3", name: "Coentro", quantity: "" },
  ],
};

const SAVE = { path: "?qaction=save" };
const REMOVE = { path: "?qaction=delete" };

const renderForm = async (props: Partial<DishFormProps> = {}) => {
  const dom = await createDOM();
  await dom.render(<DishForm values={EMPTY} save={SAVE} {...props} />);
  return { screen: dom.screen, userEvent: dom.userEvent };
};

const renderEdit = (props: Partial<DishFormProps> = {}) =>
  renderForm({ dish: { id: DISH_ID, name: "Moqueca" }, values: moqueca, remove: REMOVE, ...props });

const text = (element: Element | null | undefined) =>
  element?.textContent.replace(/\s+/g, " ").trim();

const saveForm = (screen: HTMLElement) =>
  screen.querySelector<HTMLFormElement>(`form[action="${SAVE.path}"]`);

const byLabel = (screen: HTMLElement, label: string) =>
  screen.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

/** The ingredient rows as [name, quantity], read from what the form would post. */
const rows = (screen: HTMLElement) =>
  Array.from(screen.querySelectorAll("fieldset li")).map((row, index) => [
    row.querySelector(`input[name="ingredients.${String(index)}.name"]`)?.getAttribute("value"),
    row.querySelector(`input[name="ingredients.${String(index)}.quantity"]`)?.getAttribute("value"),
  ]);

describe("DishForm: new dish", () => {
  it("has the New dish heading, a way back to Dishes and no Delete", async () => {
    const { screen } = await renderForm();

    expect(text(screen.querySelector("h1"))).toBe("New dish");
    expect(text(screen.querySelector('a[href="/dishes/"]'))).toBe("Back");
    expect(text(screen)).not.toContain("Delete dish");
  });

  it("posts the name, ingredients and instructions to the save action", async () => {
    const { screen } = await renderForm();

    const form = saveForm(screen);
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.querySelector('input[name="name"]')).toBeTruthy();
    expect(form?.querySelector('textarea[name="instructions"]')).toBeTruthy();
    const nameId = form?.querySelector('input[name="name"]')?.getAttribute("id") ?? "";
    expect(text(form?.querySelector(`label[for="${nameId}"]`))).toBe("Name");
    expect(text(form?.querySelector("fieldset legend"))).toBe("Ingredients");
    expect(text(form?.querySelector('button[type="submit"]'))).toBe("Save dish");
  });

  it("starts with one empty ingredient row", async () => {
    const { screen } = await renderForm();

    expect(rows(screen)).toEqual([["", ""]]);
    expect(byLabel(screen, "Remove ingredient 1")).toBeTruthy();
  });

  it("posts the picked photo with the form, as a file upload", async () => {
    const { screen } = await renderForm();

    const picker = screen.querySelector<HTMLInputElement>('input[type="file"]');
    expect(picker?.getAttribute("name")).toBe("photo");
    // image/*, not a list of types: iPhones then send a JPEG instead of HEIC.
    expect(picker?.getAttribute("accept")).toBe("image/*");
    expect(picker?.closest("form")).toBe(saveForm(screen));
    // Without it, a form posted without JavaScript sends the file's name, not the file.
    expect(saveForm(screen)?.getAttribute("enctype")).toBe("multipart/form-data");
    expect(text(picker?.closest("label"))).toContain("Add photo");
  });

  it("says which photos it takes", async () => {
    const { screen } = await renderForm();

    expect(text(screen)).toContain("JPEG, PNG, WebP or HEIC, up to 5 MB.");
  });

  it.each([
    ["tooLarge", "This photo is over 5 MB. Choose a smaller one."],
    [
      "unsupported",
      "This file isn't a photo the app can read. Use a JPEG, PNG, WebP or HEIC photo.",
    ],
  ] as const)("says why a %s photo wasn't taken, next to the picker", async (photo, message) => {
    const { screen } = await renderForm({ errors: { ingredients: {}, photo } });

    const picker = screen.querySelector<HTMLInputElement>('input[type="file"]');
    const described = screen.querySelector(
      `#${picker?.getAttribute("aria-describedby") ?? "none"}`,
    );
    expect(text(described)).toContain(message);
    expect(text(screen.querySelector('[role="alert"]'))).toBe("Check the fields marked below.");
  });
});

describe("DishForm: ingredient rows", () => {
  it("shows the dish's ingredients in order, with their ids for the save", async () => {
    const { screen } = await renderEdit();

    expect(rows(screen)).toEqual([
      ["Peixe", "1 kg"],
      ["Leite de coco", "400 ml"],
      ["Coentro", ""],
    ]);
    expect(
      screen.querySelector('input[type="hidden"][name="ingredients.1.id"]')?.getAttribute("value"),
    ).toBe("i2");
  });

  it("adds an empty row at the end", async () => {
    const { screen, userEvent } = await renderEdit();

    await userEvent(screen.querySelector("fieldset > button"), "click");

    expect(rows(screen)).toEqual([
      ["Peixe", "1 kg"],
      ["Leite de coco", "400 ml"],
      ["Coentro", ""],
      ["", ""],
    ]);
    // A new ingredient has no id: the API creates one.
    expect(screen.querySelector('input[name="ingredients.3.id"]')).toBeFalsy();
  });

  it("removes a row, and the rows after it move up", async () => {
    const { screen, userEvent } = await renderEdit();

    await userEvent(byLabel(screen, "Remove ingredient 1"), "click");

    expect(rows(screen)).toEqual([
      ["Leite de coco", "400 ml"],
      ["Coentro", ""],
    ]);
  });

  it("keeps one empty row when the last one is removed", async () => {
    const { screen, userEvent } = await renderForm({
      values: { ...EMPTY, ingredients: [{ key: "i1", id: "i1", name: "Ovo", quantity: "2" }] },
    });

    await userEvent(byLabel(screen, "Remove ingredient 1"), "click");

    expect(rows(screen)).toEqual([["", ""]]);
  });

  it("moves a row up and down", async () => {
    const { screen, userEvent } = await renderEdit();

    await userEvent(byLabel(screen, "Move ingredient 3 up"), "click");
    expect(rows(screen).map(([name]) => name)).toEqual(["Peixe", "Coentro", "Leite de coco"]);

    await userEvent(byLabel(screen, "Move ingredient 1 down"), "click");
    expect(rows(screen).map(([name]) => name)).toEqual(["Coentro", "Peixe", "Leite de coco"]);
  });

  it("can't move the first row up or the last row down", async () => {
    const { screen } = await renderEdit();

    expect(byLabel(screen, "Move ingredient 1 up")?.disabled).toBe(true);
    expect(byLabel(screen, "Move ingredient 3 down")?.disabled).toBe(true);
    expect(byLabel(screen, "Move ingredient 2 up")?.disabled).toBe(false);
  });
});

describe("DishForm: validation messages", () => {
  it("says what to fix next to each field, and sums it up above the form", async () => {
    const { screen } = await renderForm({
      values: {
        name: "",
        instructions: "",
        ingredients: [{ key: "new-1", id: null, name: "", quantity: "2 colheres" }],
      },
      errors: { name: "required", ingredients: { "new-1": { name: "required" } } },
    });

    expect(text(screen.querySelector("[role=alert]"))).toContain("Check the fields marked below.");
    expect(text(screen)).toContain("Give the dish a name to save it.");
    expect(text(screen)).toContain("Give this ingredient a name, or clear its quantity.");
    const invalid = Array.from(screen.querySelectorAll('[aria-invalid="true"]'));
    expect(invalid.map((field) => field.getAttribute("name"))).toEqual([
      "name",
      "ingredients.0.name",
    ]);
  });

  it("names the limit for text that is too long", async () => {
    const { screen } = await renderForm({
      errors: { instructions: "tooLong", ingredients: {} },
    });

    expect(text(screen)).toContain("Use at most 10000 characters.");
  });

  it("says when saving failed, without humour", async () => {
    const { screen } = await renderEdit({ failure: "unexpected" });

    expect(text(screen.querySelector("[role=alert]"))).toContain("Couldn't save the dish");
  });

  it("says when the dish was deleted while being edited", async () => {
    const { screen } = await renderEdit({ failure: "notFound" });

    expect(text(screen.querySelector("[role=alert]"))).toContain("This dish no longer exists");
  });
});

describe("DishForm: editing and deleting", () => {
  it("has the Edit dish heading and goes back to the dish", async () => {
    const { screen } = await renderEdit();

    expect(text(screen.querySelector("h1"))).toBe("Edit dish");
    expect(text(screen.querySelector(`a[href="/dishes/${DISH_ID}/"]`))).toBe("Back");
  });

  it("offers to change the photo only when the dish has one", async () => {
    const without = await renderEdit();
    const withPhoto = await renderEdit({ photoUrl: "/photos/moqueca.jpg" });

    const pickerLabel = (screen: HTMLElement) =>
      text(screen.querySelector('[type="file"]')?.closest("label"));
    expect(pickerLabel(without.screen)).toBe("Add photo");
    expect(pickerLabel(withPhoto.screen)).toBe("Change photo");
    expect(withPhoto.screen.querySelector("label img")?.getAttribute("src")).toBe(
      "/photos/moqueca.jpg",
    );
  });

  // Chrome can't draw HEIC: a picked iPhone photo would show as a broken image.
  it("says when the browser can't draw the photo's preview, instead of a broken image", async () => {
    const { screen, userEvent } = await renderEdit({ photoUrl: "/photos/moqueca.heic" });

    await userEvent(screen.querySelector("label img"), "error");

    expect(screen.querySelector("label img")).toBeFalsy();
    expect(text(screen)).toContain(
      "This browser can't preview this photo. It's still saved with the dish.",
    );
  });

  it("offers Remove photo, posted with the form, only when the dish has a photo", async () => {
    const without = await renderEdit();
    const withPhoto = await renderEdit({ photoUrl: "/photos/moqueca.jpg" });

    const removeBox = (screen: HTMLElement) =>
      screen.querySelector<HTMLInputElement>('input[type="checkbox"][name="removePhoto"]');
    expect(removeBox(without.screen)).toBeFalsy();
    expect(removeBox(withPhoto.screen)?.closest("form")).toBe(saveForm(withPhoto.screen));
    expect(text(removeBox(withPhoto.screen)?.closest("label"))).toBe("Remove photo");
  });

  it("says the dish was saved but its photo wasn't, and why", async () => {
    const { screen } = await renderEdit({ photoNotSaved: "unsupported" });

    const alert = text(screen.querySelector('[role="alert"]'));
    expect(alert).toContain("The dish was saved, but not its photo");
    expect(alert).toContain("This file isn't a photo the app can read.");
  });

  it("asks before deleting, and says what deleting does", async () => {
    const { screen, userEvent } = await renderEdit();

    const deleteButton = Array.from(screen.querySelectorAll("button")).find(
      (button) => text(button) === "Delete dish",
    );
    await userEvent(deleteButton as HTMLElement, "click");

    const dialog = screen.querySelector("dialog");
    expect(text(dialog?.querySelector("h2"))).toBe("Delete Moqueca?");
    // A soft delete (brief 3.1): the dish and its scores are hidden, not erased.
    expect(text(dialog)).toContain(
      "It leaves the dish list and planning. Past days still show it, and its scores are kept. This can't be undone.",
    );
    const form = dialog?.querySelector(`form[action="${REMOVE.path}"]`);
    expect(form?.getAttribute("method")).toBe("post");
    expect(text(form?.querySelector('button[type="submit"]'))).toBe("Delete");
    expect(text(form?.querySelector('button[type="button"]'))).toBe("Cancel");
  });

  it("names the dish as saved in the confirmation, not as being typed", async () => {
    const { screen } = await renderEdit({ values: { ...moqueca, name: "Moqueca baiana" } });

    expect(text(screen.querySelector("dialog h2"))).toBe("Delete Moqueca?");
  });

  it("says when deleting failed", async () => {
    const { screen } = await renderEdit({ deleteFailed: true });

    expect(text(screen.querySelector("[role=alert]"))).toContain("Couldn't delete the dish");
  });
});
