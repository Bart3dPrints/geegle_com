# Geegle development guidelines

These rules are part of the repository, not suggestions. They apply to every
future change.

## Every user-facing feature registers a tutorial

A feature is user-facing when a visitor can see or operate it in the interface.
Every such feature must have at least one entry in the **tutorial registry**
(`src/tutorials/registry.ts`) and its feature id must be listed in
`USER_FACING_FEATURES`.

1. Add the feature id to `USER_FACING_FEATURES`.
2. Add a step with:
   - a stable `id` that is never renamed or reused;
   - the stable `feature` id;
   - the `section` it belongs to;
   - the `featureVersion` it shipped in;
   - a concise `title` and `instruction`;
   - a `target` equal to a real `data-tutorial` attribute value;
   - the `navigate` destination needed to show that target;
   - any `requires.signedIn` requirement;
   - a `fallback` (`skip` or `center`).
3. Put `data-tutorial="<target>"` on the real element. Never use Tailwind
   classes, DOM paths or positions as selectors: they change without notice.
4. If the feature is still being built, register the step with
   `status: 'pending'`. Pending steps are listed in the registry but are never
   presented, so users never see a spotlight aimed at a missing element.
5. When the feature ships, flip the step to `status: 'available'`, verify the
   target in a real browser, and add the step to the release's new-feature
   section when it is genuinely new.

## Tutorial behaviour is fixed

- Skip is bottom-left, slightly smaller than body text, gray and underlined.
- Back and Next / Finish are together bottom-right.
- First step: Skip + Next. Middle: Skip + Back + Next. Last: Skip + Back + Finish.
- Skip dismisses the whole active tutorial immediately.
- Finish records completion per feature and version.
- The highlighted element is never blurred or covered; the instruction card
  repositions to stay beside it and inside the viewport.

`src/tutorials/logic.ts` owns these rules so both the engine and the automated
tests use the same implementation.

## Release information is centralized

The release number, name, new features and newly added catalogue entries live in
`src/release/release.ts`. Never hardcode a release number in a component. The
release announcement is shown once per release; acknowledging it stores the
version for the current identity. Never list a game that is not in the catalogue
data.

## Validation

```bash
bun test tests/tutorial-registry.test.mjs
```

The test fails when:

- a declared user-facing feature has no tutorial registration;
- an available step's target does not exist as `data-tutorial` in the source;
- a pending step leaks into a run;
- the navigation arrangement changes;
- completion stops being tracked per feature and version;
- the release version and `package.json` disagree;
- a "newly added" entry does not exist in the source data.
