# Glossary

- **Entry**: one item of a collection, stored as one object in the bucket, like `posts/hello`. Its **ID** is its file name and doubles as a route param.
- **Single**: a collection of exactly one entry, named after the collection, like `site`.
- **Field**: a value of an entry, declared with a builder like `text()`. A **localized** field holds a value per locale.
- **Template pass**: the second build, in which the getters return placeholders, so that each route pattern builds one HTML file with sentinels and markers where the content goes: its **template**.
- **Placeholder**: the stand-in entry the template pass hands out per collection, whose fields read as sentinels.
- **Sentinel**: a string like `{{gratis:route:title}}` that stands for a value in a template, in text, an attribute or an island's props.
- **Marker**: a comment pair like `<!--gratis:each …--> … <!--/gratis:each-->` around what `Each` repeats or `If` keeps, or a single comment where a Markdown field's HTML goes.
- **Scope**: whose field a sentinel reads: `entry:<key>` for a named entry, `route` for the page's own, `item`, `item1`… for the items of the enclosing `Each`es, `page` for the locale.
- **Renderer**: the pure function from a template and the content to a page's HTML and what it read.
- **Dependencies** (deps): what a page read while rendering, in `routes.json`: the entries, and the collections with the fields their queries used.
- **Fan-out**: the pages a change re-renders, from those dependencies.
- **Plan**: what a save or a deploy's catch-up writes: the entry files, the pages, the index.
- **Pending**: the pages a save listed in `routes.json` before rendering them, so an interrupted save can be finished.
- **Catch-up**: a deploy's re-render of the pages whose content an editor saved while the build ran.
- **Editor-owned**: what deploys never overwrite: content, uploads and logins.
- **Login blob**: an editor's AWS key, encrypted with their password, at `/_gratis/auth/<username>.json`.
- **Local bucket**: `.gratis/bucket/`, the folder the emulator serves as a bucket for `gratis preview`.
