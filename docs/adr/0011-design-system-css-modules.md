# 0011. Design system components use CSS Modules

- Status: accepted
- Date: 2026-12-01
- Amends: ADR 0001, decision 2

## Context

ADR 0001 (decision 2) put every component style in one global stylesheet, `styles.css`, with `wfd-` BEM classes (`wfd-button--primary`, `wfd-field__label`). Playbook ADR 0016 now asks for camelCase class names (`.dishCard`, read as `styles.dishCard`), which assumes CSS Modules. A component's stylesheet takes the component's name (`DishCard.module.css`).

In one global stylesheet, camelCase names would still need a prefix to avoid collisions (`.wfdButtonPrimary`), and nothing would tie a class to the component that owns it.

## Decision

1. **Each component imports its own CSS Module**, named after it: `Button.tsx` imports `Button.module.css`. Classes are camelCase and short, because the module scopes them: `.button`, `.primary`, `.label`. A modifier is its own class, looked up by the prop's value (`styles[variant]`).
2. **`styles.css` stays global** and holds only what is not a component's: the self-hosted fonts, the tokens (`tokens.css`) and base element rules (box sizing, `body`, the focus ring, reduced motion). Apps still import it once.
3. **Token names do not change.** The `--wfd-*` and `--sl-*` custom properties are the approved design tokens, not class names.
4. **A component that styles another's element** selects the element, not its class: Alert styles the icon as `.alert svg`, not `.wfd-icon`. OfflineNotice, which looks like a warning Alert, imports `Alert.module.css`.
5. **Links that look like a button or a chip** use `buttonClass(variant)` or `chipClass()`, exported next to `Button` and `Chip`, instead of writing the classes by hand. Scoped classes cannot be written by hand.
6. **Tests find elements by role and text where they can.** A component's own tests may import its module when they check styling hooks (a variant's class) or need a part with no role (`` `.${styles.title}` ``), so they keep working whatever name the build gives the class.

## Consequences

- Class names in the HTML are generated (`_button_a1b2c3`), so they are not a stable hook outside the component: apps and end-to-end scripts use roles, text or the exported helpers.
- The approach still needs no build step in the package: the consuming app's Vite build compiles the modules, as ADR 0001 decision 1 already requires.
- A mistyped class (`styles.primray`) is `undefined` at runtime rather than a type error, because Vite types a CSS Module as `{ [key: string]: string }`. The component tests catch missing styling hooks.
- The app's own components follow the same rule: `DishCard.module.css` and `DishesView.module.css`. Page layout primitives (`.stack`, `.row`) and the app shell stay in the app's `global.css`.
