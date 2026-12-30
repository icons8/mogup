# Community models

Models that people made in Mogup and share with others. One file is one model, for example `tumbler-124.json`. It has only
numbers and short texts: sizes in millimetres, the material, colors, a name and where the dimensions come from. Pictures, 3D
meshes and code do not go here.

Mogup does not load models from this folder yet.

## Get the file

Mogup has no button for this yet, and the installed app cannot do it. In Chrome you can copy a model you built in the chat:

1. Run Mogup [from source](../README.md#run-from-source) and open it in Chrome.
2. Build the model in the chat, or open the browser profile where you built it.
3. Open the Chrome console (F12, or ⌥⌘J on a Mac) and run this line. It copies the newest of your models:

   ```js
   copy(JSON.stringify(designs.at(-1), null, 2))
   ```

4. Paste the text into a new file. Name it with small Latin letters, digits and hyphens.

You can also write a model by hand. The fields are described at the end of the
[mogup-model skill](../.agents/skills/mogup-model/SKILL.md#reply-in-the-editor-chat). A tumbler looks like this:

```json
{
  "name": "Tumbler 124 mm",
  "shape": "cup",
  "material": "glass",
  "ref": "Straight glass tumbler",
  "measured": "Height 124 mm, top 94 mm, bottom 64 mm",
  "estimated": "Wall 2.5 mm, base 7 mm",
  "source": "",
  "profile": [[32, 0], [35, 4], [47, 124]],
  "print": [15, 105],
  "wall": 2.5,
  "base": 7
}
```

Mogup adds a few fields when it saves a model. This command adds them to yours and prints the finished file:

```sh
node model-lab/check-model.mjs --print my-draft.json > tumbler-124.json
```

It leaves out what Mogup does not understand, so compare the result with your draft.

## Check it

With Node.js 24, from the root of the repository:

```sh
node model-lab/check-model.mjs tumbler-124.json
```

GitHub does not run this check, so run it before you send the model. It makes sure that:

- the file is one model of up to 32 KB;
- Mogup opens the model with the same code as your own sketches, and every field and number stays as you wrote it;
- the shape can be built from the numbers;
- the texts are in English: letters of other alphabets are refused, é, × and Ø are fine;
- the texts have no code and no file paths, and links lead to https pages, not to pictures or 3D files;
- `measured` gives real dimensions, and no other model here has the same `id`.

When something is wrong, the check says what to correct.

### Review a pull request

Run the script from `main`, never from the branch of the pull request: that branch can bring its own script, and it would run on
your computer. In a clone of `icons8/mogup`, for pull request 123:

```sh
git fetch origin main +refs/pull/123/merge:refs/pull/123/merge
git switch --detach origin/main
node model-lab/check-model.mjs --commit "$(git rev-parse refs/pull/123/merge)"
```

The script reads the model from git as data and also makes sure that the whole pull request adds or changes one file, in this
folder. If the branch has a conflict with `main`, GitHub does not update `refs/pull/123/merge`: resolve the conflict first.
Fetch and check again after every new commit.

## Send it

[Create the file on GitHub](https://github.com/icons8/mogup/new/main?filename=community-models/my-model.json), change its
name, paste the text and propose the change. One model per pull request. A person looks at every model and decides whether to
add it.

## Rights

Send only a model you made yourself or have the right to share. Take the dimensions from a product page, a drawing or your own
measurements, and put the address of the page into `source`. Leave `source` empty when you measured the object yourself. Do
not use another company's product name or logo in the name of the model.

By sending a pull request you agree that the model is licensed under the [Apache License 2.0](../LICENSE). Anyone may use,
change and pass it on under that license, in commercial work too.
