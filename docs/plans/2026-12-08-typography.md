# Site-wide typography

Approved design: a Typography card above PII redaction in System Settings, a font-preview dropdown, a live sample, and explicit Save typography action.

- Persist one site-wide preset: modern (default Manrope), technical (Space Grotesk headings / Inter body), editorial (Lora headings / Source Sans 3 body).
- Add a service-role-only singleton table and authenticated, same-origin settings endpoint. Validate presets and surface read/write failures.
- Load self-hosted fonts through the root layout. Cache the shared setting and invalidate it on save. Keep the site readable with the default if storage is unavailable.
- Add a keyboard-accessible selector with preview rows and draft-only preview until saved. Refresh the layout after saving.
- Apply fonts to public and admin headings, text, navigation, and controls. Preserve monospace for code.
- Apply the migration locally. Test authorization, input validation, persistence, defaults, and failure handling. Run lint, typecheck, tests, build, and browser checks. Open a review PR.
