# MIN-60 JD Markdown rendering — plan

**Goal:** JD (and MIN-50 section / question help text, same component) renders Markdown safely; settings page JD gets a preview toggle + syntax hint.

**Not doing:** rich-text editor, image support, raw HTML, mail templates.

**Approach:** `react-markdown` + `remark-gfm` (strikethrough, nested/ordered lists) + `remark-breaks` (single newline = line break, keeps MIN-50 behaviour).
React nodes only — raw HTML is never turned into DOM, so no DOMPurify needed. `<RichText text className />` props unchanged.

## Tasks
1. Seed: demo「第八屆曼陀號計畫－助理招募（demo）」JD → Markdown version (headings, nested list, ordered list, bold/italic/strike, hr, quote, links, emoji). Capture *before* screenshot with old renderer.
2. `shared/richText.ts`: `normalizeMarkdown()` (legacy `・` bullets → `- `; blank line before `---` so it never turns the previous line into a setext heading) and `safeHref()` (only http/https/mailto). Unit tests first.
3. `RichText.tsx`: react-markdown with allowed-element list, headings shifted one level (page owns h1), links `target=_blank rel="noopener noreferrer"`, unsafe links rendered as plain text. Tests via `renderToStaticMarkup`: each syntax, XSS cases (`<script>`, `<img onerror>`, `javascript:` / `data:` / `vbscript:` links, entity-encoded schemes), legacy format.
4. Styles for headings / ol / blockquote / nested lists inside `.rich`.
5. `BasicInfo.tsx`: 編輯 / 預覽 toggle + one-line syntax hint.
6. E2E: public page renders Markdown + settings preview; update form-field-types spec for new seed JD. Screenshots after.
7. typecheck / test / e2e / build.
