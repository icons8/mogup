# Update relay for test builds

A small Cloudflare Worker with an R2 bucket. It serves signed editor packages and full installers to the publisher's test builds. Public builds do not use it: their channel is GitHub Pages and Releases, see `UPDATES.md`.

`worker/index.js` is a template. The public key, the hash of the channel identifier, the download path and the hosting project are not in the repository. The build takes them from the publisher's settings (see "Publisher settings" in `UPDATES.md`) and stops if they are missing.

```bash
node scripts/build.mjs
node scripts/validate-artifact.mjs
```

The result is in `dist/`, which Git ignores:

```text
dist/
├── .openai/
│   └── hosting.json
└── server/
    └── index.js
```

`dist/server/index.js` is an ES module whose default export has `fetch(request, env)`. Edit `worker/index.js`, not the generated file.
